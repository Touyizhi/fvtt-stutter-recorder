import test from "node:test";
import assert from "node:assert/strict";
import {launch,recorder} from "../scripts/monitor.mjs";
test("canvas cap, persistent slow cadence, recovery, hidden-tab pause and removal",()=>{
  const saved=new Map();function install(k,v){saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})}
  let t=0,tick=null,n=0;const displays=[],events={},po=[];
  class Observer{
    static supportedEntryTypes=["longtask"];
    constructor(fn){this.fn=fn}
    observe(options){po.push({...options,post:e=>this.fn({getEntries:()=>[e]})})}
    disconnect(){}
  }
  const ticker={maxFPS:30,add(f){tick=f},remove(f){if(f===tick)tick=null}};
  const H={events,on(h,fn){const id=++n;(events[h]??=[]).push({id,hook:h,fn});return id},off(h,id){const e=events[h].findIndex(x=>x.id===id);if(e>=0)events[h].splice(e,1)}};
  const doc=new EventTarget();doc.hidden=false;
  install("window",new EventTarget());install("document",doc);install("Hooks",H);install("foundry",{});
  install("location",{origin:"http://127.0.0.1"});install("canvas",{ready:true,app:{ticker}});install("game",{});
  install("crypto",{}); // Non-local plain HTTP may not expose randomUUID.
  install("performance",{now:()=>t,timeOrigin:100000});install("PerformanceObserver",Observer);
  install("cancelAnimationFrame",()=>{});install("requestAnimationFrame",()=>1);
  const mon=launch({frameDisplay:(fps,source)=>displays.push([fps,source]),changed:()=>{}});
  try{const step=(dt,k)=>{for(let i=0;i<k;i++){t+=dt;tick()}};
    step(1000/30,40);assert.equal(mon.recent().length,0);assert.deepEqual(displays.at(-1),[30,"棋盘"]);
    step(65,64);assert.equal(mon.recent().length,1);assert.equal(mon.recent()[0].signals[0].type,"连续慢帧");
    const fps=recorder.observation.frames.values();
    assert.ok(fps.some(r=>r.fps===30&&r.slowFrames===0));
    assert.ok(fps.filter(r=>r.slowFrames&&r.fps<20).length>=3,"persistent slow stretch, not just its first four frames");
    step(34,6);step(65,5);assert.equal(mon.recent().length,2);
    const gone=t;doc.hidden=true;doc.dispatchEvent(new Event("visibilitychange"));
    t+=20000;doc.hidden=false;doc.dispatchEvent(new Event("visibilitychange"));
    po.at(-1).post({startTime:gone+400,duration:800});
    step(120,1);step(34,10);
    const back=mon.recent().find(r=>r.focusRecovery.length);
    assert.equal(back.focusRecovery[0].firstFrameMs,120);assert.equal(back.durationMs,120);
    const gap=[...recorder.observation.events.values()].find(r=>r.kind==="hidden-gap");
    assert.equal(gap.toMs-gap.fromMs,20000);assert.ok(recorder.observation.frames.values().every(r=>r.toMs<=gap.fromMs||r.fromMs>=gap.toMs));
    assert.ok(!mon.recent().some(r=>r.signals.some(s=>s.type==="主线程长任务")),"background observer delivery is not caught up");
    assert.ok(mon.recent().every(r=>r.durationMs<1000));step(160,1);assert.ok(mon.recent().some(r=>r.signals[0].type==="棋盘慢帧"));
    window.dispatchEvent(new Event("blur"));step(34,35);
    assert.ok(recorder.observation.frames.values().some(r=>r.focused===false&&r.fps>=29));
    window.dispatchEvent(new Event("focus"));step(18,2);
    assert.ok([...recorder.observation.events.values()].some(x=>x.kind==="focus-return"&&x.via[0]==="focus"&&x.firstFrameMs===18));
    mon.stop();const remain=recorder.list.length;const oldTime=t;t+=5000;
    const again=launch({frameDisplay:()=>{},changed:()=>{}});
    try{
      assert.equal(po.at(-1).buffered,false);po.at(-1).post({startTime:oldTime+10,duration:950});
      assert.equal(again.recent().length,remain);
    }finally{again.stop()}
  }finally{mon.stop();assert.equal(tick,null);recorder.clear();for(const [k,d] of saved)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}
});
