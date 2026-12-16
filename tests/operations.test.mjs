import {test} from "node:test";
import assert from "node:assert/strict";
import {attachOperationEvidence,summarizeOperation,watchOperations} from "../scripts/operation-trace.mjs";
import {watchAppWork} from "../scripts/app-work.mjs";
import {watchHudWork} from "../scripts/hud-work.mjs";
import {Journal} from "../scripts/journal.mjs";

const tick=async()=>{for(let i=0;i<10;i++)await Promise.resolve()};
const origin=1_800_000_000_000;
const input={pointerdown:{start:1,capture:2,native:null},n:1};
const context=object=>({target:"token",object,gesture:input,action:"clickRight",at:2});

test("Sub-35 ms input and a 43 ms native callback are bounded operations without any global slow episode",()=>{
  let at=0;
  const rows=new Map(),ops=watchOperations({origin,now:()=>at,deepEnabled:true,save:r=>rows.set(r.id,r)});
  for(const [index,span] of [4,43].entries()){
    const from=10+index*100,target={};
    const row=ops.begin("token-hud",{from,request:from+1,input:{n:index+1},subject:ops.target(target),association:"same-input"});
    at=from+span;ops.finish(row,"status-control-not-observed");
  }
  const seen=[...rows.values()];
  assert.deepEqual(seen.map(r=>r.wallMs),[4,43]);
  assert.deepEqual(seen.map(r=>r.subject.ordinal),[1,2]);
  assert.equal(ops.requests().length,2);
  const j=new Journal(),store=new Map(),shim={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  j.bind("world","gm",shim);
  for(const row of seen)j.keepOperation(row);
  j.flush();const restored=new Journal();restored.bind("world","gm",shim);
  assert.deepEqual(restored.operations,seen.toReversed());
  restored.flush();
});

test("exact render options name the sheet, a nearby pan or independent window method only supports time alignment",()=>{
  const r={startMs:1,endMs:43,durationMs:42,inputActions:[],operation:"镜头移动",level:"时间相关",summary:"nearby pan"};
  const s={id:"o",kind:"sheet-open",association:"application-request"};
  const span={t:2,end:33,fromMs:2,toMs:33,app:{class:"Tidy5eCharacterSheetQuadrone"},method:"_createComponent"};
  const near=attachOperationEvidence(r,[span],[s]);
  assert.equal(near.operation,"镜头移动");
  assert.equal(near.operationRef,undefined);
  const exact=attachOperationEvidence(r,[{...span,operationId:"o"}],[s]);
  assert.equal(exact.operation,"打开人物卡");assert.equal(exact.nearbyOperation,"镜头移动");
  assert.equal(exact.operationRef.id,"o");assert.equal(exact.windowWork[0].intersectsMs,31);
  const fused={...r,startMs:1,endMs:1490,durationMs:1489,level:"直接证据",summary:"单个脚本入口内的强制布局 322ms"};
  const provenWithin=attachOperationEvidence(fused,[{...span,operationId:"o"}],[s]);
  assert.equal(provenWithin.operation,"打开人物卡");
  assert.equal(provenWithin.summary,fused.summary,"presence of one actual open does not replace the broader strong cause evidence");
});

test("a native pending operation becomes an exact reply and only explicit nested ids introduce 'contains'",()=>{
  let time=40,last;
  const ops=watchOperations({origin,now:()=>time,deepEnabled:true,save:r=>last=r});
  const o=ops.begin("sheet-open",{from:10,request:15});
  const parent={id:1,method:"_renderHTML",app:{instance:1},ms:30,fromMs:20,toMs:50,settledByMs:130,return:"promise"},
    child={id:2,parentId:1,method:"_createComponent",app:{instance:1},ms:16,fromMs:24,toMs:40,return:"sync"};
  ops.stage(o,child);ops.stage(o,parent);time=155;ops.finish(o,"mounted");
  assert.match(last.summary,/创建人物卡组件同步 16 ms；包含它的生成窗口内容同步 30 ms.+完成 110 ms/);
  assert.doesNotMatch(summarizeOperation({...o,stages:[parent,{...child,parentId:null}]}),/包含/);
  assert.equal(last.depthState,"pending");
  const request=ops.requests()[0];ops.accept({...request,fromMs:request.fromMs+1,state:"recorded"});
  assert.equal(last.depthState,"pending");
  ops.accept({...request,pending:true});assert.equal(last.depthState,"pending");
  ops.accept({...request,state:"unavailable"});assert.equal(last.depthState,"unavailable");
});

test("a wait and the synchronously measured Tidy child are separate, and the original promise is preserved",async()=>{
  let at=4,release,returned;
  const actor={documentName:"Actor"},token={actor};
  class ApplicationV2 {
    document=actor;rendered=false;element={isConnected:false};
    _configureRenderOptions(o){at+=1}
    _renderHTML(ctx,o){this._createComponent();return new Promise(y=>{release=y})}
    render(o){this._configureRenderOptions(o);
      returned=this._renderHTML(null,o).then(()=>{this.rendered=true;this.element.isConnected=true;return this});
      return returned}
  }
  class Tidy5eCharacterSheetQuadrone extends ApplicationV2{_createComponent(){at+=8}}
  const env={foundry:{applications:{api:{ApplicationV2}}},game:{modules:new Map([["tidy5e-sheet",{active:true}]])}};
  const rows=new Map(),ops=watchOperations({origin,now:()=>at,save:r=>rows.set(r.id,r)});
  const scope={action:"clickLeft2",gesture:input,object:token};
  const app=watchAppWork({operations:ops,env,now:()=>at,hidden:()=>false,currentBoard:()=>scope});app.install();
  const s=new Tidy5eCharacterSheetQuadrone(),result=s.render({force:true});
  assert.equal(result,returned);
  at=87;release();await result;await tick();
  const [o]=rows.values(),component=o.stages.find(s=>s.method==="_createComponent"),asyncStage=o.stages.find(s=>s.method==="_renderHTML");
  assert.equal(o.association,"same-input");assert.equal(o.terminal,"mounted");
  assert.deepEqual({from:component.fromMs,to:component.toMs,ms:component.ms,packageId:component.code.packageId},
    {from:5,to:13,ms:8,packageId:"tidy5e-sheet"});
  assert.equal(asyncStage.ms,8);assert.equal(asyncStage.settledByMs,87);
  app.stop();assert.equal(Object.hasOwn(s,"_createComponent"),false);
});

test("late A / B binds cannot take C's status button or its command",async()=>{
  let at=2,active=null;
  const actors=Array.from({length:3},()=>({statuses:new Set(),effects:new Map()})),toks=actors.map(actor=>({actor}));
  const palette={isConnected:true,matches:s=>s.includes("togglePalette"),closest:()=>null,contains:x=>x===palette};
  const effect={dataset:{action:"effect",statusId:"fixture"}};
  const closes=new Set();
  const hud={object:null,element:{isConnected:true,querySelector:()=>palette,contains:x=>x===effect||x===palette},
    activePalette:"effects",get actor(){return this.object?.actor},bind(t){this.object=t;return new Promise(resolve=>pending.set(t,resolve))},
    addEventListener:(name,fn)=>{if(name==="close")closes.add(fn)},removeEventListener:(name,fn)=>closes.delete(fn),
    options:{actions:{togglePalette(){},effect:{handler(_e,node){return this.actor.toggleStatusEffect(node.dataset.statusId)}}}}};
  const pending=new Map(),published=new Map();
  for(const a of actors)a.toggleStatusEffect=function(s){
    const e={id:"effect",parent:this,statuses:new Set([s])};this.effects.set(e.id,e);this.statuses.add(s);return Promise.resolve(e)};
  const ops=watchOperations({origin,now:()=>at,save:r=>published.set(r.id,r)});
  const env={canvas:{hud:{token:hud}},document:{hidden:false,elementFromPoint:()=>palette},IntersectionObserver:class {
    constructor(cb){this.cb=cb}observe(){queueMicrotask(()=>this.cb([{intersectionRect:{x:0,y:0,width:5,height:5}}]))}disconnect(){}}
  };
  const obs=watchHudWork({operations:ops,env,now:()=>at,currentBoard:()=>active});
  obs.install();
  for(const [i,t] of toks.entries()){
    at=(i+1)*10;active=context(t);active.gesture={...input,n:i+1,pointerdown:{...input.pointerdown,start:at}};
    obs.begin(active);hud.bind(t);obs.end(active,{toMs:at,syncMs:0,result:"returned"});active=null;
  }
  hud.object=null;for(const close of closes)close(); // The prior bind closes while the newest mount is still queued.
  hud.object=toks[2];pending.get(toks[2])();await tick();pending.get(toks[0])();pending.get(toks[1])();await tick();
  at=43;await hud.options.actions.effect.handler.call(hud,{isTrusted:true,timeStamp:at},effect);await tick();
  const [a,b,c]=[...published.values()];
  assert.deepEqual([a.terminal,b.terminal,c.terminal],["bind-superseded","bind-superseded","status-control-hittable"]);
  assert.equal(c.subject.ordinal,3);assert.equal(c.commands[0].result,"created");
  assert.deepEqual(actors.map(a=>a.statuses.has("fixture")),[false,false,true]);
  assert.equal(a.commands.length+b.commands.length,0);obs.stop();
});

test("same-generation HUD retries transient occlusion, bounds persistent occlusion, and drops a superseded timer",async()=>{
  let at=1,serial=0,ctx=null,uncover=185;
  const timers=new Map(),published=new Map();
  const later=(fn,after)=>{const id=++serial;timers.set(id,{fn,at:at+after});return id};
  const cancel=id=>timers.delete(id);
  const drive=end=>{
    for(;;){
      const next=[...timers].filter(([,t])=>t.at<=end).sort(([,a],[,b])=>a.at-b.at)[0];
      if(!next)break;
      const [id,t]=next;timers.delete(id);at=t.at;t.fn();
    }
    at=end;
  };
  const btn={isConnected:true,matches:()=>false,closest:()=>null,contains:x=>x===btn};
  const hud={object:null,element:{isConnected:true,querySelector:()=>btn},bind(t){this.object=t}};
  const env={canvas:{hud:{token:hud}},document:{hidden:false,elementFromPoint:()=>at>=uncover?btn:{}},
    IntersectionObserver:class{constructor(cb){this.cb=cb}
      // Delivery may have been queued before disconnect; the generation guard is independent.
      observe(){later(()=>this.cb([{intersectionRect:{x:1,y:1,width:7,height:7}}]),3)}
      disconnect(){}}
  };
  const ops=watchOperations({origin,now:()=>at,save:r=>published.set(r.id,r)});
  const probe=watchHudWork({env,operations:ops,currentBoard:()=>ctx,now:()=>at,later,cancel});probe.install();
  function issue(n){
    const object={};ctx={...context(object),at,gesture:{n,pointerdown:{start:at,capture:at,native:null}}};
    probe.begin(ctx);hud.bind(object);probe.end(ctx,{syncMs:1,toMs:at+1,result:"returned"});
    const id=ctx.operation.id;ctx=null;return id;
  }
  const transient=issue(1);
  drive(470);
  const a=published.get(transient);
  assert.equal(a.terminal,"status-control-hittable");
  assert.ok(a.lastNotHittableMs<uncover&&a.hittableByMs>=uncover&&a.probeChecks===3);
  assert.ok(a.probeMs>=0);

  uncover=Infinity;
  const replaced=issue(2);drive(471);const permanent=issue(3);drive(2500);
  const b=published.get(replaced),c=published.get(permanent);
  assert.equal(b.terminal,"bind-superseded");assert.equal(b.hittableByMs,null);assert.equal(b.probeChecks,undefined);
  assert.equal(c.terminal,"status-control-blocked-or-unobserved");assert.ok(c.lastNotHittableMs!=null&&c.probeChecks===5);
  assert.equal(c.hittableByMs,null);assert.equal(timers.size,0);
  probe.stop();
});
