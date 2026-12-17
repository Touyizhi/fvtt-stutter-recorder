import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {dictionary,setLanguage} from "./localization.mjs";
import {label,t,locale} from "../scripts/i18n.mjs";
import {presentIncident,presentRoll,presentOperation,summaryText} from "../scripts/presentation.mjs";
import {buildIncident} from "../scripts/report.mjs";
import {describeRoll} from "../scripts/roll-report.mjs";
import {summarizeOperation} from "../scripts/operation-trace.mjs";
import {applyDeep} from "../scripts/deep-report.mjs";
import {LABELS,KINDS} from "../scripts/contract.mjs";

const cn=dictionary("cn"),en=dictionary("en");
const han=/\p{Script=Han}/u;
function flatten(dict,prefix="",out={}){
  for(const [k,v] of Object.entries(dict)){
    const path=prefix?prefix+"."+k:k;
    if(typeof v==="string")out[path]=v;else flatten(v,path,out);
  }
  return out;
}
test("packaged languages have complete strings, matching parameters and no dangling literal keys",()=>{
  const zh=flatten(cn.translations.FVTTStutter),english=flatten(en.translations.FVTTStutter);
  assert.deepEqual(Object.keys(english).sort(),Object.keys(zh).sort());
  const parameters=s=>(s.match(/{[^}]+}/g)??[]).sort();
  for(const [k,v] of Object.entries(english)){
    assert.ok(v.trim()&&zh[k].trim(),k);
    assert.doesNotMatch(v,han,k);
    assert.deepEqual(parameters(v),parameters(zh[k]),k);
  }
  const scripts=new URL("../scripts/",import.meta.url);
  for(const file of readdirSync(scripts).filter(f=>f.endsWith(".mjs"))){
    const source=readFileSync(new URL(file,scripts),"utf8");
    for(const [_,k] of source.matchAll(/\b(?:t|key)\("([A-Z][\w-]*(?:\.[\w-]+)+)"\s*[,)]/g))
      assert.ok(Object.hasOwn(english,k),file+" "+k);
  }
});

test("V13 uses cn or zh variants for Simplified Chinese, and falls back to English",()=>{
  for(const lang of ["cn","zh-CN","zh-cn","zh"]){
    setLanguage(dictionary(lang));
    assert.equal(t("Settings.open"),"查看最近卡顿");
    assert.equal(locale(),"zh-CN");
  }
  for(const lang of ["en","fr","en-GB"]){
    setLanguage(dictionary(lang));
    assert.equal(locale(),"en-US");
    assert.equal(t("Settings.open"),"View recent stutters");
    for(const raw of [...Object.values(LABELS),...Object.values(KINDS)])assert.doesNotMatch(label(raw),han);
    assert.equal(label("custom-hook"),"custom-hook");
  }
});

const moduleSite={kind:"module",packageId:"example",file:"modules/example/main.mjs",fn:"schedule"};
function incident(data={},signal="主线程长任务"){
  return buildIncident({t:20,end:220,id:"x",signals:{[signal]:{peak:200,count:1}}},
    {spans:[],marks:[],scripts:[],samples:[],phases:[],resources:[],loss:{},...data},
    {origin:1,start:1,observerDrops:{},cpu:{mode:"sampling"}});
}
test("historical v1 evidence uses the original conclusion and identifiers without mutating history",()=>{
  const script={t:22,end:212,ms:190,owner:moduleSite,fn:"doWork"};
  const meta={hook:"controlToken",kind:"hook-sync",fn:"onSelect",registration:moduleSite};
  const callback=extra=>incident({spans:[{t:24,end:174,meta:{...meta,...extra},children:30,callers:[],parents:[]}]});
  const rows=[incident(),incident({marks:[{t:25,key:"controlToken",count:1},{t:30,key:"指针按下",count:1}]},"连续慢帧"),
    incident({samples:[{t:50,frames:[moduleSite]},{t:51,frames:[moduleSite]}]}),
    callback({}),callback({kind:"core-stage",hook:"准备战斗追踪器"}),callback({kind:"render-stage",hook:"画布渲染提交"}),
    incident({scripts:[script]}),incident({scripts:[{...script,owner:{kind:"core"}}]}),
    incident({scripts:[{...script,forcedLayoutMs:140}]}),
    incident({actions:[{kind:"selection",association:"event",boundaries:[{target:"token",fromMs:24,toMs:180,syncMs:156,result:"returned"}]}]}),
    incident({focus:[{firstFrameMs:90,source:"页面"}]},"恢复后首帧等待"),
    applyDeep(incident(),{phases:[{phase:"layout",overlapUnionMs:142}]}),
    applyDeep(incident(),{sampleCount:5,leafSources:[{kind:"core",packageId:"foundry",leafSamples:5}]}),
    applyDeep(incident(),{sampleCount:7,leafSources:[{kind:"core",packageId:"foundry",leafSamples:1}]})];
  for(const raw of rows){
    const original=structuredClone(raw);
    setLanguage(en);
    const view=presentIncident(raw);
    assert.doesNotMatch([view.summary,view.missing,view.phase,view.operation,view.level,...view.signals.map(s=>s.type)].join(" "),han);
    assert.doesNotMatch(view.summary,/undefined|FVTTStutter/);
    assert.equal(summaryText(raw.summary),view.summary);
    assert.equal(view.durationMs,raw.durationMs);
    assert.deepEqual(raw,original);
    setLanguage(cn);
    assert.deepEqual(presentIncident(raw),original);
  }
  setLanguage(en);
  assert.match(presentIncident(rows[3]).summary,/onSelect.*example.*150 ms/);
  assert.match(presentIncident(rows[4]).summary,/150 ms.*120 ms/);
  assert.equal(summaryText("unchanged: 模组名"),"unchanged: 模组名");
});

test("a v1 roll and a nested actor sheet keep timing, attribution and waiting semantics",()=>{
  setLanguage(en);
  const row=describeRoll({request:120,render:124,renderedAt:315,end:340,hit:340,link:"event",stages:[{ms:90}],
    gesture:{pointerdown:{start:0,capture:105,native:{start:0,dispatch:100}}}},
    {scripts:[{owner:moduleSite,fn:"calculate",t:10,end:110,ms:100,forcedLayoutMs:45}],spans:[],samples:[]});
  const roll=presentRoll(row);
  assert.match(roll.explanation[0],/calculate.*example.*90 ms/);
  assert.equal(roll.explanation.length,2);
  assert.doesNotMatch(roll.summary+roll.explanation.join(" "),han);
  const sheet={kind:"sheet-open",stages:[
    {method:"_renderHTML",fromMs:10,toMs:40,ms:30,id:1,settledByMs:120},
    {method:"_createComponent",fromMs:12,toMs:28,ms:16,parentId:1}
  ]};
  sheet.summary=summarizeOperation(sheet);
  assert.match(presentOperation(sheet).summary,/16 ms.*30 ms.*110 ms.*including waits/);
  assert.match(sheet.summary,han);
});
