import test from "node:test";
import assert from "node:assert/strict";
import {depth06Controls} from "../scripts/depth06-ui.mjs";
import {depth06Conclusion} from "../scripts/depth06-share.mjs";
import {dictionary,setLanguage} from "./localization.mjs";
setLanguage(dictionary("cn"));

const node=tag=>({tag,textContent:"",dataset:{},children:[],append(...xs){this.children.push(...xs)}});
const spread=n=>[n,...n.children.flatMap(spread)];
function controls(deep,options){
  const old=globalThis.document;
  try{
    globalThis.document={createElement:node};
    return spread(depth06Controls(deep,{running:true,start(){},...options}));
  }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old;}
}
const soon=()=>Date.now()+2500;

test("a terminal retention reply retires Compare before the status poll",()=>{
  const deep={state:"sampling",diagnostics:{retentionAllowed:true,retentionState:"tracking",retentionTier:"graph",retentionUntilMs:soon()}};
  const view=controls(deep,{result:{mode:"retention-compare",state:"snapshot-budget",budget:{wireMiB:384},restartRequired:true}});
  const text=view.map(n=>n.textContent).join(" ");
  assert.doesNotMatch(text,/已开始跟踪新分配|检查当前保留/);
  assert.match(text,/384 MiB.*深度会话已结束/);
  assert.ok(view.find(n=>n.dataset.depth06==="retention-baseline").disabled);
});

test("budget fallback tells the GM to read allocation sources, not a retaining path",()=>{
  const deep={state:"sampling",diagnostics:{retentionAllowed:true,retentionState:"idle"}};
  const view=controls(deep,{result:{mode:"retention-baseline",state:"tracking",deadlineMs:soon(),tier:"allocation"}});
  const action=view.find(n=>n.dataset.depth06==="retention-compare");
  assert.equal(action.textContent,"查看分配来源");
  assert.equal(action.disabled,false);
  assert.match(view.map(n=>n.textContent).join(" "),/已开始分配抽样/);
});

test("a completed first graph enables release comparison before the next host poll",()=>{
  const deep={state:"sampling",diagnostics:{retentionAllowed:true,retentionState:"collecting",busy:"retention-compare"}};
  const view=controls(deep,{result:{mode:"retention-compare",state:"captured",deadlineMs:soon(),
    groups:[],locatedObjects:0}});
  const compare=view.find(n=>n.dataset.depth06==="retention-compare");
  assert.equal(compare.textContent,"比较释放后");
  assert.equal(compare.disabled,false);
});

test("an explicit conclusion keeps only ranked safe script sites and verified comparison counts",()=>{
  const fake={mode:"retention-compare",state:"compared",paths:"/fixture/PRIVATE_HOLDER",
    request:{file:"PRIVATE_FORM_INPUT"},targetId:"PRIVATE_OBJECT_1337",
    snapshotBytes:2580,baseline:{state:"captured",snapshotBytes:2800,trackedObjects:10,locatedObjects:7,
      graph:{nodes:125,edges:300,paths:"indexed",allocationTree:"available",rawGraph:"PRIVATE_GRAPH"},
      groups:[{cohort:7,objects:10,shallowBytes:1024,
        allocatedAt:{file:"modules/fixture-a/a.mjs",line:21,column:3,fn:"PRIVATE_INFERRED_NAME",packageId:"private-label"},
        definedAt:{file:"/worlds/secret/hidden.mjs",line:29},
        holder:{type:"closure",site:{file:"modules/fixture-b/b.mjs",line:42,column:1}},
        path:[{edge:"property",name:"PRIVATE_PROPERTY"}],ids:[177,272],fate:"strong-path"}]},
    groups:[{cohort:7,checked:8,present:1,absentAfterGC:700}]};
  const file=depth06Conclusion(fake),group=file.groups[0];
  assert.equal(file.firstGraph.nodes,125);assert.equal(file.groups.length,1);
  assert.deepEqual(group.allocationSite,{kind:"module",packageId:"fixture-a",file:"modules/fixture-a/a.mjs",line:21,column:3});
  assert.equal(group.retainingSite.definition.line,42);
  assert.equal(group.objectDefinition,null);
  assert.deepEqual(group.comparison,{checked:8,present:1,absentAfterGc:7});
  assert.doesNotMatch(JSON.stringify(file),/PRIVATE|secret|private-label|"path"|"ids"|"cohort"/);
  assert.equal(depth06Conclusion({...fake,mode:"retention-unsafe"}),null);
  const prior=depth06Conclusion({...fake,state:"timeout"});
  assert.equal(prior.stage,"capture-only");assert.equal(prior.comparisonStoppedBecause,"timeout");
  assert.equal(prior.groups[0].comparison,null);
});

test("async conclusion excludes unconstrained URLs, source names, runtime arguments and entered forms",()=>{
  const fake={mode:"async-probe",state:"async-hit",parentAvailable:true,request:{file:"SECRET_FIELD"},
    hit:{file:"modules/fixture-b/exec.mjs",line:10,column:1,fn:"SECRET_FN",url:"http://172.0.0.1/SECRET_URL"},
    parents:[{kind:"await",top:{file:"modules/fixture-a/send.mjs",line:3},scope:"SECRET_ARG",
      related:[{file:"https://external.test/script.js",line:27},{file:"modules/fixture-c/next.mjs?secret=SECRET_QUERY",line:26}]}]};
  const x=depth06Conclusion(fake);
  assert.equal(x.treatment,"v8-async-parent");assert.equal(x.hit.line,10);
  assert.equal(x.parents[0].kind,"await");assert.equal(x.parents[0].top.packageId,"fixture-a");
  assert.deepEqual(x.parents[0].related,[]);
  assert.doesNotMatch(JSON.stringify(x),/SECRET|http:|external\.test/);
});
