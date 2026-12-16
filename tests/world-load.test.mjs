import assert from "node:assert/strict";
import test from "node:test";
import {watchWorldLoad} from "../scripts/world-load.mjs";
import {Journal,LIMIT} from "../scripts/journal.mjs";
import {makeReport} from "../scripts/monitor.mjs";

const origin=1796217693938;
const event=(id,startMs,endMs,on=origin)=>({id,at:new Date(on+startMs).toISOString(),startMs,endMs,durationMs:endMs-startMs,
  summary:"实测 "+id,level:"直接证据",phase:"世界初始化",callbacks:[],coverage:{}});
test("real navigation milestones and the most relevant startup rows outlive more than twenty later incidents",()=>{
  const data=new Map(),store={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  const journal=new Journal();
  journal.bind("w","u",store);
  const w=watchWorldLoad({origin,start:624.6,publish:r=>journal.keepWorldLoad(r)});
  w.mark("init",1347.3);w.mark("setup",2443.9);w.mark("canvasInit",3379.7);w.mark("canvasReady",4591.7);w.mark("ready",4592.6);
  w.span({t:1800.1,end:2348.4,meta:{kind:"core-stage",hook:"世界文档初始化",fn:"Game.initializeDocuments",registration:null}});
  w.ready(4800);
  const init=event("docs",1800,2561),cross=event("cross",4566,5618),pre=event("before-attach",75,613);
  const later=Array.from({length:25},(_,i)=>event("later-"+i,7000+i*500,7100+i*500));
  journal.add([init,cross,...later]);w.add([pre,init,cross,...later,event("other-page",1800,2800,origin-20_000)]);
  w.mark("canvasReady",14_000);w.mark("setup",15_000); // later scene draws don't replace the first milestones
  assert.equal(journal.list.length,LIMIT);assert.ok(!journal.list.some(r=>r.id==="docs"||r.id==="cross"));
  assert.deepEqual(journal.worldLoad.incidents.map(r=>[r.id,r.loadOverlapMs,r.crossesReady]),[
    ["docs",761,false],["cross",234,true]]);
  assert.equal(journal.worldLoad.milestones.canvasReady,4591.7);
  assert.equal(journal.worldLoad.stages[0].syncMs,548.3);
  assert.equal(journal.worldLoad.coverage.beforeAttach,"browser-buffer-only");
  journal.flush();
  const restored=new Journal();restored.bind("w","u",store);
  assert.deepEqual(makeReport({},restored.list,[],undefined,restored.worldLoad).worldLoad,journal.worldLoad);
  const other=new Journal();other.bind("w","other",store);assert.equal(other.worldLoad,null);
  restored.clear();assert.equal(restored.worldLoad,null);
});
test("background and stopped navigations keep only observed marks, never substitute browser load or a future ready",()=>{
  const w=watchWorldLoad({origin,start:630,hidden:true,publish:()=>{}});
  w.mark("loadEventEnd",700);w.mark("init",1200);w.stop(1510);
  w.mark("canvasReady",3000);w.mark("ready",3100);w.ready(3130);
  assert.deepEqual(w.latest().milestones,{init:1200});
  assert.equal(w.latest().state,"interrupted");
  assert.equal(w.latest().throughMs,1510);
  assert.equal(w.latest().coverage.hiddenDuringLoad,true);
  assert.equal(w.latest().coverage.endBoundary,"monitor-stopped");
});
