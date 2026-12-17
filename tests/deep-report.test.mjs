import assert from "node:assert/strict";
import test from "node:test";
import {applyDeep,waitDeep} from "../scripts/deep-report.mjs";
import {deepCaller,deepStatus} from "../scripts/deep-ui.mjs";
import {buildIncident} from "../scripts/report.mjs";
import {dictionary,setLanguage} from "./localization.mjs";
setLanguage(dictionary("cn"));
const point=(kind,packageId,leafSamples,fn="work")=>({site:{kind,packageId,fn,file:kind==="core"?"scripts/foundry.mjs":`modules/${packageId}/work.mjs`},
  leafSamples,onStackSamples:100});
const mod=(id,count)=>point("module",id,count);
const evidence=(sites,leafSources=sites.filter(s=>s.leafSamples).map(({site:{kind,packageId},leafSamples})=>({kind,packageId,leafSamples})))=>
  ({sampleCount:100,fromMs:10,toMs:210,sites,leafSources});
const row={durationMs:200,summary:"accompanying operator nearby",level:"仅时间相关"};
const pageRow=extra=>buildIncident({id:"merge-fixture",t:10,end:210,signals:{"主线程长任务":{peak:200,count:1}}},
  {spans:[],scripts:[],samples:[],marks:[],phases:[],resources:[],loss:{},...extra},
  {origin:0,start:0,observerDrops:{},cpu:{mode:"host-trace"}});
test("prefer sampled inner callee over the outer caller; a layout interval does not blame a co-occurring mod",()=>{
  const d=evidence([mod("executor-b",75),mod("launcher-a",0)]);
  const r=applyDeep(row,d);
  assert.match(r.summary,/executor-b/);assert.doesNotMatch(r.summary,/launcher-a/);
  const layout=applyDeep(row,{...evidence([mod("launcher-a",20)]),phases:[{phase:"layout",overlapUnionMs:94}]});
  assert.match(layout.summary,/布局.*94/);assert.doesNotMatch(layout.summary,/launcher-a/);
});
test("no wait on a conflict or a final snapshot; absence of a leaf is not a verdict",()=>{
  assert.ok(waitDeep("sampling",{pending:true}));assert.ok(!waitDeep("conflict",null));assert.ok(!waitDeep("sampling",{pending:false}));
  assert.equal(applyDeep(row,evidence([mod("launcher-a",0)])).summary,row.summary);
});
test("show paired timer work separately from a nearby input label",()=>{
  const b=mod("executor-b",97),minor=mod("minor",2);
  const d={...evidence([b,minor]),asyncEdges:[{timerId:1,executedAt:minor,fireFromMs:10,fireToMs:25},
    {timerId:2,executedAt:b,fireFromMs:25,fireToMs:205}]};
  const r=applyDeep({...row,operation:"右键菜单"},d);
  assert.equal(r.operation,"单次定时任务");assert.equal(r.nearbyOperation,"右键菜单");
  assert.match(deepCaller(r),/#2.*executor-b/);
  const exact=applyDeep({...row,operation:"选棋",inputActions:[{kind:"selection",association:"event"}]},d);
  assert.equal(exact.operation,"选棋");assert.equal(exact.nearbyOperation,undefined);
  assert.match(deepCaller(exact),/#2.*executor-b/);
});
test("headline compares every source, not a minority mod against separate core/self/library functions",()=>{
  for(const [kind,id,label] of [["core","foundry","Foundry 本体"],["recorder","fvtt-stutter-recorder","记录器自身"],
    ["library","browser-library","运行库"]]){
    const sites=[mod("minor",20),...Array.from({length:5},(_,i)=>point(kind,id,16,"f"+i))];
    const d=evidence(sites,[{kind,packageId:id,leafSamples:80},{kind:"module",packageId:"minor",leafSamples:20}]);
    const r=applyDeep(row,d);
    assert.equal(r.deepConclusion,"sampled-execution");assert.ok(r.summary.startsWith(label));
    assert.match(r.summary,/80 \/ 100/);assert.doesNotMatch(r.summary,/minor|f\d/);assert.equal(deepCaller(r),null);
  }
});
test("a measured engine interval can lead without reinterpreting the sample counts as milliseconds",()=>{
  const d=evidence([point("core","foundry",80),mod("minor",20)]);
  const phase=ms=>applyDeep(row,{...d,phases:[{phase:"layout",overlapUnionMs:ms}]});
  assert.match(phase(41).summary,/Foundry 本体.*80 \/ 100/);
  const r=phase(155);assert.equal(r.deepConclusion,"engine-phase");assert.match(r.summary,/布局.*155 ms/);
  assert.equal(deepCaller(r),null);
});
test("mixed or mostly opaque samples do not name a culprit; a recorder stack wrapper is not a caller",()=>{
  const b=mod("executor-b",40),core=point("core","foundry",44);
  for(const d of [evidence([core,b]),evidence([mod("minor",20)])]){
    const r=applyDeep({...row,summary:"fallback names a mod"},d);
    assert.equal(r.deepConclusion,"mixed-execution");assert.match(r.summary,/没有明显主导/);
    assert.equal(r.level,row.level);
    assert.doesNotMatch(r.summary,/executor-b|Foundry|minor/);assert.equal(deepCaller(r),null);
  }
  const work={...b,leafSamples:90,callers:[point("recorder","fvtt-stutter-recorder",0,"probe").site]};
  assert.doesNotMatch(deepCaller(applyDeep(row,evidence([work]))),/记录器自身|probe/);
  assert.match(deepStatus({mode:"deep",state:"sampling",nearFullWindows:1}),/缓冲近满，覆盖可能缺失/);
});
test("mixed or single-sample depth evidence leaves a measured hook conclusion in place",()=>{
  const base=pageRow({spans:[{t:25,end:110,children:0,callers:[],parents:[],
    meta:{hook:"canvasPan",registration:mod("measured-hook",0).site,fn:"rebuild"}}]});
  assert.equal(base.level,"直接证据");assert.match(base.summary,/measured-hook.*rebuild.*85 ms/);
  for(const d of [{...evidence([mod("first",1),mod("second",1)]),sampleCount:2},
    {...evidence([mod("singleton",1)]),sampleCount:1}]){
    const r=applyDeep(base,d);
    assert.equal(r.summary,base.summary);assert.equal(r.level,base.level);assert.equal(r.operation,base.operation);
    assert.equal(r.deep,d);assert.equal(r.deepConclusion,"mixed-execution");
  }
});
test("a same-event right click keeps its action title when layout provides the deeper conclusion",()=>{
  const base=pageRow({actions:[{n:1,kind:"right-click",association:"event",boundaries:[
    {target:"board",fromMs:20,toMs:190,syncMs:170,result:"returned"}]}]});
  assert.equal(base.operation,"棋盘右键");assert.match(base.summary,/同一真实按下.*170 ms/);
  const d={...evidence([]),phases:[{phase:"layout",overlapUnionMs:146}]};
  const r=applyDeep(base,d);
  assert.equal(r.operation,"棋盘右键");assert.equal(r.nearbyOperation,undefined);
  assert.equal(r.deepConclusion,"engine-phase");assert.match(r.summary,/布局.*146 ms/);
  assert.deepEqual(r.inputActions,base.inputActions);
  assert.equal(applyDeep(base,{...evidence([mod("singleton",1)]),sampleCount:1}).summary,base.summary);
  const nearby=applyDeep(pageRow({marks:[{key:"右键菜单",t:20,count:1}]}),d);
  assert.equal(nearby.operation,"引擎布局");assert.equal(nearby.nearbyOperation,"右键菜单");
});
