import test,{beforeEach,afterEach} from "node:test";
import assert from "node:assert/strict";
import {dictionary,setLanguage} from "./localization.mjs";
import {describeAction,describeEvent,describeWindowFocus,desktopLabel,incidentProcesses,recentActions,trendPanel} from "../scripts/trend-ui.mjs";
import {operationPanel,windowWorkPanel} from "../scripts/operation-ui.mjs";
import {startup06Panel} from "../scripts/startup06-ui.mjs";
import {combatCommand06Panel} from "../scripts/combat-flow06-ui.mjs";

const node=tag=>({tag,children:[],dataset:{},attributes:{},textContent:"",
  append(...nodes){this.children.push(...nodes)},setAttribute(k,v){this.attributes[k]=v},
  get childElementCount(){return this.children.length}});
const all=n=>[n,...n.children.flatMap(all)];
const read=n=>all(n).map(x=>[x.textContent,x.attributes["aria-label"]].join(" ")).join(" ");
const english=n=>{
  const text=read(n);
  assert.doesNotMatch(text,/\p{Script=Han}|[。；]|FVTTStutter\.|undefined|\{[\w-]+\}/u);
  return text;
};
const cn=dictionary("cn"),en=dictionary("en");
beforeEach(()=>{
  globalThis.document={createElement:node,createElementNS:(_,tag)=>node(tag)};
  setLanguage(en);
});
afterEach(()=>{delete globalThis.game;delete globalThis.document});

test("trend modes keep their button actions, graph descriptions and sampled values",()=>{
  const sample={cpuFromMs:1400,sampledAtMs:2400,processes:[{role:"board",pid:45,cpuCorePct:12.5,workingSetKiB:3072}]};
  const desktop={state:"sampling",samples:[sample]};
  const action={kind:"right-click",fromMs:1500,toMs:1700,input:{queueMs:85},
    boundaries:[{target:"token",action:"clickRight2",syncMs:45,result:"returned",control:true}]};
  const focus={hostToPageMs:15,pageToFirstFrameMs:49,source:"棋盘"};
  const events=[action,{kind:"page-window-focus",fromMs:1700,toMs:1749,alignment:focus},
    {kind:"focus-return",fromMs:1800,toMs:1840,via:["visibility"],firstFrameMs:40,source:"页面"}];
  const obs={windowSeconds:120,desktop,events,frames:[{fromMs:1000,toMs:2000,fps:43,slowFrames:1}]};
  const incident={at:new Date(1700).toISOString(),desktop:{relation:"overlap",cpuOverlapMs:90,sample}};
  let mode="fps";
  const panel=()=>trendPanel(obs,incident,mode,value=>{mode=value});
  const fps=panel();
  assert.match(english(fps),/Frame rate over time.*Intervals with slow frames.*Selected stutter/);
  all(fps).find(n=>n.dataset.trend==="cpu").onclick();
  const cpu=panel();
  assert.match(english(cpu),/CPU usage by process.*Canvas renderer.*100%/);
  all(cpu).find(n=>n.dataset.trend==="memory").onclick();
  assert.match(english(panel()),/Resident memory by process.*Canvas renderer/);
  assert.match(english(incidentProcesses(incident,desktop)),/90 ms.*PID 45.*12\.5%.*3\.0 MiB/);
  assert.match(english(recentActions(obs)),/first page frame callback after 40 ms.*first canvas frame: 49 ms.*85 ms.*45 ms/);
  for(const language of [en,cn]){
    setLanguage(language);
    for(const text of [describeAction(action),describeEvent(events[2]),describeWindowFocus(focus),desktopLabel(desktop)])
      assert.doesNotMatch(text,/[。.]$/);
  }
  assert.match(read(panel()),/近期走势.*驻留内存.*棋盘渲染/);
  assert.equal(describeWindowFocus(focus),"桌面通知 → 页面通知 15 ms → 棋盘首帧 49 ms（仅时间对照）");
});

test("recent actions retain selection IDs, click bounds and synchronous vs. elapsed time",()=>{
  const hud={id:"hud",kind:"token-hud",at:5000,subject:{ordinal:3},association:"same-input",fromMs:12,requestMs:14,
    input:{queueMs:1},lastNotHittableMs:125,hittableByMs:141,terminal:"status-control-hittable",wallMs:129,
    commands:[{clickMs:210,submitMs:215,syncMs:3,resultMs:275,result:"created"}],caller:[{kind:"module",packageId:"demo",fn:"run"}]};
  const sheet={id:"sheet",kind:"sheet-open",at:6000,fromMs:10,requestMs:12,app:{class:"ActorSheet",instance:2},
    terminal:"mounted",commands:[],stages:[{method:"_renderHTML",fromMs:15,ms:11,return:"promise",settledByMs:106}]};
  let selected;
  const panel=()=>operationPanel([hud,sheet],{selected,choose:id=>{selected=id}});
  const first=panel();
  assert.match(english(first),/Recent actions · Canvas right-click.*Token #3.*\+113 ms.*\+129 ms.*Module demo · run.*60 ms.*Status added/);
  const select=all(first).find(e=>e.tag==="select");
  assert.equal(select.attributes["aria-label"],"Select an action");
  select.value="sheet";select.onchange();
  const next=panel();
  assert.equal(next.dataset.operation,"sheet");
  assert.match(english(next),/Opening an actor sheet.*_renderHTML: 11 ms synchronous.*91 ms.*includes waiting/);
  const spans=[{app:sheet.app,method:"_renderHTML",intersectsMs:6,operationId:"sheet"}];
  assert.match(english(windowWorkPanel(spans,{operationRef:{id:"sheet"}})),/ActorSheet #2.*6 ms overlap.*Same request/);
  setLanguage(cn);
  assert.match(read(panel()),/最近操作 · 打开人物卡.*_renderHTML：同步 11 ms，开始 \+5 ms；到 Promise 完成 91 ms/);
});

test("startup separates navigation, join and server times, and preserves unknown values",()=>{
  const row={fromRoute:"join",joinAtMs:100,join:{hittableAtMs:150,submitsAtMs:[400]},hostNavigationAtMs:1500,navigationAtMs:1500,
    association:{auth:"unique-in-join-interval",vend:"unique-in-client-data-interval"},
    page:{timing:{},preloadMs:5,marks:{"ready-dispatch-returned":1345},stages:[{kind:"game-data",fromMs:20,toMs:450}],
      frames:[{fromMs:95,durationMs:81,scripts:[{file:"example.mjs",durationMs:64,forcedLayoutMs:43}]}]},
    native:{fromMs:0,stages:[{kind:"service-listen",toMs:50}],world:{fromMs:50,toMs:99,stages:[]},
      auths:[{state:"ok",fromMs:410,toMs:420}],vends:[{fromMs:1550,toMs:1830}]},
    interaction:{kind:"board-selected",toMs:3010}};
  const joined=english(startup06Panel(row));
  assert.match(joined,/1\.34 s.*not observed.*this press selected a token.*50\.0 ms.*49\.0 ms/);
  assert.match(joined,/250\.0 ms.*1\.10 s.*10\.0 ms.*timing match only.*280\.0 ms.*Game.getData.*43\.0 ms of forced layout/);
  const reload=english(startup06Panel({...row,browserKind:"reload"}));
  assert.doesNotMatch(reload,/successful authentication/);
  setLanguage(cn);
  assert.match(read(startup06Panel(row)),/启动全程 · 从加入页进入.*1\.34 秒.*未观察到.*同一次按下确实选中棋子/);
});

test("a combat timeout is not presented as a resolved action",()=>{
  const row={id:"c06.a.1",kind:"bushi-sheathe",ordinal:1,at:new Date(0).toISOString(),navigationAtMs:0,fromMs:100,toMs:30100,
    state:"incomplete",terminal:"observation-timeout",
    timeline:{windupMs:100,rollsWrittenMs:null,firstMidiMs:null,firstReceiptMs:null,firstHpMs:null,lastHpMs:null,finishMs:null},
    targets:{locked:1,rolled:null,observed:0,details:[{ordinal:1,midiMs:null,receiptMs:null,hpWrite:null}]},
    windows:{relation:"time-overlap",throughMs:30100,before:[],after:[],moreBefore:0,moreAfter:0,afterState:"unavailable"}};
  assert.match(english(combatCommand06Panel(row)),/Bushi: Sheathe.*Resolution unconfirmed.*0\/1.*30-second.*Target #1/);
  setLanguage(cn);
  assert.match(read(combatCommand06Panel(row)),/武臣：收刀.*未确认完整结算.*0\/1.*30 秒观测窗内未见结算标记/);
});
