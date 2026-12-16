import {sites} from "./contract.mjs";

const TARGET="board-pixi-native-draw",METHOD="webgl2-time-elapsed",MAX=4,READY_MS=650;
const startOffsets=[240,1250,2500,3750];
const clock=()=>performance.timeOrigin+performance.now();
const round=x=>Math.round(x*1000)/1000;
const constants=new Map([[0,"points"],[1,"lines"],[2,"line-loop"],[3,"line-strip"],
  [4,"triangles"],[5,"triangle-strip"],[6,"triangle-fan"]]);
const types=new Set([0x1401,0x1403,0x1405]);
const methods={drawArrays:3,drawElements:4,drawArraysInstanced:4,drawElementsInstanced:5,drawRangeElements:6};

function drawParameters(draw,args){
  if(args.length!==methods[draw]||!args.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=0x7fffffff))return null;
  const mode=constants.get(args[0]);if(!mode)return null;
  const arrays=draw.startsWith("drawArrays"),range=draw==="drawRangeElements",instanced=draw.endsWith("Instanced");
  const count=args[arrays?2:range?3:1],instanceCount=instanced?args.at(-1):1;
  if(!count||!instanceCount||!arrays&&!types.has(args[range?4:2]))return null;
  return {draw,mode,count,instanceCount};
}
const native=(fn,name)=>typeof fn==="function"&&Function.prototype.toString.call(fn)==="function "+name+"() { [native code] }";

// Existing PIXI board canvas only. No new canvas/context, no pixel reads,
// flush/finish, WebGL error consumption, or instrumented methods at idle.
// Hook one renderer instance to delimit its stage, then bracket a few native
// draw calls. A whole render callback can execute third-party JS; a validated
// native draw with numeric args cannot start somebody else's timer inside ours.
export function watchDepth06GPU(ticket,{app=globalThis.canvas?.app,now=clock}={}){
  const started=now(),limit=ticket?.untilMs;
  const fromMs=round(started),untilMs=Number.isFinite(limit)?round(limit):null;
  const base={source:METHOD,scope:TARGET,fromMs,untilMs,counterBits:null,samples:[],attempted:0,unready:0};
  const invalid=state=>({done:Promise.resolve({...base,state,toMs:round(now())}),stop(){}});
  if(ticket?.state!=="recording"||!Number.isFinite(limit)||limit<=started||limit-started>7_000)return invalid("unavailable");
  const renderer=app?.renderer,stage=app?.stage,gl=renderer?.gl;
  if(!stage||typeof renderer?.render!=="function"||!gl)return invalid("no-board-renderer");
  if(typeof globalThis.WebGL2RenderingContext!=="function"||!(gl instanceof WebGL2RenderingContext))return invalid("not-webgl2");
  const proto=WebGL2RenderingContext.prototype;
  const required=["getExtension","getQuery","createQuery","beginQuery","endQuery","getParameter","getQueryParameter","deleteQuery","isContextLost"];
  if(required.some(k=>gl[k]!==proto[k]||!native(proto[k],k)))return invalid("existing-instrumentation");
  const {getExtension,getQuery,createQuery,beginQuery,endQuery,getParameter,getQueryParameter,deleteQuery,isContextLost}=proto;
  let ext,target,disjoint,counterBits;
  try{
    if(isContextLost.call(gl))return invalid("context-lost");
    ext=getExtension.call(gl,"EXT_disjoint_timer_query_webgl2");
    if(!ext)return invalid("timer-unsupported");
    target=ext.TIME_ELAPSED_EXT;disjoint=ext.GPU_DISJOINT_EXT;
    counterBits=getQuery.call(gl,target,ext.QUERY_COUNTER_BITS_EXT);
    if(!Number.isSafeInteger(counterBits)||counterBits<1)return invalid("timer-unsupported");
    if(getQuery.call(gl,target,gl.CURRENT_QUERY)!==null)return invalid("timer-in-use");
  }catch{return invalid("timer-unsupported")}
  if(globalThis.document?.hidden)return invalid("hidden");
  const drawCalls=Object.keys(methods).filter(k=>gl[k]===proto[k]&&native(proto[k],k));
  if(!drawCalls.length)return invalid("existing-instrumentation");
  const canvas=gl.canvas,originalRender=renderer.render,patches=[],samples=[];
  let active=true,inStage=false,largestEnd=0,pending=null,attempted=0,unready=0,polling=0,deadline=0,closePromise;
  const done=new Promise(yes=>closePromise=yes);
  const patch=(obj,key,value)=>{
    const before=Object.getOwnPropertyDescriptor(obj,key);
    if(before&&!before.configurable||!before&&!Object.isExtensible(obj))throw Error("occupied");
    Object.defineProperty(obj,key,{value,writable:true,configurable:true,enumerable:before?.enumerable??false});
    patches.push({obj,key,value,before});
  };
  function intact(){return patches.every(p=>Object.getOwnPropertyDescriptor(p.obj,p.key)?.value===p.value);}
  function removeQuery(q){try{deleteQuery.call(gl,q)}catch{}}
  function stop(state="cancelled"){
    if(!active)return;
    active=false;clearTimeout(deadline);clearTimeout(polling);
    canvas.removeEventListener("webglcontextlost",lost);
    if(pending){unready++;removeQuery(pending.q);pending=null;}
    // Do not restore on top of a newer renderer/plugin change.
    for(const p of patches.reverse()){
      if(Object.getOwnPropertyDescriptor(p.obj,p.key)?.value!==p.value)continue;
      try{if(p.before)Object.defineProperty(p.obj,p.key,p.before);else delete p.obj[p.key];}catch{}
    }
    const resolved=state==="complete"?(samples.length?"recorded":attempted?"query-unready":"no-draw"):state;
    closePromise({...base,counterBits,state:resolved,toMs:round(now()),attempted,unready,samples:resolved==="recorded"?samples:[]});
  }
  function lost(){stop("context-lost")}
  function valid(){
    if(!active)return false;
    if(app.renderer!==renderer||app.stage!==stage||renderer.gl!==gl||isContextLost.call(gl)){stop("context-lost");return false}
    if(!intact()){stop("existing-instrumentation");return false}
    if(globalThis.document?.hidden){stop("hidden");return false}
    return true;
  }
  function poll(){
    if(!pending||!valid())return;
    const p=pending;
    try{
      // First wait for availability. Then verify that the active timer has
      // not been taken and that the hardware timestamp interval stayed valid.
      // Never read QUERY_RESULT or wait on GPU before a ready signal.
      if(!getQueryParameter.call(gl,p.q,gl.QUERY_RESULT_AVAILABLE)){
        if(now()-p.toMs<READY_MS&&now()<limit){polling=setTimeout(poll,16);return}
        unready++;removeQuery(p.q);pending=null;return;
      }
      if(getQuery.call(gl,target,gl.CURRENT_QUERY)!==null){stop("timer-in-use");return}
      if(getParameter.call(gl,disjoint)){stop("disjoint");return}
      const ns=getQueryParameter.call(gl,p.q,gl.QUERY_RESULT);
      removeQuery(p.q);pending=null;
      if(!Number.isSafeInteger(ns)||ns<0){unready++;return}
      const {q,...row}=p;
      samples.push({...row,gpuElapsedNs:ns});
    }catch{stop("query-failed")}
  }
  function invoke(original,draw,args){
    if(!active||!inStage||pending||attempted>=MAX||now()<started+startOffsets[attempted]||now()>=limit)
      return Reflect.apply(original,gl,args);
    if(!valid())return Reflect.apply(original,gl,args);
    const p=drawParameters(draw,args);if(!p)return Reflect.apply(original,gl,args);
    let q=null;
    try{
      if(getQuery.call(gl,target,gl.CURRENT_QUERY)!==null){stop("timer-in-use");return Reflect.apply(original,gl,args)}
      // Stack inspection only for the few accepted native submissions.
      p.submitter=sites(new Error().stack)[0]??null;
      if(!active)return Reflect.apply(original,gl,args);
      q=createQuery.call(gl);
      if(!q){stop("query-failed");return Reflect.apply(original,gl,args)}
      beginQuery.call(gl,target,q);
      if(getQuery.call(gl,target,gl.CURRENT_QUERY)!==q){removeQuery(q);stop("query-failed");return Reflect.apply(original,gl,args)}
    }catch{
      if(q)removeQuery(q);stop("query-failed");return Reflect.apply(original,gl,args);
    }
    attempted++;
    const before=round(now());let completed=false;
    try{
      const originalResult=Reflect.apply(original,gl,args);
      completed=true;return originalResult;
    }finally{
      const after=round(now());
      try{
        if(getQuery.call(gl,target,gl.CURRENT_QUERY)===q)endQuery.call(gl,target);
        else completed=false;
        if(!completed||after>limit){
          removeQuery(q);unready++;
        }else{
          pending={...p,q,fromMs:before,toMs:after};
          largestEnd=after;polling=setTimeout(poll,16);
        }
      }catch{removeQuery(q);stop("query-failed")}
    }
  }
  try{
    // If another profiler starts an elapsed query or reads the shared disjoint
    // flag, yield before its command. Our code uses the originals directly.
    patch(gl,"beginQuery",function(targetOfCall,...rest){
      if(this===gl&&targetOfCall===target)stop("timer-in-use");
      return Reflect.apply(beginQuery,this,[targetOfCall,...rest]);
    });
    patch(gl,"getParameter",function(param,...rest){
      if(this===gl&&param===disjoint)stop("timer-in-use");
      return Reflect.apply(getParameter,this,[param,...rest]);
    });
    for(const k of drawCalls){
      const draw=proto[k];
      patch(gl,k,function(...args){return this===gl?invoke(draw,k,args):Reflect.apply(draw,this,args)});
    }
    patch(renderer,"render",function(...args){
      const previous=inStage;
      inStage=this===renderer&&app.stage===stage&&args[0]===stage&&!args[1]?.renderTexture;
      try{return Reflect.apply(originalRender,this,args)}finally{inStage=previous}
    });
    canvas.addEventListener("webglcontextlost",lost,{once:true});
    deadline=setTimeout(()=>{
      if(!valid())return;
      if(pending&&largestEnd<limit)poll();
      stop("complete");
    },Math.max(1,limit-now()));
  }catch{stop("existing-instrumentation")}
  return {done,stop};
}
