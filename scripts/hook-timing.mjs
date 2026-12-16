import {LABELS, functionName, sites, registrationSite} from "./contract.mjs";

// V13.351 calls entry.fn(...args) and removes once by ID before calling. Never replace
// dispatch, its iteration, a Promise, or a callback's return/throw. Only these named events.
const knownSites=new WeakMap();
export function watchHooks(H, sink, {now=()=>performance.now(), stack=()=>new Error().stack, origin=location.origin,clock}={}) {
  let live=true;
  const previousOn=H.on, previousOff=H.off, originals=new WeakMap();
  const markers=[];
  function decorate(entry,registered){
    if(typeof entry?.fn!=="function" || originals.has(entry.fn))return;
    const original=entry.fn, hook=entry.hook;
    if(registered)knownSites.set(entry,registered);
    const meta={kind:"hook-sync",hook,fn:functionName(original.name),registration:knownSites.get(entry)??null};
    const timed=clock.wrap(original,meta);
    originals.set(timed,original); entry.fn=timed;
  }
  function on(hook,fn,...rest){
    const id=Reflect.apply(previousOn,this,[hook,fn,...rest]);
    if(live && Object.hasOwn(LABELS,hook)){
      try{
        const entries=H.events[hook], last=entries?.at(-1), entry=last?.id===id?last:entries?.find(e=>e.id===id);
        if(entry?.fn===fn) decorate(entry,registrationSite(sites(stack(),origin)));
      } catch { /* Registered normally; uninstrumented entries stay usable. */ }
    }
    return id;
  }
  function off(hook,fn,...rest){
    if(live && typeof fn==="function" && Object.hasOwn(LABELS,hook)){
      // Native off(fn) removes the first match, including duplicate registrations.
      const entry=H.events[hook]?.find(e=>e.fn===fn || originals.get(e.fn)===fn);
      if(entry && entry.fn!==fn)fn=entry.id;
    }
    return Reflect.apply(previousOff,this,[hook,fn,...rest]);
  }
  const stop=()=>{
    live=false;
    if(H.on===on)H.on=previousOn;if(H.off===off)H.off=previousOff;
    for(const [hook,id] of markers) H.off(hook,id);
    for(const hook of Object.keys(LABELS))for(const e of H.events[hook]??[]){
      const original=originals.get(e.fn);if(original)e.fn=original;
    }
  };
  try{
    for(const hook of Object.keys(LABELS)){
      for(const e of H.events[hook]??[])decorate(e,null); // earlier registrations have no invented owner
      markers.push([hook,H.on(hook,hook==="controlToken"?(token,controlled)=>{sink.control?.(token,controlled);sink.mark(hook)}:()=>sink.mark(hook))]);
    }
    H.on=on;H.off=off;
  }catch(e){stop();throw e}
  return stop;
}
