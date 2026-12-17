import assert from "node:assert/strict";
import test,{afterEach,beforeEach} from "node:test";
import {allocationPanel,deepDetails,deepStatus} from "../scripts/deep-ui.mjs";
import {depth06Controls,depth06Details,depth06GpuDetails,depth06Progress} from "../scripts/depth06-ui.mjs";
import {depth06Conclusion} from "../scripts/depth06-share.mjs";
import {dictionary,setLanguage} from "./localization.mjs";

const node=tag=>({tag,textContent:"",dataset:{},children:[],append(...xs){this.children.push(...xs)}});
beforeEach(()=>{globalThis.document={createElement:node}});
afterEach(()=>{delete globalThis.document;delete globalThis.game});
const flatten=n=>[n,...n.children.flatMap(flatten)];
const text=n=>flatten(n).map(el=>el.textContent).join(" ");
const site={kind:"module",packageId:"example",file:"modules/example/view.mjs",line:17,column:3,fn:"render"};
const deep={mode:"deep",state:"sampling",diagnostics:{retentionAllowed:true}};
const leaf={site,leafSamples:2,onStackSamples:3};
const sample={sampleCount:2,unknownSourceCount:0,sites:[{site,sampleCount:2,sampledSizesSumBytes:524288}]};
const evidence={
  coverage:{cpuCoveredMs:56,phaseCoveredMs:38,uncoveredMs:0},sampleCount:3,unknownLeafCount:1,sites:[leaf],
  phases:[{phase:"layout",overlapUnionMs:31,events:1,peakMs:31}],
  depth06:{coverage:{messageHandles:1,linkedMessageHandles:1},
    messages:[{sentBy:site,executedAt:leaf,overlapMs:5,waitWallMs:8}],
    layout:[{phase:"style",overlapMs:7,triggeredBy:site,writerBasis:"node-in-next-style-pass",writers:[{role:"class",site,count:2}]}],
    graphics:[{phase:"raster-task",overlapUnionMs:2,events:1,peakMs:2}],
    imagePaints:[{type:"png",sizePx:[128,128,64,64],overlapMs:1}]}
};

test("deep evidence localizes recorded phases, sources and measurements at render time",()=>{
  setLanguage(dictionary("cn"));
  assert.match(text(deepDetails(evidence)),/深度证据.*模组 example.*布局.*31 ms/);
  setLanguage(dictionary("en"));
  const gpu={state:"recorded",fromMs:0,untilMs:5000,samples:[{draw:"drawElements",mode:"triangles",gpuElapsedNs:15234,
    fromMs:100,toMs:100.2,count:6,instanceCount:2,submitter:site}]};
  const obs={desktop:{deep},allocation:{...sample,fromMs:0,toMs:5000,coverage:{clipped:true}}};
  const report=[deepStatus({...deep,nearFullWindows:1}),text(deepDetails(evidence)),text(depth06Details(evidence)),
    text(depth06GpuDetails(gpu)),text(depth06GpuDetails({state:"disjoint"})),text(allocationPanel(obs,{running:true}))].join(" ");
  assert.doesNotMatch(report,/\p{Script=Han}|FVTTStutter\.|undefined|\{\w+\}/u);
  assert.match(report,/Deep evidence.*Module example.*view\.mjs:17:3.*Layout.*31 ms/);
  assert.match(report,/class change ×2.*next style recalculation.*Raster task.*128×128 px.*64×64 px/);
  assert.match(report,/15,234 ns.*100\.0–100\.2 ms.*2 instances.*clock discontinuity.*0\.50 MiB/);
});

test("translated diagnostics retain their command names, deadlines and source coordinates",()=>{
  setLanguage(dictionary("en"));
  const untilMs=Date.now()+5000;
  const active=depth06Controls(deep,{running:true,result:{state:"recording",mode:"layout",untilMs}});
  assert.match(text(active),/Layout capture.*Load latest/);
  assert.match(depth06Progress({diagnostics:{asyncState:"waiting",asyncUntilMs:untilMs}}),/Breakpoint ready/);
  let request;
  const elements=flatten(depth06Controls(deep,{running:true,incident:evidence,start:(...args)=>{request=args}}));
  const probe=elements.find(el=>el.dataset.depth06==="async-probe");
  assert.equal(probe.disabled,false);
  probe.onclick();
  assert.deepEqual(request,["async-probe",{file:site.file,line:17,column:3}]);
  const result={mode:"retention-compare",state:"snapshot-budget",budget:{wireMiB:384},restartRequired:true};
  assert.match(text(depth06Controls(deep,{running:true,result})),/384 MiB.*Sample allocations for 5 seconds/);
});

test("changing language translates isolated findings limits without changing the exported evidence",()=>{
  for(const result of [
    {mode:"async-probe",state:"async-hit",hit:site,parents:[]},
    {mode:"retention-compare",state:"allocation-only",sampling:sample},
    {mode:"retention-compare",state:"captured",groups:[{cohort:1,objects:2,allocatedAt:site}]}
  ]){
    setLanguage(dictionary("cn"));
    const {limits:cn,...original}=depth06Conclusion(result);
    setLanguage(dictionary("en"));
    const {limits:en,...translated}=depth06Conclusion(result);
    assert.deepEqual(original,translated);
    assert.equal(en.length,cn.length);
    assert.match(cn.join(" "),/\p{Script=Han}/u);
    assert.doesNotMatch(en.join(" "),/\p{Script=Han}|FVTTStutter\./u);
  }
});
