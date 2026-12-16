import test from "node:test";
import assert from "node:assert/strict";
import {LABELS,locationOf,sites,registrationSite,Ring} from "../scripts/contract.mjs";
import {watchHooks} from "../scripts/hook-timing.mjs";
import {envelope,watchCore} from "../scripts/boundaries.mjs";
import {buildIncident,Episodes} from "../scripts/report.mjs";
import {startCPU} from "../scripts/cpu.mjs";
import {Journal,LIMIT,MAX_BYTES} from "../scripts/journal.mjs";
const origin="http://127.0.0.1:30021";
function hooks(){
  const events={};let n=0;
  return {events,on(hook,fn,{once=false}={}){const id=++n;(events[hook]??=[]).push({hook,fn,id,once});return id},
    once(h,fn){return this.on(h,fn,{once:true})},off(h,key){const a=events[h]??[],i=a.findIndex(e=>typeof key==="number"?e.id===key:e.fn===key);if(i>=0)a.splice(i,1)},
    call(h,...args){for(const e of [...(events[h]??[])]){if(e.once)this.off(h,e.id);if(e.fn(...args)===false)return false}return true}};
}
function harness(){
  const H=hooks(),spans=[];let t=0;
  const opts={now:()=>t,origin,stack:()=>"Error\n  at arm ("+origin+"/modules/lab/main.js?key=SECRET:9:3)"};
  const clock=envelope({span:s=>spans.push(s)},opts);
  const install=()=>watchHooks(H,{mark:()=>{}},{...opts,clock});
  const stop=install();return {H,spans,clock,install,stop,add:ms=>t+=ms};
}
test("sync return/receiver/ordering, once, off(fn) duplicates and same exception",()=>{
  const h=harness(),{H}=h;const order=[];
  function block(...args){assert.equal(this.hook,"controlToken");assert.deepEqual(args,["sentinel"]);order.push(1);return false}
  function end(){order.push(2)}
  const a=H.on("controlToken",block);const b=H.on("controlToken",block);H.once("controlToken",end);
  assert.equal(H.call("controlToken","sentinel"),false);H.off("controlToken",block);
  assert.ok(!H.events.controlToken.some(x=>x.id===a));assert.ok(H.events.controlToken.some(x=>x.id===b));H.off("controlToken",b);
  H.call("controlToken");H.call("controlToken");assert.deepEqual(order,[1,2]);
  const error=Error("original"),boom=()=>{throw error};H.on("canvasPan",boom);
  assert.throws(()=>H.call("canvasPan"),e=>e===error);
  h.stop();assert.equal(H.events.canvasPan[0].fn,boom);assert.equal(H.events.controlToken.length,0);
});
test("nested core and hooks share one clock; awaiting is never timed; pending Promise identity",async()=>{
  const h=harness(),{H}=h,p=Promise.resolve("done");
  class Game{initializeDocuments(){h.add(4);H.call("canvasPan");h.add(8);return p}}
  const native=Game.prototype.initializeDocuments,c=watchCore({Game},h.clock);
  function cb(){h.add(80);return p} H.on("canvasPan",cb);
  assert.equal(new Game().initializeDocuments(),p);
  assert.equal(h.spans.length,2);assert.deepEqual(h.spans.map(s=>[s.end-s.t,s.children]),[[80,0],[92,80]]);
  assert.equal(h.spans[0].parents[0].fn,"Game.initializeDocuments");assert.equal(h.spans[0].meta.registration.packageId,"lab");
  const entry=H.events.canvasPan.find(e=>e.fn.name==="cb");assert.equal(entry.fn(),p);assert.equal(await p,"done");
  h.stop();c.stop();assert.equal(Game.prototype.initializeDocuments,native);assert.equal(entry.fn,cb);
  const off=h.install();H.call("canvasPan");assert.equal(h.spans.at(-1).meta.registration.packageId,"lab");off();
});
test("late hooks are untimed unless in the explicit list; incumbent method wrappers survive teardown",()=>{
  const h=harness(),{H}=h;function cb(){h.add(100)}H.on("irrelevant-event",cb);H.call("irrelevant-event");assert.equal(h.spans.length,0);
  const prior=H.on;H.on=function(...args){return prior.apply(this,args)};const outer=H.on;h.stop();assert.equal(H.on,outer);
  const id=H.on("updateActor",cb);assert.equal(H.events.updateActor.find(e=>e.id===id).fn,cb);
});
test("only same-origin code locations and trusted static paths; no URL parameters, hidden actor paths or arbitrary stack text",()=>{
  for(const url of [origin+"/worlds/x/modules/test/private.js","https://other.test/modules/c/a.js","blob:"+origin+"/modules/x/a.js",origin+"/assets/private.png"])
    assert.equal(locationOf(url,origin),null);
  assert.equal(locationOf(origin+"/vtt/systems/dnd5e/d.mjs?k=secret",origin,"/vtt").kind,"system");
  const s=sites("Error\n at probe ("+origin+"/modules/fvtt-stutter-recorder/scripts/probe.mjs:12:3)\n at Hooks.on ("+origin+
    "/scripts/foundry.mjs:7:1)\n at attach ("+origin+"/modules/fixture/probe.mjs?token=secret:45:11)",origin);
  assert.equal(registrationSite(s).line,45);assert.ok(!JSON.stringify(s).includes("secret"));
  assert.ok(!s.some(x=>x.packageId==="fvtt-stutter-recorder"));
});
test("overlapping native signals are one wall interval; separate stalls and new sessions have distinct IDs",()=>{
  const e=new Episodes();e.add(4,110,"长任务");e.add(6,140,"慢帧");e.add(300,380,"长任务");assert.equal(e.pending.length,2);
  assert.deepEqual([e.pending[0].t,e.pending[0].end],[4,140]);assert.notEqual(new Episodes().add(4,110,"长任务").id,e.pending[0].id);
});
const session={origin:0,start:0,observerDrops:{},cpu:{mode:"unavailable",intervalMs:null,full:0}},g={id:"one",t:10,end:210,signals:{"主线程长任务":{count:1,peak:200}}};
const data=()=>({spans:[],scripts:[],samples:[],resources:[],phases:[],marks:[],loss:{}});
test("a generic Foundry trampoline/time overlap or resource wait does not blame Foundry, a mod or the network",()=>{
  const d=data();d.scripts=[{t:10,end:199,ms:189,owner:locationOf(origin+"/scripts/foundry.mjs",origin),fn:"debounced"}];d.resources=[{t:5,end:900,ms:895,type:"fetch"}];
  let r=buildIncident(g,d,session);assert.equal(r.level,"仅时间相关");assert.deepEqual(r.callbacks,[]);assert.match(r.summary,/内部耗时未拆开/);
  d.scripts=[];r=buildIncident(g,d,session);assert.equal(r.level,"未知");assert.equal(r.durationMs,200);
});
test("forced layout gets independent evidence; time-correlated resources are not counted",()=>{
  const d=data();d.scripts=[{t:10,end:180,ms:170,forcedLayoutMs:121,owner:null}];const r=buildIncident(g,d,session);
  assert.equal(r.level,"直接证据");assert.equal(r.forcedLayoutMs,121);assert.match(r.summary,/强制样式/);
});
test("names stay on measured boundaries: launcher vs timed callback, incidental script edge vs real overlap",()=>{
  const d=data(),launcher=locationOf(origin+"/modules/launcher/open.mjs",origin),worker=locationOf(origin+"/modules/worker/paint.mjs",origin);
  d.scripts=[{t:206,end:780,ms:574,forcedLayoutMs:500,owner:launcher,fn:"launch"}];
  let r=buildIncident(g,d,session);
  assert.equal(r.level,"未知");assert.equal(r.forcedLayoutMs,0);assert.equal(r.scripts[0].overlapMs,4);
  d.spans=[{t:20,end:142,children:0,meta:{hook:"controlToken",registration:worker,fn:"paint"},callers:[launcher],parents:[]}];
  r=buildIncident(g,d,session);
  assert.equal(r.level,"直接证据");assert.match(r.summary,/worker/);assert.doesNotMatch(r.summary,/launcher/);
  assert.equal(r.callbacks[0].dispatch[0].packageId,"launcher");
});
test("bounded journal and overflow, reload persistence and scope separation",()=>{
  const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};
  const j=new Journal();j.bind("w","u",storage);
  j.add(Array.from({length:60},(_,i)=>({at:new Date(1000*i).toISOString(),id:"i"+i,summary:"测试",callbacks:[],coverage:{}})));
  j.flush();assert.equal(j.list.length,LIMIT);assert.equal(j.list[0].id,"i59");assert.equal(j.evicted,40);
  assert.ok(Buffer.byteLength(m.get(j.key))<=MAX_BYTES);
  const j2=new Journal();j2.bind("w","u",storage);assert.equal(j2.list[0].id,"i59");const other=new Journal();other.bind("w","other",storage);assert.equal(other.list.length,0);
  j2.clear();assert.equal(JSON.parse(m.get(j2.key)).incidents.length,0);
  const r=new Ring(2);for(const t of [1,2,3])r.push({t});assert.deepEqual(r.values().map(x=>x.t),[2,3]);assert.equal(r.lostThrough,1);
});
test("CPU samples preserve leaf versus ancestor and skip recorder work, not the sampled game callback below it",async()=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,"location"),oldP=globalThis.Profiler;globalThis.location={origin};
  class Profiler extends EventTarget{sampleInterval=20;async stop(){return {resources:[origin+"/modules/test/foo.mjs",origin+"/modules/fvtt-stutter-recorder/scripts/boundaries.mjs"],frames:[{resourceId:0,name:"slow"},{resourceId:1,name:"timed"}],stacks:[{frameId:1},{frameId:0,parentId:0}],samples:[{timestamp:20,stackId:1},{timestamp:45,stackId:0}]}}}
  globalThis.Profiler=Profiler;
  const d=data();const cpu=startCPU({onState:()=>{},onSamples:s=>d.samples.push(s)});
  try{await cpu.flush();assert.equal(d.samples.length,1);assert.equal(d.samples[0].frames[0].fn,"slow");const r=buildIncident(g,d,session);assert.equal(r.samples[0].leafHits,1)}finally{cpu.stop();globalThis.Profiler=oldP;if(old)Object.defineProperty(globalThis,"location",old);else delete globalThis.location}
});
