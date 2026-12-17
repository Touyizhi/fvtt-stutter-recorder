import assert from "node:assert/strict";
import test from "node:test";
import {splitCombatWindowWork06,validCombatCommand06,watchCombatCommand06} from "../scripts/combat-flow06.mjs";
import {combatCommand06Panel} from "../scripts/combat-flow06-ui.mjs";
import {dictionary,setLanguage} from "./localization.mjs";
setLanguage(dictionary("cn"));

const MOD="low-level-special-arts", PAID="lowLevelBushiRelease";
const timeOrigin=1_800_000_000_000;
const receipt=(combat,r,t)=>"flags."+MOD+".bushiSettled."+combat+"."+r+t;
const ledger=(source,part="")=>"flags."+MOD+".bushi."+source+".release"+part;
const combat=(id="test-combat")=>({id,started:true,flags:{[MOD]:{bushiEncounter:"test-epoch",bushi:{}}}});
const actor=(uuid="Actor.test-private")=>({uuid,name:"离线角色私名",flags:{[MOD]:{bushiSettled:{}}}});
const target=(id,a)=>({id,actorUuid:a.uuid,dice:7});
const payment=(combat,release,t,a)=>({[PAID]:{combat:combat.id,release,target:t,actor:a.uuid},
  midi:{targetUuid:"Scene.privateScene.Token."+t}});
function fixture(spans){
  let time=0,next=0,visible=true,saves=0;
  const scheduled=new Map(),listeners=new Map(),rows=new Map();
  const hooks={
    on(name,fn){const id=++next;listeners.set(id,{name,fn});return id},
    off(name,id){assert.equal(listeners.get(id)?.name,name);listeners.delete(id)}
  };
  function emit(name,...args){
    for(const op of listeners.values())if(op.name===name)assert.equal(op.fn(...args),undefined);
  }
  const timers={
    set(fn,delay){const id=++next;scheduled.set(id,{fn,at:time+delay});return id},
    clear(id){scheduled.delete(id)}
  };
  function advance(to){
    assert.ok(to>=time,`clock moved backward ${time} → ${to}`);
    for(;;){
      const [id,event]=[...scheduled.entries()].sort((a,b)=>a[1].at-b[1].at)[0]??[];
      if(!event||event.at>to)break;
      time=event.at;scheduled.delete(id);event.fn();
    }
    time=to;
  }
  const watch=watchCombatCommand06({origin:timeOrigin,now:()=>time,hooks,spans,timers,hidden:()=>!visible,
    save:row=>{assert.ok(validCombatCommand06(row));rows.set(row.id,row);saves++}});
  watch.install();watch.install();
  function phase(c,s,r,p,targets,rolled=targets?.map(t=>t.id),{dotted=false,replayPhaseOnly=false,opaqueDiff=false}={}){
    const b=c.flags[MOD].bushi,state=b[s]??={};
    const rollRows=rolled?.map(id=>({id,amount:37,roll:"serializedRollPrivate"}));
    state.release={...state.release,id:r,phase:p,targets:targets??state.release?.targets,
      ...(p!=="windup"&&rollRows?{rolls:rollRows}:{})};
    const patch=p==="windup"?state.release:p==="rolled"&&!replayPhaseOnly?{phase:p,rolls:rollRows}:{phase:p};
    const diff=dotted?Object.fromEntries(Object.entries(patch).map(([k,v])=>[ledger(s,"."+k),v])):
      {flags:{[MOD]:{bushi:{[s]:{release:patch}}}}};
    emit("updateCombat",c,opaqueDiff?{_id:c.id}:diff);
  }
  function apply(c,r,t,a,{hp=true,flag=true,dotted=false,options=payment(c,r,t,a)}={}){
    const settled=a.flags[MOD].bushiSettled;
    if(flag)(settled[c.id]??={})[r+t]=true;
    const diff=hp?(dotted?{"system.attributes.hp.temp":4}:{system:{attributes:{hp:{temp:4}}}}):{};
    if(flag){
      if(dotted)diff[receipt(c.id,r,t)]=true;
      else diff.flags={[MOD]:{bushiSettled:{[c.id]:{[r+t]:true}}}};
    }
    emit("updateActor",a,diff,options);
  }
  const midi=(c,r,t,a,opts=payment(c,r,t,a))=>emit("dnd5e.preApplyDamage",a,4,{},opts);
  return {watch,advance,emit,phase,apply,midi,rows,values:()=>[...rows.values()],row:()=>[...rows.values()][0],
    stats:()=>({saves,scheduled:scheduled.size,listeners:listeners.size}),setVisible:value=>{visible=value}};
}

test("seven targets: split synthetic window spans crossing the finish time",()=>{
  const windows=[
    {id:1,app:{kind:"actor-sheet",class:"NPCActorSheet",instance:1},method:"_replaceHTML",fromMs:800,toMs:1350},
    {id:2,app:{kind:"actor-sheet",class:"NPCActorSheet",instance:1},method:"_renderPart",partId:"spells",fromMs:1100,toMs:1210},
    {id:1,app:{kind:"combat-tracker",class:"CombatTracker5e",instance:2},method:"_replaceHTML",fromMs:970,toMs:1050}
  ];
  const f=fixture((a,b)=>windows.filter(s=>s.fromMs<b&&a<s.toMs));
  const c=combat("privateCombat"),a=Array.from({length:7},(_,i)=>actor("Actor.private-"+i)),
    targets=a.map((a,i)=>target("privateTarget"+(i+1),a)),r="privateRelease",s="privateSource";
  f.advance(100);f.phase(c,s,r,"windup",targets);
  f.advance(200);f.phase(c,s,r,"rolled",targets);
  for(let i=0;i<7;i++){f.advance(300+i*100);f.apply(c,r,targets[i].id,a[i])}
  f.advance(1000);f.phase(c,s,r,"done",targets);
  assert.equal(f.row().windows.afterState,"pending");
  f.advance(3100);
  const row=f.row();assert.equal(row.state,"done");assert.equal(row.targets.observed,7);
  assert.deepEqual(row.timeline,{windupMs:100,rollsWrittenMs:200,firstMidiMs:null,firstReceiptMs:300,
    firstHpMs:300,lastHpMs:900,finishMs:1000});
  assert.equal(row.windows.afterState,"captured");
  assert.equal(row.windows.before.find(w=>w.app.class==="NPCActorSheet"&&w.method==="_replaceHTML").overlapMs,200);
  assert.equal(row.windows.after.find(w=>w.app.class==="NPCActorSheet"&&w.method==="_replaceHTML").overlapMs,350);
  assert.equal(row.windows.after.find(w=>w.partId==="spells").overlapMs,110);
  assert.ok(row.windows.before.some(w=>w.app.class==="CombatTracker5e"&&w.overlapMs===30));
  assert.ok(row.windows.after.some(w=>w.app.class==="CombatTracker5e"&&w.overlapMs===50));
  assert.doesNotMatch(JSON.stringify(row),/private|离线角色私名|serializedRoll|actorUuid|damage|intersectsMs/i);
  assert.equal(validCombatCommand06({...row,account:"should-not-export"}),false);
  f.watch.stop();
});

test("only matching same-write receipts count and zero/immune settlement is a receipt",()=>{
  const f=fixture(),c=combat(),a=actor(),b=actor("Actor.wrong"),r="test-release",s="test-source",t="left",u="right",
    list=[target(t,a),target(u,a)];
  f.advance(100);f.emit("midi-qol.preTargetingV2",{workflow:{sequenceId:"midi-permit"},usage:{midiOptions:{bushiPermit:"midi-permit"}}});
  f.emit("updateCombat",c,{"flags.low-level-special-arts.bushi.test-source.targets.x.n":2});
  assert.equal(f.rows.size,0);
  f.phase(c,s,r,"windup",list,undefined,{dotted:true});
  f.advance(4200);f.phase(c,s,r,"rolled",list,undefined,{dotted:true});
  f.advance(4250);f.midi(c,r,t,a,payment(c,r,u,b));f.midi(c,r,t,a,payment(c,"midi-permit",t,a));
  f.apply(c,r,"unknown",a);f.apply(c,r,t,b);f.apply(c,r,t,a,{flag:false});
  assert.equal(f.row().timeline.firstMidiMs,null);assert.equal(f.row().targets.observed,0);
  f.advance(4260);f.midi(c,r,t,a);
  f.advance(4280);f.apply(c,r,t,a,{dotted:true});
  const before=f.stats().saves;
  f.advance(4290);f.apply(c,r,t,a);f.phase(c,s,r,"rolled",list);
  assert.equal(f.stats().saves,before);
  f.advance(4300);f.midi(c,r,u,a);
  f.advance(4500);f.apply(c,r,u,a,{hp:false});
  f.advance(4600);f.phase(c,s,r,"done",list);
  const row=f.row();assert.equal(row.state,"done");assert.equal(row.targets.observed,2);
  assert.deepEqual(row.targets.details,[{ordinal:1,midiMs:4260,receiptMs:4280,hpWrite:true},
    {ordinal:2,midiMs:4300,receiptMs:4500,hpWrite:false}]);
  assert.equal(row.timeline.firstHpMs,4280);assert.equal(row.timeline.lastHpMs,4280);
  f.watch.stop();
});

test("combat and actor scope survive reverse completion, identical target ids, and linked actors",()=>{
  const f=fixture(),c1=combat("combat-one"),c2=combat("combat-two"),a=actor(),r="same-id",s="same-src",t="same-target",
    list=[target(t,a)];
  f.advance(100);f.phase(c1,s,r,"windup",list);
  f.advance(200);f.phase(c2,s,r,"windup",list);
  f.advance(300);f.phase(c1,s,r,"rolled",list);
  f.advance(400);f.phase(c2,s,r,"rolled",list);
  f.advance(450);f.apply(c2,r,t,a);
  f.advance(480);f.phase(c2,s,r,"done",list);
  f.advance(500);f.apply(c1,r,t,a);
  f.advance(510);f.phase(c1,s,r,"done",list);
  const [first,second]=f.values();
  assert.deepEqual([first.timeline.firstReceiptMs,first.timeline.finishMs,second.timeline.firstReceiptMs,second.timeline.finishMs],[500,510,450,480]);
  assert.equal(first.state,"done");assert.equal(second.state,"done");
  f.watch.stop();
});

test("does not attach a shared stamped receipt when two release scopes are indistinguishable",()=>{
  const f=fixture(),c=combat(),a=actor(),t="same-target",r="duplicate-id",list=[target(t,a)];
  f.advance(1);f.phase(c,"source-one",r,"windup",list);
  f.advance(2);f.phase(c,"source-two",r,"windup",list);
  f.advance(5);f.phase(c,"source-one",r,"rolled",list);f.phase(c,"source-two",r,"rolled",list);
  f.advance(10);f.midi(c,r,t,a);f.apply(c,r,t,a);
  f.advance(20);f.phase(c,"source-one",r,"done",list);f.phase(c,"source-two",r,"done",list);
  for(const row of f.values()){
    assert.equal(row.state,"incomplete");assert.equal(row.terminal,"done-partial");
    assert.equal(row.timeline.firstMidiMs,null);assert.equal(row.targets.observed,0);
  }
  f.watch.stop();
});

test("keeps missing start and late receipts visible without manufacturing timestamps",()=>{
  const f=fixture(),c=combat(),a=actor(),r="seen-late",s="source",t="target",list=[target(t,a)];
  f.advance(300);f.apply(c,r,t,a);assert.equal(f.rows.size,0);
  f.advance(900);f.phase(c,s,r,"rolled",list,undefined,{replayPhaseOnly:true});
  assert.equal(f.row().timeline.windupMs,null);
  assert.equal(f.row().timeline.rollsWrittenMs,null);
  assert.equal(f.row().targets.rolled,1);
  f.advance(960);f.phase(c,s,r,"done",list);
  assert.equal(f.row().terminal,"done-partial");
  f.advance(990);f.apply(c,r,t,a);
  assert.equal(f.row().terminal,"done");assert.equal(f.row().timeline.finishMs,960);
  assert.equal(f.row().targets.details[0].receiptMs,990);
  f.watch.stop();
});

test("an opaque Combat update cannot turn a snapshot into proof of the same-release done write",()=>{
  const f=fixture(),c=combat(),a=actor(),r="tracked-release",s="source",t="target",list=[target(t,a)];
  f.advance(1);f.phase(c,s,r,"windup",list);
  f.advance(2);f.phase(c,s,r,"rolled",list);
  f.advance(3);f.apply(c,r,t,a);
  f.advance(4);f.phase(c,s,r,"done",list,undefined,{opaqueDiff:true});
  assert.equal(f.rows.size,1);assert.equal(f.row().timeline.finishMs,null);
  f.watch.stop();assert.equal(f.row().terminal,"monitor-stopped");
});

test("done without all rolls/receipts remains incomplete; phase-only counters do not fill holes",()=>{
  const f=fixture(),c=combat(),a=actor(),r="some-missing",s="source",t="target",u="gone",list=[target(t,a),target(u,a)];
  f.advance(100);f.phase(c,s,r,"windup",list);
  f.advance(250);f.phase(c,s,r,"rolled",list,[t]);
  f.advance(300);f.apply(c,r,u,a);f.apply(c,r,t,a);
  f.advance(410);f.phase(c,s,r,"done",list,[t]);
  assert.equal(f.row().state,"incomplete");assert.equal(f.row().terminal,"done-partial");
  assert.deepEqual(f.row().targets,{locked:2,rolled:1,observed:1,details:[
    {ordinal:1,midiMs:null,receiptMs:300,hpWrite:true},{ordinal:2,midiMs:null,receiptMs:null,hpWrite:null}]});
  f.watch.stop();
});

test("clear, stop and hidden page retire observers without retaining future callbacks or falsely completing",()=>{
  const f=fixture(),c=combat(),a=actor(),t="target",list=[target(t,a)];
  f.advance(100);f.phase(c,"source-one","old-id","windup",list);
  f.watch.clear();f.rows.clear();
  f.advance(120);f.phase(c,"source-one","old-id","rolled",list);
  f.advance(130);f.apply(c,"old-id",t,a);f.phase(c,"source-one","old-id","done",list);
  assert.equal(f.rows.size,0);
  f.advance(140);f.phase(c,"source-two","visible-id","windup",list);
  f.setVisible(false);f.watch.interrupt();assert.equal(f.row().terminal,"page-hidden");
  f.advance(150);f.phase(c,"source-other","hidden-id","windup",list);
  assert.equal(f.rows.size,1);
  f.setVisible(true);
  f.advance(160);f.phase(c,"source-other","hidden-id","rolled",list);
  assert.equal(f.values()[1].timeline.windupMs,null);
  f.watch.stop();
  assert.equal(f.values()[1].terminal,"monitor-stopped");
  const saved=f.stats();
  assert.equal(saved.scheduled,0);assert.equal(saved.listeners,0);
  f.advance(90000);f.apply(c,"hidden-id",t,a);f.phase(c,"source-other","hidden-id","done",list);
  assert.deepEqual(f.stats(),saved);
});

test("observations end without a done signal on timeout or combat deletion",()=>{
  const f=fixture(),c=combat(),a=actor(),t="target",list=[target(t,a)];
  f.advance(10);f.phase(c,"source-one","first","windup",list);
  f.advance(30_020);
  assert.equal(f.row().terminal,"observation-timeout");
  assert.equal(f.row().toMs,30_010);
  f.advance(30_100);f.phase(c,"source-two","second","windup",list);
  f.advance(30_110);f.emit("deleteCombat",c);
  assert.equal(f.values()[1].terminal,"combat-ended");
  assert.equal(f.values()[1].timeline.finishMs,null);
  f.watch.stop();
});

test("a window spanning the observation boundary reports clipped times and retains overlap semantics",()=>{
  const s={app:{kind:"actor-sheet",class:"NPCActorSheet",instance:3},id:1,parentId:null,
    method:"_replaceHTML",fromMs:19,toMs:26};
  const w=splitCombatWindowWork06([s,s],20,25,24);
  assert.equal(w.relation,"time-overlap");assert.equal(w.before.length,1);assert.equal(w.after.length,1);
  assert.equal(w.before[0].overlapMs,4);assert.equal(w.after[0].overlapMs,1);assert.equal(w.before[0].ms,7);
});

test("the FPS section names the actual release, completion and independently measured windows",()=>{
  class Element {
    children=[];textContent="";dataset={};
    constructor(tagName){this.tagName=tagName}
    append(...nodes){this.children.push(...nodes)}
    text(){return this.textContent+this.children.map(x=>x.text()).join("\n")}
  }
  const old=globalThis.document;globalThis.document={createElement:tag=>new Element(tag)};
  try{
    const f=fixture(()=>[{app:{kind:"actor-sheet",class:"NPCActorSheet",instance:1},id:1,method:"_replaceHTML",fromMs:20,toMs:30}]);
    const c=combat(),a=actor(),t="t",list=[target(t,a)];
    f.advance(10);f.phase(c,"s","r","windup",list);
    f.advance(15);f.phase(c,"s","r","rolled",list);
    f.advance(22);f.midi(c,"r",t,a);f.apply(c,"r",t,a);
    f.advance(25);f.phase(c,"s","r","done",list);
    f.advance(2050);
    const section=combatCommand06Panel(f.values());assert.equal(section.tagName,"details");
    assert.equal(section.children[0].textContent,"最近战斗操作 · 武臣：收刀 · 已结算 · 1/1 已回执");
    const contents=section.text();assert.match(contents,/骰值写入 \+5 ms/);
    assert.match(contents,/结算完成前[\s\S]*5 ms 相交/);assert.match(contents,/结算完成后[\s\S]*5 ms 相交/);
    assert.match(contents,/逐目标回执 · 1\/1/);assert.match(contents,/只按时间对照/);
    f.watch.stop();
  }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old}
});
