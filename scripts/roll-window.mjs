import {functionName,r1,sites} from "./contract.mjs";
import {describeRoll} from "./roll-report.mjs";

const MAX=8,LIFE=3500,actions=new Set(["roll","normal","advantage","disadvantage","critical"]);
const buttonSelector=".dialog-buttons button[type=submit][data-action]";
const quietly=fn=>{try{return fn()}catch{/* Diagnosis must not alter a game action. */}};
// Shadow an inherited method only here. Delegate via the current parent so later wrappers still compose.
function wrap(obj,key,body){
  const old=Object.getOwnPropertyDescriptor(obj,key);
  if(old&&(!old.writable||typeof old.value!=="function")||typeof obj[key]!=="function")return ()=>{};
  function monitored(...args){
    const orig=old?.value??Reflect.get(Object.getPrototypeOf(obj),key,this);
    return body.call(this,orig,args);
  }
  Object.defineProperty(obj,key,old?{...old,value:monitored}:{value:monitored,writable:true,configurable:true});
  return ()=>{if(Object.getOwnPropertyDescriptor(obj,key)?.value!==monitored)return;
    if(old)Object.defineProperty(obj,key,old);else delete obj[key]};
}

export function watchRollWindows({inputs,evidence,save}){
  let attached=false,pending=null,serial=0,inst=0,live=true;
  const prefix=performance.timeOrigin.toString(36)+"."+performance.now().toString(36);
  const rows=[],tracking=new WeakMap(),instances=new WeakMap(),undo=[];
  const now=()=>performance.now();
  const sync=(r,key,a,b)=>{const ms=r1(b-a);if(ms>=2&&r.stages.length<16)r.stages.push({stage:key,fromMs:r1(a),ms})};
  function report(r){return r.saved??describeRoll(r,evidence())}
  function store(r){
    clearTimeout(r.publish);r.publish=0;
    // Preserve earlier evidence if a real submission is observed minutes later.
    if(!r.saved)r.saved=describeRoll(r,evidence());
    r.saved.opening.accepted=r.accepted;
    save(structuredClone(r.saved));
  }
  function later(r){clearTimeout(r.publish);r.publish=setTimeout(()=>store(r),600)}
  function end(r,state){
    if(r.end!=null)return;r.state=state;r.end=now();if(state==="hittable"||state==="trusted-hit")r.hit=r.end;
    clearTimeout(r.deadline);clearTimeout(r.retry);r.io?.disconnect();r.io=null;
    for(const undo of r.methods.splice(0).reverse())undo();later(r);
  }
  function release(r,state){
    end(r,state);for(const off of r.off.splice(0).reverse())quietly(off);
    tracking.delete(r.app);r.app=null;
  }
  function elButton(root){
    const el=root?.querySelector(buttonSelector+"[autofocus]")??root?.querySelector(buttonSelector);
    return el&&actions.has(el.dataset.action)?el:null;
  }
  function probe(r){
    if(r.end!=null)return;
    const el=elButton(r.app?.element);
    const retry=()=>{r.lastMiss=now();if(r.end==null&&r.checks<8)r.retry=setTimeout(()=>probe(r),Math.min(240,32*2**Math.min(3,r.checks)))};
    ++r.checks;
    if(!el||el.matches(":disabled")||el.closest("[inert],[hidden],[aria-disabled=true]")){retry();return}
    r.action=el.dataset.action;
    if(typeof IntersectionObserver!=="function"){end(r,"hit-test-unavailable");return}
    // IntersectionObserver supplies post-layout geometry. No sizing reads in the input listener.
    r.io=new IntersectionObserver(list=>{
      r.io?.disconnect();r.io=null;if(r.end!=null)return;
      const a=now(),box=list[0]?.intersectionRect;let good=false;
      if(el.isConnected&&box?.width>0&&box.height>0&&!el.matches(":disabled")&&!el.closest("[hidden],[inert],[aria-disabled=true]")
        &&(!el.checkVisibility||el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))){
        const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);good=!!hit&&el.contains(hit);
      }
      r.maxCheck=Math.max(r.maxCheck,now()-a);
      if(good)end(r,"hittable");else retry();
    });r.io.observe(el);
  }
  function begin(app){
    if(!live||document.hidden||app.rendered||tracking.has(app))return;
    const render=now(),q=pending,request=q?.at??render;
    const association=inputs.match(q?.event??globalThis.window?.event,request);
    let instance=instances.get(app);const kind=instance?"reopen-instance":"new-instance";
    if(!instance){instance=++inst;instances.set(app,instance)}
    const r={id:prefix+"-"+(++serial),at:new Date(performance.timeOrigin+request).toISOString(),request,render,
      ...association,cls:functionName(app.constructor.name)??"unknown",instance,kind,app,
      caller:sites(new Error().stack).slice(0,6),state:"render-requested",stages:[],off:[],methods:[],accepted:false,checks:0,maxCheck:0};
    rows.unshift(r);tracking.set(app,r);
    // Never serialize the evicted history in the next player's click. Settled rows were already saved;
    // an unsettled ninth-oldest row is outside the ring's retention contract.
    if(rows.length>MAX){const old=rows.pop();if(old.app)release(old,"capacity");clearTimeout(old.publish)}
    r.deadline=setTimeout(()=>{if(r.end==null)release(r,"observation-timeout")},LIFE);
    if(q)sync(r,"configure → render (constructor)",request,render);
    for(const key of ["_prepareContext","_renderHTML","_replaceHTML","_onRender"]){
      r.methods.push(wrap(app,key,function(original,args){
        const a=now();try{return Reflect.apply(original,this,args)}finally{sync(r,key,a,now())}
      }));
    }
    const on=(name,fn)=>{app.addEventListener(name,fn,{once:true});r.off.push(()=>app.removeEventListener(name,fn))};
    on("render",()=>{
      if(r.end!=null)return;r.renderedAt=now();r.state="awaiting-button";
      const root=app.element;
      const clicked=e=>{
        if(!e.isTrusted)return;
        const btn=e.target?.closest?.(buttonSelector);if(!btn||!actions.has(btn.dataset.action)||btn.matches(":disabled"))return;
        r.trustedAction=btn.dataset.action;
        if(r.end==null){r.action=btn.dataset.action;end(r,"trusted-hit")}
      };
      root.addEventListener("click",clicked,true);r.off.push(()=>root.removeEventListener("click",clicked,true));
      probe(r);
    });
    // dnd5e 5.2.5 closes with this flag only after its real form handler has finalized the rolls.
    r.off.push(wrap(app,"close",function(original,args){
      r.submitting=!!(args[0]?.dnd5e?.submitted&&r.trustedAction);return Reflect.apply(original,this,args);
    }));
    on("close",()=>{r.accepted=!!r.submitting;if(r.saved)r.saved.opening.accepted=r.accepted;release(r,"closed-before-hit");later(r)});
    r.setupMs=now()-render;
  }
  function install(){
    const Base=globalThis.game?.dnd5e?.applications?.dice?.RollConfigurationDialog;
    if(!live||attached||!Base)return;
    undo.push(wrap(Base,"configure",function(original,args){
      const previous=pending;pending={at:now(),event:args[0]?.event??globalThis.window?.event};
      try{return Reflect.apply(original,this,args)}finally{pending=previous}
    }));
    undo.push(wrap(Base.prototype,"render",function(original,args){
      quietly(()=>begin(this));return Reflect.apply(original,this,args);
    }));attached=true;
  }
  function clear(persist){for(const r of rows.splice(0)){if(r.app)release(r,"monitor-ended");clearTimeout(r.publish);if(persist&&(!r.saved||r.publish))store(r)}}
  return {install,get attached(){return attached},recent:()=>rows.map(report),clear:()=>clear(false),
    suspend(){for(const r of rows)if(r.app&&r.end==null)release(r,"page-hidden")},
    flush(){for(const r of rows){if(r.app&&r.end==null)release(r,"page-hidden");if(r.publish)store(r)}},
    stop(){live=false;clear(true);for(const off of undo.reverse())off()}};
}
