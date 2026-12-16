import {r1,overlap} from "./contract.mjs";

export const LOAD_HOOKS=new Set(["init","setup","canvasInit","canvasReady","ready"]);
const STAGE_LIMIT=6,INCIDENT_LIMIT=3;
export const WORLD_LOAD_BYTES=8*1024;
export function validWorldLoad(x){
  return Number.isFinite(x?.navigationAtMs)&&Number.isFinite(x.attachedMs)&&
    ["observing","ready","interrupted"].includes(x.state)&&x.milestones&&
    Array.isArray(x.stages)&&x.stages.length<=STAGE_LIMIT&&Array.isArray(x.incidents)&&x.incidents.length<=INCIDENT_LIMIT;
}

// One actual page navigation only. All times except navigationAtMs are
// relative to that navigation; before module attachment is not measured.
export function watchWorldLoad({origin,start,hidden=false,publish}){
  const milestones={},stages=new Map();
  let state="observing",throughMs=null,longest=[],latest=null,hiddenDuringLoad=hidden;
  function checkpoint(){
    latest={
      navigationAtMs:origin,attachedMs:r1(start),throughMs,state,milestones:{...milestones},
      stages:[...stages.values()].sort((a,b)=>b.syncMs-a.syncMs),
      incidents:longest,
      coverage:{beforeAttach:"browser-buffer-only",hiddenDuringLoad,
        endBoundary:state==="ready"?"after-synchronous-ready-listeners":state==="interrupted"?"monitor-stopped":null}
    };
    publish(latest);
  }
  function mark(key,t){
    if(state!=="observing"||!LOAD_HOOKS.has(key)||Object.hasOwn(milestones,key))return;
    milestones[key]=r1(t);checkpoint();
  }
  function end(t,completed){
    if(state!=="observing"||(completed&&!Object.hasOwn(milestones,"ready")))return;
    state=completed?"ready":"interrupted";throughMs=r1(t);
    longest=longest.map(x=>rank(x)).filter(Boolean).sort((a,b)=>b.loadOverlapMs-a.loadOverlapMs);
    checkpoint();
  }
  function span(s){
    if(state!=="observing"||s.t<start)return;
    const m=s.meta;
    if(m.kind==="hook-sync"&&!LOAD_HOOKS.has(m.hook))return;
    const syncMs=r1(s.end-s.t);
    const owner=m.registration, k=[m.kind,m.hook,m.fn,owner?.file,owner?.line].join(":");
    const old=stages.get(k);
    if(old&&old.syncMs>=syncMs)return;
    if(!old&&stages.size>=STAGE_LIMIT){
      const smallest=[...stages.entries()].reduce((a,b)=>a[1].syncMs<=b[1].syncMs?a:b);
      if(smallest[1].syncMs>=syncMs)return;stages.delete(smallest[0]);
    }
    stages.set(k,{source:m.kind,hook:m.hook,fn:m.fn,owner,fromMs:r1(s.t),toMs:r1(s.end),syncMs});
  }
  function rank(row){
    const loadOverlapMs=r1(overlap(start,throughMs??Infinity,row.startMs,row.endMs));
    return loadOverlapMs>0?{...row,loadOverlapMs,
      crossesReady:state==="ready"&&row.endMs>throughMs}:null;
  }
  function add(rows){
    // Finalized records can arrive after ready/stop. Alignment, not the
    // current game state or the incident's full length, decides what is kept.
    const kept=new Map(longest.map(x=>[x.id,x]));
    for(const r of rows){
      if(r.provisional||!(Math.abs(Date.parse(r.at)-(origin+r.startMs))<1.5))continue;
      const item=rank({id:r.id,startMs:r.startMs,endMs:r.endMs,durationMs:r.durationMs,phase:r.phase,level:r.level,summary:r.summary,
        depthState:r.deep?.state??null});
      if(item)kept.set(item.id,item);
    }
    const sorted=[...kept.values()].sort((a,b)=>b.loadOverlapMs-a.loadOverlapMs||a.startMs-b.startMs).slice(0,INCIDENT_LIMIT);
    if(sorted.some((x,i)=>x!==longest[i])){longest=sorted;checkpoint()}
  }
  checkpoint();
  return {mark,span,ready:t=>end(t,true),stop:t=>end(t,false),noteHidden(){
    if(state==="observing"&&!hiddenDuringLoad){hiddenDuringLoad=true;checkpoint()}
  },add,latest:()=>latest};
}
