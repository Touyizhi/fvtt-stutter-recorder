import {sites,functionName} from "./contract.mjs";

// One stack for core stages AND Hook listeners. All duration claims stop at synchronous return.
export function envelope(sink,{now=()=>performance.now(),stack=()=>new Error().stack,origin=location.origin}={}){
  let live=true,depth=0;
  const nested=[],path=[];
  function wrap(original,meta){
    function timed(...args){
      if(!live)return Reflect.apply(original,this,args);
      const at=now(),i=depth++;nested[i]=0;path[i]=meta;
      try{return Reflect.apply(original,this,args)}
      finally{
        const end=now(),duration=end-at,children=nested[i];depth--;path[i]=null;
        if(i)nested[i-1]+=duration;
        if(duration>=(meta.kind==="render-stage"?8:2)&&live){
          try{
            const callers=duration>=(meta.kind==="hook-sync"?12:50)?sites(stack(),origin).filter(s=>!(s.kind==="core"&&/(?:[#.]call(?:All)?|\.off)$/.test(s.fn??""))).slice(0,4):[];
            sink.span({t:at,end,children,meta,parents:path.slice(Math.max(0,i-3),i).map(p=>({hook:p.hook,fn:p.fn,registration:p.registration})),callers});
          }catch{/* Recording must not change an exception or return value. */}
        }
      }
    }
    Object.defineProperty(timed,"name",{value:original.name,configurable:true});return timed;
  }
  return {wrap,stop(){live=false}};
}
const CORE=[
  ["Game","initializeDocuments","世界文档初始化","client/game.mjs",871],
  ["Game","initializeUI","初始化界面","client/game.mjs",969],
  ["documents.abstract.DocumentCollection","_initialize","构建文档集合","client/documents/abstract/document-collection.mjs",52],
  ["canvas.perception.PerceptionManager","applyRenderFlags","棋盘感知刷新","client/canvas/perception/perception-manager.mjs",77],
  ["canvas.groups.CanvasVisibility","refreshVisibility","重算视野","client/canvas/groups/visibility.mjs",510],
  ["applications.sidebar.tabs.CombatTracker","_prepareTrackerContext","准备战斗追踪器","client/applications/sidebar/tabs/combat-tracker.mjs",251],
  ["PIXI.Renderer","render","画布渲染提交","@pixi/core/lib/Renderer.mjs",77]
];
export function watchCore(ns,clock) {
  const undo=[],installed=[];
  try {
    for(const [type,key,label,file,line] of CORE){
      const render=type.startsWith("PIXI.");
      const proto=type.split(".").reduce((o,p)=>o?.[p],render?globalThis:ns)?.prototype;
      const d=proto&&Object.getOwnPropertyDescriptor(proto,key);
      if(!d?.writable||typeof d.value!=="function")continue; // Leave accessor-based libWrapper chains alone.
      const fn=type.split(".").at(-1)+"."+key;
      const meta={kind:render?"render-stage":"core-stage",hook:label,fn,registration:{kind:render?"library":"core",packageId:render?"pixi.js":"foundry",file,line,column:null,fn}};
      const timed=clock.wrap(d.value,meta);
      Object.defineProperty(proto,key,{...d,value:timed});
      undo.push(()=>{if(Object.getOwnPropertyDescriptor(proto,key)?.value===timed)Object.defineProperty(proto,key,d)});
      installed.push(fn);
    }
  }catch(e){for(const f of undo.reverse())f();throw e}
  return {installed,stop(){for(const f of undo.reverse())f()}};
}
