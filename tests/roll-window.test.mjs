import test from "node:test";
import assert from "node:assert/strict";
import {inputTimeline,eventTime} from "../scripts/input-timing.mjs";
import {describeRoll} from "../scripts/roll-report.mjs";
import {watchRollWindows} from "../scripts/roll-window.mjs";
import {Journal} from "../scripts/journal.mjs";
const input=(type,timeStamp,pointerId=1)=>({isTrusted:true,isPrimary:type==="pointerdown",type,timeStamp,pointerId,button:0,detail:1});
const evidence={scripts:[],spans:[],samples:[]};
test("native queue, fallback upper bound, mouse hold and ambiguous gestures stay separate",()=>{
  const t=inputTimeline(),a=input("pointerdown",100),b=input("click",1300);t.capture(a,210);t.capture(b,1305);
  t.timing({name:"pointerdown",startTime:100,processingStart:208});
  const {gesture:g,link}=t.match(b,1310);assert.equal(link,"event");assert.equal(t.match({originalEvent:b},2000).gesture,g);
  assert.equal(eventTime(g.pointerdown).queueMs,108);assert.deepEqual(eventTime(g.click),{startMs:1300,processingStartMs:null,queueMs:null,captureUpperMs:5});
  assert.equal(t.near(125,170)[0].event,"pointerdown");t.capture(input("pointerdown",1350),1351);
  assert.equal(t.match(null,1355).link,"ambiguous");t.clear();assert.equal(t.match(b,1360).link,"none");
});
test("wall clock is not build CPU; caller, measured work and inferred click stay separate",()=>{
  const r={request:120,render:124,renderedAt:315,end:340,hit:340,link:"time-only",gesture:{pointerdown:{start:0,capture:105,native:{start:0,dispatch:100}}},
    stages:[],caller:[{kind:"module",packageId:"launcher"}],state:"hittable",checks:1,maxCheck:0.2};
  const e={...evidence,scripts:[{owner:{kind:"module",packageId:"blocker"},fn:"busy",t:10,end:110,ms:100,forcedLayoutMs:45}]};
  let w=describeRoll(r,e);assert.equal(w.verdict,"opening-wait");assert.equal(w.opening.downToButtonUpperMs,null);
  assert.equal(w.evidence.queue[0].overlapMs,90);assert.equal(w.evidence.queue[0].wholeScriptLayoutMs,45);
  r.link="event";w=describeRoll(r,e);assert.equal(w.verdict,"input-queue");assert.equal(w.opening.downToButtonUpperMs,340);
  r.stages=[{stage:"_prepareContext",fromMs:132,ms:90}];w=describeRoll(r,e);assert.equal(w.verdict,"mixed");
  assert.ok(!w.evidence.opening.some(e=>e.site?.packageId==="launcher"));
});
test("dice reports persist without needing an overlapping slow-frame incident, replace by ID, clear together",()=>{
  const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
  const j=new Journal();j.bind("w","u",storage);
  const row={id:"r",at:"2026-11-30",input:{},opening:{accepted:false},evidence:{}};
  j.addRoll(row);j.addRoll({...row,opening:{accepted:true}});j.flush();
  const next=new Journal();next.bind("w","u",storage);assert.equal(next.rolls.length,1);assert.ok(next.rolls[0].opening.accepted);
  next.clear();const clean=new Journal();clean.bind("w","u",storage);assert.equal(clean.rolls.length,0);
});
test("pre-open wait and post-render observation cannot be reported as synchronous build work",()=>{
  const r={request:180,render:181,renderedAt:192,end:205,hit:205,link:"event",trigger:"click",gesture:{click:{start:30,capture:32,native:null}},
    stages:[],caller:[],state:"hittable",checks:1,maxCheck:0};
  const report=describeRoll(r,evidence);assert.equal(report.verdict,"before-window");assert.equal(report.opening.downToButtonUpperMs,null);
  r.request=40;r.render=41;r.renderedAt=52;
  assert.equal(describeRoll(r,evidence).verdict,"button-wait");
});
test("overflow in a burst of dice opens does not serialize history on the ninth input",()=>{
  const saved=new Map();for(const [k,v] of Object.entries({document:{hidden:false},location:{origin:"http://localhost"},game:{dnd5e:{applications:{dice:{}}}}})){
    saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,value:v})
  }
  class Dice extends EventTarget{static configure(){const a=new this();a.render();return a}render(){}close(){}}
  game.dnd5e.applications.dice.RollConfigurationDialog=Dice;let writes=0;
  const w=watchRollWindows({inputs:inputTimeline(),evidence:()=>evidence,save:()=>writes++});
  try{w.install();for(let i=0;i<10;i++)Dice.configure();assert.equal(w.recent().length,8);assert.equal(writes,0);
    w.stop();assert.equal(writes,8);assert.ok(!Object.hasOwn(Dice.prototype,"_prepareContext"));
  }finally{w.stop();for(const [k,d] of saved)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}
});
