import test from "node:test";
import assert from "node:assert/strict";
import {inputTimeline} from "../scripts/input-timing.mjs";
import {watchBoardInputs} from "../scripts/board-inputs.mjs";
import {desktopNear,ObservationHistory} from "../scripts/observation.mjs";
import {watchDesktop} from "../scripts/desktop-link.mjs";
import {alignWindowFocus,withWindowFocus} from "../scripts/focus-observation.mjs";

test("rapid A/B/C and exact V13 input boundary: no replay, no time-only reassignment, no token identity",()=>{
  const Token=class{constructor(name){this.name=name}};
  class M{constructor(object,callbacks){this.object=object;this.callbacks=callbacks}
    callback(action,event){return this.callbacks[action].call(this.object,event)}}
  const a=new Token("identity-A"),b=new Token("identity-B"),c=new Token("identity-C"),out=new Map();
  const inputs=inputTimeline({publish:row=>out.set(row.n,row)});let t=20;
  const ns={canvas:{interaction:{MouseInteractionManager:M},placeables:{Token}}};
  const probe=watchBoardInputs(ns,inputs,{now:()=>t});
  const event=(timeStamp,button=2)=>({timeStamp,button,eventPhase:1,type:"pointerdown",isTrusted:true,pointerId:1});
  const native=M.prototype.callback;
  try{
    const na=event(20),nb=event(24),nc=event(28);
    for(const n of [na,nb,nc])inputs.capture(n,t=n.timeStamp,true);
    t=30;new M(a,{clickRight(){t+=2;return true}}).callback("clickRight",{nativeEvent:na});
    new M(b,{clickRight(){t+=1}}).callback("clickRight",{nativeEvent:{...nb}});
    new M(b,{clickRight(){t+=1}}).callback("clickRight",{nativeEvent:{...na,eventPhase:0}});
    new M(c,{clickRight(){t+=175;probe.control(b,true);probe.control(c,true)}}).callback("clickRight",{nativeEvent:nc});
    assert.deepEqual([...out.values()].map(r=>[r.association,r.boundaries[0]?.syncMs,r.boundaries[0]?.control]),
      [["event",2,null],["input-only",undefined,undefined],["event",175,true]]);
    assert.equal(inputs.match(nb,t).link,"none","right input cannot become the dice click");
    const click=event(250,0);t=250;inputs.capture(click,t,true);
    new M(a,{clickLeft(){probe.control(b,true)}}).callback("clickLeft",{nativeEvent:click});
    assert.equal(out.size,3,"same-click selection on the unrelated token is not claimed");
    new M(a,{clickLeft(){probe.control(a,true);t+=45}}).callback("clickLeft",{nativeEvent:click});
    assert.equal(out.get(4).kind,"selection");assert.equal(out.get(4).boundaries.at(-1).control,true);
    assert.ok(!JSON.stringify([...out.values()]).includes("identity-"));
  }finally{probe.stop()}
  assert.notEqual(M.prototype.callback,native);
});

test("timestamps choose overlapping CPU, account for missing samples and do not join runs",()=>{
  const batch=(seq,sampledAtMs,cpuFromMs,run="first")=>({seq,sampledAtMs,cpuFromMs,run,processes:[{cpuCorePct:25}]});
  const samples=[batch(1,1000,null),batch(2,2000,1000),batch(3,3000,2000),batch(1,4100,4000,"next")];
  const near=desktopNear(samples,1230,1720,"first");
  assert.deepEqual([near.relation,near.cpuOverlapMs,near.memoryOffsetFromEndMs],["overlap",490,280]);
  assert.equal(desktopNear(samples,3500,3850,"first").relation,"nearby");
  assert.equal(desktopNear(samples,5100,6000,"first"),null);
  assert.equal(desktopNear(samples,4000,4100,"first").sample.seq,3);
});

test("stop reply retains only enabled samples; late start reply cannot revive sampler",async()=>{
  let t=1000,respond;const rows=[],events=[],states=[];
  const row=(seq,sampledAtMs)=>({seq,sampledAtMs,cpuFromMs:null,processes:[]});
  const bridge={windowFocus:true,start:()=>new Promise(yes=>respond=yes),
    read:()=>{throw Error("should not poll")},
    stop:()=>Promise.resolve({state:"stopped",periodMs:1000,rows:[row(1,1000),row(2,2000),row(3,3000)],
      windowEvents:[{seq:1,kind:"host-window-blur",atMs:1900},{seq:2,kind:"host-window-focus",atMs:2900}]})};
  const link=watchDesktop({bridge,run:"one",now:()=>t,save:r=>rows.push(r),saveEvent:r=>events.push(r),publish:s=>states.push(s.state)});
  link.begin(true);await Promise.resolve();t=2500;await link.stop(t);respond({state:"sampling",rows:[row(4,2500)]});
  await Promise.resolve();
  assert.deepEqual(rows.map(r=>r.seq),[1,2]);assert.equal(link.status().state,"stopped");
  assert.deepEqual(events.map(r=>r.fromMs),[1900]);
  assert.deepEqual(states,["waiting","connecting","stopping","stopped"]);
});

test("native focus and page notification align by ordered timestamps, not by hidden time or last window",()=>{
  const row=(kind,at,id,extra={})=>({kind,run:"s",id,fromMs:at,toMs:at,...extra});
  const h=row("host-window-focus",1000,"h"),p=row("page-window-focus",1660,"p",
    {visibleAtNotification:true,firstFrameAtMs:1673,source:"棋盘",toMs:1673});
  const next=row("host-window-focus",6000,"next"),gap=row("hidden-gap",920,"gap",{toMs:1350});
  const compare=rows=>alignWindowFocus(rows).find(e=>e.id==="p").alignment;
  const ok=compare([h,p,next]);
  assert.deepEqual([ok.relation,ok.hostToPageMs,ok.pageToFirstFrameMs],["time-only",660,13]);
  assert.equal(withWindowFocus({observationRun:"s",at:new Date(1230).toISOString(),startMs:230,endMs:660},
    alignWindowFocus([h,p,next])).windowFocus.hostEvent,"h");
  assert.equal(compare([gap,h,p]),undefined);
  assert.equal(compare([h,row("host-window-blur",1100,"b"),p]),undefined);
  assert.equal(compare([h,row("host-window-focus",1300,"another"),p]),undefined);
  assert.equal(compare([h,p,{...p,id:"again",fromMs:1710}]),undefined);
  assert.equal(compare([h,{...p,run:"new-enabled-run"}]),undefined);
  assert.equal(compare([h,{...p,visibleAtNotification:false}]),undefined);
  assert.equal(compare([{...h,bufferGapBefore:true},p]),undefined);
  assert.equal(alignWindowFocus([h,p],800)[1].alignment,undefined);
});

test("bounded separate trend storage retains prior frames in the same local account only",()=>{
  const m=new Map(),store={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};
  const h=new ObservationHistory();h.bind("w.u",store);
  for(let i=1;i<=150;i++){
    h.add("frames",{id:"run.f"+i,fromMs:1000*i,toMs:1000*(i+1),fps:59});
    h.add("events",{id:"run.e"+i,fromMs:1000*i,toMs:1000*(i+1),kind:"right-click"});
  }
  h.flush();
  const next=new ObservationHistory();next.bind("w.u",store);
  assert.equal(next.frames.values().length,120);assert.equal(next.frames.values()[0].id,"run.f31");
  assert.equal(next.events.size,64);assert.equal(next.evictedEvents,86);
  const other=new ObservationHistory();other.bind("w.v",store);assert.equal(other.frames.values().length,0);
  next.clear(170000);next.add("frames",{fromMs:168000,toMs:169000});assert.equal(next.frames.values().length,0);
});
