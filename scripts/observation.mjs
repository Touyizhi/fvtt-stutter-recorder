import {Ring,r1} from "./contract.mjs";
import {alignWindowFocus} from "./focus-observation.mjs";

export const TREND_SECONDS=120;
const caps={frames:120,events:64,heap:24,samples:120};
const timeOf=row=>row.fromMs??row.sampledAtMs;
const clockValue=t=>Number.isFinite(t)&&t>0;
export const validGraphicsGpu=r=>r?.source==="webgl2-time-elapsed"&&r.scope==="board-pixi-native-draw"&&
  clockValue(r.fromMs)&&clockValue(r.toMs)&&r.toMs>=r.fromMs&&typeof r.state==="string"&&r.state.length<48&&
  Array.isArray(r.samples)&&r.samples.length<=4&&r.samples.every(s=>clockValue(s.fromMs)&&s.fromMs>=r.fromMs&&s.toMs<=r.toMs&&
    s.toMs>=s.fromMs&&Number.isSafeInteger(s.gpuElapsedNs)&&s.gpuElapsedNs>=0)&&JSON.stringify(r).length<=6000;

// Kept separately from the incident journal: one write per checkpoint, not per frame,
// and the new trend does not evict existing incidents or roll windows.
export class ObservationHistory {
  constructor(){
    this.frames=new Ring(caps.frames);this.events=new Map();this.heap=new Ring(caps.heap);this.samples=new Ring(caps.samples);this.allocation=null;
    this.graphicsGpu=null;this.evictedEvents=0;this.eventsLostThrough=0;this.key=null;this.store=null;this.timer=0;this.dirty=false;this.cutoff=0;
    this.onCheckpoint=()=>{};this.storage="仅当前页面";
  }
  bind(key,store){
    this.key=key+".observation";this.store=store;
    this.dirty||=this.frames.n>0||this.events.size>0||this.heap.n>0||this.samples.n>0;
    try{
      const raw=store.getItem(this.key);
      if(raw){
        const v=JSON.parse(raw);
        if(v.schema===1){
          if(!this.allocation&&v.allocation?.state==="recorded"&&clockValue(v.allocation.fromMs))this.allocation=v.allocation;
          if(!this.graphicsGpu&&validGraphicsGpu(v.graphicsGpu))this.graphicsGpu=v.graphicsGpu;
          for(const [k,buffer] of [["frames",this.frames],["heap",this.heap],["samples",this.samples]]){
            if(!Array.isArray(v[k]))continue;
            const now=buffer.values();buffer.reset();
            for(const row of [...v[k].slice(-caps[k]).filter(x=>x&&clockValue(timeOf(x))),...now].slice(-caps[k]))buffer.push(row);
          }
          const pending=[...this.events.values()];this.events.clear();
          this.evictedEvents+=Number.isSafeInteger(v.evictedEvents)?v.evictedEvents:0;
          this.eventsLostThrough=Math.max(this.eventsLostThrough,v.eventsLostThrough??0);
          for(const row of [...(Array.isArray(v.events)?v.events.slice(-caps.events):[]),...pending]){
            if(row&&clockValue(row.fromMs)&&typeof row.id==="string")this.keepEvent(row);
          }
        }
      }
      this.storage="本机浏览器";
    }catch{this.storage="本机存储不可用"}
    this.schedule();
  }
  add(kind,row){
    if(timeOf(row)<this.cutoff)return;
    if(kind==="samples"&&row.cpuFromMs!=null&&row.cpuFromMs<this.cutoff)row={...row,cpuFromMs:null,
      processes:row.processes.map(p=>({...p,cpuCorePct:null}))};
    if(kind==="events")this.keepEvent(row);else if(kind==="allocation")this.allocation=row;
    else if(kind==="graphicsGpu")this.graphicsGpu=row;else this[kind].push(row);
    this.dirty=true;this.schedule();
  }
  keepEvent(row){
    this.events.set(row.id,row);
    if(this.events.size>caps.events){
      const first=this.events.values().next().value;
      this.events.delete(first.id);this.evictedEvents++;this.eventsLostThrough=Math.max(this.eventsLostThrough,first.fromMs);
    }
  }
  schedule(){
    if(!this.timer&&this.dirty)this.timer=setTimeout(()=>this.flush(),20_000);
  }
  flush(){
    clearTimeout(this.timer);this.timer=0;
    if(!this.dirty)return;
    this.dirty=false;
    if(this.key&&this.store){
      try{
        this.store.setItem(this.key,JSON.stringify({schema:1,frames:this.frames.values(),heap:this.heap.values(),
          samples:this.samples.values(),events:[...this.events.values()],evictedEvents:this.evictedEvents,eventsLostThrough:this.eventsLostThrough,
          allocation:this.allocation,graphicsGpu:this.graphicsGpu}));
        this.storage="本机浏览器";
      }catch{this.storage="本机存储写入失败"}
    }
    this.onCheckpoint();
  }
  clear(at){
    this.cutoff=at;
    for(const k of ["frames","heap","samples"])this[k].reset();
    this.events.clear();this.allocation=null;this.graphicsGpu=null;this.evictedEvents=0;this.eventsLostThrough=0;this.dirty=true;this.flush();
  }
  report(desktop,openGap){
    const events=[...this.events.values()];
    if(openGap&&openGap.fromMs>=this.cutoff)events.push(openGap);
    return {clock:"unix-ms",windowSeconds:TREND_SECONDS,storage:this.storage,eventsDropped:this.evictedEvents,
      frames:this.frames.values(),events:alignWindowFocus(events.sort((a,b)=>a.fromMs-b.fromMs),this.eventsLostThrough),heap:this.heap.values(),
      desktop:{...desktop,samples:this.samples.values().sort((a,b)=>a.sampledAtMs-b.sampledAtMs)},allocation:this.allocation,
      ...(this.graphicsGpu?{graphicsGpu:this.graphicsGpu}:{})};
  }
}

export function frameTrend({origin,run,save,heap=()=>globalThis.performance?.memory?.usedJSHeapSize}){
  let current=null,nextHeap=0,seq=0;
  // Read Chromium's coarse page heap estimate once per 5 seconds of visible frames.
  function readHeap(t){
    if(t<nextHeap)return;
    nextHeap=t+5000;
    try{
      const usedBytes=heap();
      if(Number.isFinite(usedBytes)&&usedBytes>=0)save("heap",{id:run+".h"+(++seq),run,sampledAtMs:Math.round(origin+t),usedBytes});
    }catch{ /* not exposed on this page */ }
  }
  function flush(){
    const r=current;current=null;
    if(!r||!r.n)return;
    save("frames",{id:run+".f"+(++seq),run,fromMs:Math.round(origin+r.from),toMs:Math.round(origin+r.to),
      source:r.source,focused:r.focused,targetFps:r.target,n:r.n,fps:r1(1000*r.n/(r.to-r.from)),
      maxFrameMs:r1(r.max),slowFrames:r.slow});
  }
  return {flush,reset(){current=null;nextHeap=0},tick(t,prev,source,focused,target,slow){
    readHeap(t);
    if(prev==null||t<=prev)return;
    if(current&&(current.source!==source||current.focused!==focused||current.target!==target))flush();
    const dt=t-prev, r=current??={from:prev,to:t,source,focused,target,n:0,max:0,slow:0};
    r.to=t;r.n++;r.max=Math.max(r.max,dt);if(slow)r.slow++;
    if(t-r.from>=1000)flush();
  }};
}

// Align measured intervals only; a nearby process point remains contextual.
export function desktopNear(samples,a,b,run){
  let best=null,score=-Infinity;
  for(const s of samples){
    if(s.run!==run||!s.processes.length)continue;
    const d=s.sampledAtMs<a?a-s.sampledAtMs:s.sampledAtMs>b?s.sampledAtMs-b:0;
    const shared=s.cpuFromMs==null||!s.processes.some(p=>p.cpuCorePct!=null)
      ?0:Math.max(0,Math.min(b,s.sampledAtMs)-Math.max(a,s.cpuFromMs));
    if(!shared&&d>1500)continue;
    const v=shared?10_000+shared-Math.abs(s.sampledAtMs-b)/1_000_000:-d;
    if(v>score){score=v;best={relation:shared?"overlap":"nearby",cpuOverlapMs:r1(shared),memoryOffsetFromEndMs:r1(s.sampledAtMs-b),sample:s}}
  }
  return best;
}

export function withDesktop(row,samples){
  if(!row.observationRun)return row;
  const a=Date.parse(row.at),b=a+(row.endMs-row.startMs);
  const newer=desktopNear(samples,a,b,row.observationRun),old=row.desktop;
  if(!newer||old&&(newer.cpuOverlapMs<old.cpuOverlapMs||newer.cpuOverlapMs===old.cpuOverlapMs
    &&Math.abs(newer.memoryOffsetFromEndMs)>=Math.abs(old.memoryOffsetFromEndMs)))return row;
  return {...row,desktop:newer};
}
