import {locationOf,functionName,ID} from "./contract.mjs";

// Never changes a document policy or attaches DevTools. Keep only sanitized frames for the
// current incident, not full continuous traces. Rotate even when the main thread was blocked.
export function startCPU({onState,onSamples,now=()=>performance.now()}) {
  let current=null,timer=null,live=true,seq=0;
  const pending=new Set();
  const state={mode:"unavailable",intervalMs:null,full:0,gaps:0};
  function report(){onState({...state})}
  function start(){
    try {current=new globalThis.Profiler({sampleInterval:20,maxBufferSize:400});state.mode="sampling";state.intervalMs=current.sampleInterval;
      current.addEventListener("samplebufferfull",full,{once:true});}
    catch { current=null;state.mode="unavailable" }
    report();
  }
  function full(){state.full++;void rotate()}
  function decode(trace){
    const cache=new Map();
    function chain(id){
      if(cache.has(id))return cache.get(id);
      let n=id;
      const frames=[];
      for(let depth=0;n!=null&&depth++<96;){
        const s=trace.stacks[n];if(!s)break;
        const f=trace.frames[s.frameId],loc=f&&locationOf(trace.resources[f.resourceId]);
        // Keep the literal leaf (even if native/opaque), never promote its parent to self time.
        if(!frames.length||loc)frames.push(loc?{...loc,fn:functionName(f.name),line:f.line??null,column:f.column??null}:null);
        n=s.parentId;
      }
      const compact=frames.slice(0,10);
      cache.set(id,compact);return compact;
    }
    for(const s of trace.samples){
      if(s.stackId==null)continue;
      const frames=chain(s.stackId);
      if(frames.find(f=>f)?.packageId===ID)continue;
      onSamples({t:s.timestamp,frames:frames.filter(f=>f?.packageId!==ID)});
    }
  }
  async function rotate({restart=true}={}){
    const old=current;if(!old)return;
    current=null; old.removeEventListener("samplebufferfull",full);const token=seq;
    let result;try{result=old.stop()}catch{state.gaps++;report();return}
    if(live&&restart)start();
    const task=Promise.resolve(result).then(tr=>{if(live&&token===seq)decode(tr)}).catch(()=>{state.gaps++;report()});
    pending.add(task);try{await task}finally{pending.delete(task)}
  }
  if(typeof globalThis.Profiler==="function")start();else report();
  if(current)timer=setInterval(()=>{void rotate()},4800);
  return {
    async flush(){if(current)await rotate();await Promise.allSettled([...pending])},
    stop(){live=false;seq++;clearInterval(timer);void rotate({restart:false})}
  };
}
