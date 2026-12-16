import {ID,LABELS,VERSION,r1,Ring,locationOf,functionName} from "./contract.mjs";
import {buildIncident,Episodes} from "./report.mjs";
import {watchHooks} from "./hook-timing.mjs";
import {envelope,watchCore} from "./boundaries.mjs";
import {startCPU} from "./cpu.mjs";
import {Journal} from "./journal.mjs";
import {inputTimeline} from "./input-timing.mjs";
import {watchRollWindows} from "./roll-window.mjs";
import {watchBoardInputs} from "./board-inputs.mjs";
import {desktopNear,frameTrend,validGraphicsGpu} from "./observation.mjs";
import {desktopBridge,watchDesktop} from "./desktop-link.mjs";
import {applyDeep,waitDeep} from "./deep-report.mjs";
import {LOAD_HOOKS,watchWorldLoad} from "./world-load.mjs";
import {watchOperations,attachOperationEvidence} from "./operation-trace.mjs";
import {watchAppWork} from "./app-work.mjs";
import {watchHudWork} from "./hud-work.mjs";
import {makeStartup06} from "./startup06.mjs";
import {watchDepth06GPU} from "./depth06-webgl.mjs";
import {watchCombatCommand06} from "./combat-flow06.mjs";

export const recorder=new Journal();
const ALLOWED_INITIATORS=new Set(["script","link","img","css","fetch","xmlhttprequest","audio","video","other"]);
const INVOKERS=new Set(["classic-script","module-script","event-listener","user-callback","resolve-promise","reject-promise"]);
let localRun=0;
export function launch({frameDisplay,changed,navigation=false,desktopState=()=>{},onPageHide}){
  const now=()=>performance.now(),start=now(),origin=performance.timeOrigin,observers=[],clean=[],entries={};
  // Ordinary HTTP browser clients may not expose crypto.randomUUID.
  const run=globalThis.crypto?.randomUUID?.()??"page-"+Math.round(origin).toString(36)+"-"+(++localRun),
    epoch=t=>Math.round(origin+t),history=recorder.observation;
  const save=(kind,row)=>history.add(kind,row);
  const trend=frameTrend({origin,run,save});
  const episodes=new Episodes(),deepRows=new Map();
  let startupCleared=false,graphics=null;
  const startup=navigation?makeStartup06({origin,publish:row=>{if(!startupCleared&&recorder.keepStartup(row))changed()}}):null;
  const operations=watchOperations({origin,now,deepEnabled:desktopBridge()?.deep===true,
    interaction:row=>startup?.interaction(row),save:row=>{bind();recorder.keepOperation(row);changed()}});
  const bounds=g=>({id:g.id,fromMs:epoch(g.t),toMs:epoch(g.end)});
  function fetched(g){
    const v=deepRows.get(g.id),{fromMs,toMs}=bounds(g);
    return v?.fromMs===fromMs&&v.toMs===toMs?v:null;
  }
  const desktop=watchDesktop({run,now:()=>origin+now(),save:row=>save("samples",row),saveEvent:row=>save("events",row),publish:desktopState,
    saveStartup:row=>startup?.receive(row),
    requests:()=>{
      const ops=operations.requests().slice(0,3);
      return [...episodes.pending.filter(g=>!fetched(g)||fetched(g).pending).slice(0,10-ops.length).map(bounds),...ops];
    },
    saveEvidence:row=>{
      if(row.id?.startsWith("op.")){operations.accept(row);return}
      deepRows.set(row.id,row);if(deepRows.size>40)deepRows.delete(deepRows.keys().next().value);
    }});
  const focusRows=new Ring(16);
  const cap={spans:768,scripts:192,marks:128,phases:32,resources:96,samples:640};
  for(const [k,n] of Object.entries(cap))entries[k]=new Ring(n);
  const session={start,origin,observerDrops:{},cpu:{mode:"unavailable",full:0,intervalMs:null},hooks:false,observers:[],screen:"页面"};
  let alive=true,hidden=document.hidden,visibleSince=hidden?Infinity:(navigation?0:start),timer=0,busy=false,ticker=null,raf=0,source="页面",last=null,meterAt=null,count=0,fps=null,slowN=0,slowAt=0,recoverFrames=0,slowLatched=false;
  let lastMark=null,cpu,unhook=()=>{},core,boardInputs,focused=document.hasFocus?.()??true;
  const boardContext=()=>boardInputs?.context();
  const apps=watchAppWork({operations,currentBoard:boardContext,now});
  const hud=watchHudWork({operations,currentBoard:boardContext,now});
  const combat=watchCombatCommand06({origin,now,hidden:()=>hidden,spans:operations.spans,
    save:row=>{bind();if(recorder.keepCombatCommand06(row))changed()}});
  let eventSeq=0,hiddenAt=hidden?start:null,returning=null,pageFocus=null,windowSignal=null;
  // Only the automatic, not-yet-ready /game bootstrap owns the load snapshot.
  let load=navigation&&!globalThis.game?.ready&&performance.getEntriesByType("navigation")[0]?
    watchWorldLoad({origin,start,hidden,publish:row=>{recorder.keepWorldLoad(row);startup?.worldLoad(row);changed()}}):null;
  const clock=envelope({span:s=>{if(!hidden){entries.spans.push(s);load?.span(s)}}});
  const inputs=inputTimeline({publish:r=>{save("events",{
    ...r,id:run+".p"+r.n,run,fromMs:epoch(r.input.startMs),toMs:epoch(Math.max(r.captureMs,...r.boundaries.map(s=>s.toMs)))
  });operations.inputReady(r)}}),rolls=watchRollWindows({inputs,
    evidence:()=>({spans:entries.spans.values(),scripts:entries.scripts.values(),samples:entries.samples.values()}),
    save:r=>{bind();recorder.addRoll(r);changed()}});
  const on=(obj,type,fn,opts)=>{obj.addEventListener(type,fn,opts);clean.push(()=>obj.removeEventListener(type,fn,opts))};
  function bind(){try{if(!recorder.key)recorder.bind(globalThis.game?.world?.id,globalThis.game?.user?.id)}catch{ /* not yet available */ }}
  function stopGraphics(){const old=graphics;graphics=null;old?.stop()}
  async function diagnostic(mode,location){
    const result=await desktop.diagnostic(mode,location);
    if(mode!=="graphics"||result?.state!=="recording"||!alive||hidden)return result;
    stopGraphics();
    const gpu=watchDepth06GPU(result);graphics=gpu;
    void gpu.done.then(row=>{
      if(!alive||hidden||graphics!==gpu)return;
      graphics=null;
      if(validGraphicsGpu(row)){save("graphicsGpu",{...row,run});changed()}
    });
    return result;
  }
  function phase(key,t=now()){entries.phases.push({key,t})}
  function mark(key){
    const lifecycle=LOAD_HOOKS.has(key)||key==="canvasTearDown";
    if(!alive||(hidden&&!lifecycle))return;
    const t=now();
    if(lifecycle){
      phase(LABELS[key],t);load?.mark(key,t);bind();
      if(key==="ready"||key==="canvasReady")queueMicrotask(()=>{
        if(!alive)return;
        if(key==="ready")load?.ready(now());
        if(globalThis.game?.ready)phase("游戏中");
      });
    }
    if(hidden)return; // Lifecycle timestamps remain valid; background workload timing does not.
    if(lastMark?.key===key&&t-lastMark.t<90){lastMark.count++;return}
    lastMark={t,key,count:1};entries.marks.push(lastMark);
  }
  function snapshot(g,partial){
    const d={loss:{}};
    for(const [k,r] of Object.entries(entries)){d[k]=r.values();if(r.lostThrough>=g.t-(k==="marks"?900:0))d.loss[k]=r.lost}
    d.actions=inputs.actions(g.t,g.end);
    d.focus=focusRows.values().filter(f=>f.firstFrameMs!=null&&f.fromMs<epoch(g.end)&&f.toMs>epoch(g.t)).map(({t,end,...f})=>f);
    const result=buildIncident(g,d,session,partial);
    result.observationRun=run;
    result.desktop=desktopNear(history.samples.values(),epoch(g.t),epoch(g.end),run);
    result.pageHeap=history.heap.values().findLast(s=>s.run===run&&s.sampledAtMs<=epoch(g.end)&&s.sampledAtMs>=epoch(g.t)-6000)??null;
    result.coverage.postContextMs=r1(Math.min(450,Math.max(0,now()-g.end)));
    const timings=inputs.near(g.t,g.end);if(timings.length)result.inputTimings=timings;
    result.coverage.pendingDropped=episodes.overflow;
    const ids=new Set();for(const c of result.callbacks){if(c.owner?.kind==="module")ids.add(c.owner.packageId);for(const f of c.dispatch)if(f.kind==="module")ids.add(f.packageId)}
    for(const s of [...result.scripts,...result.samples])if(s.owner?.kind==="module")ids.add(s.owner.packageId);
    result.versions={core:globalThis.game?.version??null,system:globalThis.game?.system?.id??null,systemVersion:globalThis.game?.system?.version??null,
      modules:Object.fromEntries([...ids].map(id=>[id,globalThis.game?.modules?.get(id)?.version??null]))};
    let reported=result;
    if(desktop.deepEnabled){
      const deep=desktop.status().deep,row=fetched(g);
      reported=applyDeep(result,!partial&&row?.pending?{...row,pending:false,state:row.coverage?.windowCount?row.state:"not-flushed"}:row,
        !partial&&waitDeep(deep.state,row)?{...deep,state:"not-flushed"}:deep);
    }
    return attachOperationEvidence(reported,operations.spans(g.t,g.end),operations.near(g.t,g.end));
  }
  function finish(force=false){
    const stamp=now(),ready=episodes.pending.filter(g=>force||g.end<=stamp-450
      &&(g.end<=stamp-1850||!desktop.awaiting(epoch(g.end)))
      &&(!desktop.deepEnabled||g.end<=stamp-5350||!waitDeep(desktop.status().deep.state,fetched(g))));
    if(!ready.length)return [];
    const rows=ready.map(g=>snapshot(g,false));episodes.pending=episodes.pending.filter(g=>!ready.includes(g));
    bind();recorder.add(rows);load?.add(rows);changed();return rows;
  }
  async function drain(){
    timer=0;if(!alive||busy)return;busy=true;
    try {void desktop.pull();await cpu?.flush();if(alive)finish()}finally{busy=false;if(alive&&episodes.pending.length)queue()}
  }
  function queue(){if(!timer&&!busy)timer=setTimeout(()=>{void drain()},510)}
  function signal(t,end,kind){
    if(!alive||hidden||t<visibleSince||!Number.isFinite(t)||end<=t)return;
    episodes.add(t,end,kind);queue();
  }
  function resetFrames(){trend.flush();last=null;count=0;meterAt=null;slowN=0;recoverFrames=0;slowLatched=false;fps=null}
  function recordEvent(kind,a,b,detail={}){
    const e={id:run+".e"+(++eventSeq),run,kind,fromMs:epoch(a),toMs:epoch(b),...detail};
    save("events",e);return e;
  }
  function beginReturn(reason,t){
    if(returning){if(!returning.via.includes(reason))returning.via.push(reason);return}
    resetFrames();returning={at:t,via:[reason]};
  }
  function endReturn(t,gotFrame){
    if(!returning)return;
    const {at,via}=returning;returning=null;
    const firstFrameMs=gotFrame?r1(t-at):null;
    const row=recordEvent("focus-return",at,t,{via,firstFrameMs,source:gotFrame?source:null});
    focusRows.push({...row,t:at,end:t});
    if(firstFrameMs>=80)signal(at,t,"恢复后首帧等待");
  }
  function tick(){
    if(hidden||!alive)return;const t=now();
    endReturn(t,true);
    if(pageFocus){
      const at=epoch(t);
      if(!document.hidden)save("events",{...pageFocus,toMs:at,firstFrameAtMs:at,source});
      pageFocus=null;
    }
    const limit=ticker?.maxFPS||60,expected=1000/Math.min(60,Math.max(1,limit));
    trend.tick(t,last,source,focused,Math.min(60,limit),last!=null&&t-last>expected*1.75);
    if(last!==null){
      const dt=t-last;
      if(dt>=Math.max(90,expected*2.5)){signal(last,t,source==="棋盘"?"棋盘慢帧":"页面慢帧");slowN=0;recoverFrames=0}
      else if(dt>expected*1.75){recoverFrames=0;
        if(!slowN)slowAt=last;
        if(++slowN>=4&&!slowLatched){signal(slowAt,t,"连续慢帧");slowLatched=true}
      }else{slowN=0;if(++recoverFrames>=6)slowLatched=false}
      count++;
      if(t-meterAt>=750){fps=Math.round(1000*count/(t-meterAt));frameDisplay(fps,source);
        count=0;meterAt=t}
    }else meterAt=t;
    last=t;
  }
  function pageTick(){tick();if(!ticker&&alive&&!hidden)raf=requestAnimationFrame(pageTick)}
  function useTicker(next){
    if(ticker===next&&((next!==null)||raf||hidden))return;
    cancelAnimationFrame(raf);raf=0;if(ticker)ticker.remove(tick);ticker=next;resetFrames();
    source=next?"棋盘":"页面";session.screen=source;
    if(next)next.add(tick);else if(!hidden)raf=requestAnimationFrame(pageTick);
  }
  const listenHook=(k,fn)=>{const id=Hooks.on(k,fn);clean.push(()=>Hooks.off(k,id))};
  function visibility(){
    if(hidden===document.hidden)return;
    const t=now();hidden=document.hidden;visibleSince=hidden?Infinity:t;
    resetFrames();cancelAnimationFrame(raf);raf=0;
    if(hidden){
      load?.noteHidden();
      combat.interrupt();hud.interrupt();operations.interrupt();stopGraphics();
      hiddenAt=t;pageFocus=null;endReturn(t,false);frameDisplay(null,source);
      rolls.suspend();finish(true);inputs.clear();recorder.flush();history.flush();cpu?.stop();cpu=null;
    }else {
      if(hiddenAt!=null)recordEvent("hidden-gap",hiddenAt,t);
      hiddenAt=null;focused=document.hasFocus?.()??focused;beginReturn("visibility",t);
      if(!ticker)raf=requestAnimationFrame(pageTick);cpu=beginCPU();
    }
  }
  function focus(e){
    const t=now();
    if(windowSignal!=="focus"&&desktop.watchesFocus()&&e.isTrusted&&e.target===window){
      windowSignal="focus";
      const visibleAtNotification=!document.hidden;
      const row=recordEvent("page-window-focus",t,t,{visibleAtNotification,firstFrameAtMs:null,source:null});
      pageFocus=visibleAtNotification?row:null;
    }
    if(hidden||focused)return;focused=true;beginReturn("focus",t);
  }
  function blur(e){
    const t=now();pageFocus=null;
    if(windowSignal!=="blur"&&desktop.watchesFocus()&&e.isTrusted&&e.target===window){
      windowSignal="blur";recordEvent("page-window-blur",t,t);
    }
    if(!focused)return;focused=false;if(hidden)return;endReturn(t,false);resetFrames();recordEvent("blur",t,t);
  }
  function connectDesktop(){if(globalThis.game?.user)desktop.begin(game.user.isGM===true)}
  const recorderUI=e=>e.target?.closest?.("#fsr-meter,#fsr-report");
  function beginCPU(){
    if(desktop.deepEnabled){session.cpu={mode:"host-trace",full:0,intervalMs:null};return null}
    return startCPU({onState:s=>{session.cpu=s},onSamples:s=>entries.samples.push(s)});
  }
  function observe(type,consume,extra={}){
    const PO=globalThis.PerformanceObserver;if(!PO?.supportedEntryTypes?.includes(type))return;
    try{const o=new PO((list,_observer,opts)=>{
      if(!alive)return;
      if(opts?.droppedEntriesCount)session.observerDrops[type]=Math.max(session.observerDrops[type]??0,opts.droppedEntriesCount);
      if(hidden)return;
      for(const e of list.getEntries()){if(e.startTime>=visibleSince)consume(e)}
    });o.observe({type,buffered:visibleSince===0,...extra});observers.push(o);session.observers.push(type)}catch{/* Unsupported observer type. */}
  }
  const loaf=e=>{
    const t=e.startTime,end=t+e.duration;
    for(const s of e.scripts??[]){
      const loc=locationOf(s.sourceURL),ms=r1(s.duration);
      entries.scripts.push({t:r1(s.startTime),end:r1(s.startTime+s.duration),ms,owner:loc,fn:functionName(s.sourceFunctionName),
        charIndex:s.sourceCharPosition>=0?s.sourceCharPosition:null,invoker:INVOKERS.has(s.invokerType)?s.invokerType:null,
        forcedLayoutMs:r1(s.forcedStyleAndLayoutDuration||0),pauseMs:r1(s.pauseDuration||0)});
    }
    if(e.duration>=80)signal(t,end,"浏览器长动画帧");
  };
  phase(navigation?"载入世界脚本":"游戏中",start);
  const stop=()=>{
    if(!alive)return;
    const t=now();
    stopGraphics();combat.stop();hud.stop();apps.stop();operations.stop();startup?.stop(epoch(t));
    const termination=desktop.stop(epoch(t));
    load?.stop(t);
    alive=false;clearTimeout(timer);cancelAnimationFrame(raf);if(ticker)ticker.remove(tick);ticker=null;
    for(const o of observers)o.disconnect();cpu?.stop();clock.stop();core?.stop();boardInputs?.stop();unhook();for(const fn of clean.reverse())fn();
    endReturn(t,false);if(hiddenAt!=null)recordEvent("hidden-gap",hiddenAt,t);
    recordEvent("monitor-off",t,t);trend.flush();
    rolls.stop();const committed=finish(true);inputs.clear();recorder.flush();history.flush();
    if(termination)void termination.then(()=>{
      if(committed.length){
        recorder.reviseDesktop(committed,history.samples.values());
        if(desktop.deepEnabled)recorder.revise(committed,r=>{
          const v=deepRows.get(r.id);if(!v)return r;
          const next=applyDeep(r,v,desktop.status().deep);load?.add([next]);return next;
        });
      }
      operations.closeEvidence();
      history.flush();changed();
    });else operations.closeEvidence();
  };
  try{
    recordEvent("monitor-on",start,start);
    observe("long-animation-frame",loaf);
    observe("event",e=>inputs.timing(e),{durationThreshold:16,buffered:false});
    observe("longtask",e=>{if(e.duration>=80)signal(e.startTime,e.startTime+e.duration,"主线程长任务")});
    observe("resource",e=>{if(e.duration>=120)entries.resources.push({t:r1(e.startTime),end:r1(e.responseEnd||e.startTime+e.duration),ms:r1(e.duration),
      type:ALLOWED_INITIATORS.has(e.initiatorType)?e.initiatorType:"other"})});
    core=watchCore(foundry,clock);
    boardInputs=watchBoardInputs(foundry,inputs,{now,begin:hud.begin,end:hud.end});
    apps.install();hud.install();
    unhook=watchHooks(Hooks,{mark,control:boardInputs.control},{clock});session.hooks=true;
    combat.install();
    on(document,"visibilitychange",visibility);
    on(window,"focus",focus);on(window,"blur",blur);
    on(window,"pointerdown",e=>{if(!hidden&&e.isTrusted){
      if(recorderUI(e)){mark("诊断面板");return}
      inputs.capture(e,now(),e.target===globalThis.canvas?.app?.view);mark(e.button===2?"右键":"指针按下");
    }},{capture:true,passive:true});
    on(window,"click",e=>{if(!hidden&&!recorderUI(e))inputs.capture(e,now())},{capture:true,passive:true});
    on(window,"contextmenu",e=>{if(e.isTrusted&&!recorderUI(e))mark("右键菜单")},{capture:true,passive:true});
    on(window,"pagehide",()=>{if(onPageHide)onPageHide();else stop()});
    listenHook("ready",rolls.install);rolls.install();
    listenHook("ready",connectDesktop);if(globalThis.game?.ready)connectDesktop();
    listenHook("ready",hud.install);listenHook("canvasReady",hud.install);
    listenHook("canvasReady",()=>useTicker(globalThis.canvas?.app?.ticker??null));
    listenHook("canvasTearDown",()=>{stopGraphics();useTicker(null)});
    useTicker(globalThis.canvas?.ready?canvas.app?.ticker??null:null);
    if(!hidden)cpu=beginCPU();
    bind();
  }catch(error){stop();throw error}
  return {stop,bind,diagnostic,async allocation(){
      const r=await desktop.allocation();if(alive&&r.state==="recorded"){save("allocation",r);changed()}return r;
    },rollWindows(){const recent=rolls.recent(),ids=new Set(recent.map(r=>r.id));return [...recent,...recorder.rolls.filter(r=>!ids.has(r.id))].slice(0,8)},
    openGap(){return hiddenAt==null?null:{id:run+".gap",run,kind:"hidden-gap",fromMs:epoch(hiddenAt),toMs:epoch(now()),ongoing:true}},
    clear(){
      const t=now();episodes.pending=[];deepRows.clear();rolls.clear();inputs.clear();focusRows.reset();trend.reset();resetFrames();
      stopGraphics();combat.clear();hud.interrupt();operations.clear();startupCleared=true;
      visibleSince=hidden?Infinity:t;if(hidden)hiddenAt=t;returning=null;pageFocus=null;windowSignal=null;load=null;recorder.clear(epoch(t));changed();
    },
    status(){return {running:alive,fps,frameSource:source,visible:!hidden,focused,boardInputBoundary:boardInputs.attached,
      hookTiming:session.hooks,coreStages:[...core.installed],observerTypes:[...session.observers],
      callbackStartMs:r1(start),cpu:{...session.cpu},observerDrops:{...session.observerDrops},ringEvictions:Object.fromEntries(Object.entries(entries).map(([k,r])=>[k,r.lost])),
      rollDialogTiming:rolls.attached,windowMethodObservation:apps.attached,pendingDropped:episodes.overflow,pending:episodes.pending.length,storage:recorder.mode,evicted:recorder.evicted}},
    recent(){const pending=episodes.pending.map(g=>snapshot(g,true));return [...pending,...recorder.list].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,20)}
  };
}
export function makeReport(status,incidents,rollWindows=[],observation,worldLoad,operations=[],startup,combatCommands=[]){
  const version=id=>globalThis.game?.modules?.get(id)?.version??null;
  return {schema:"fvtt-stutter/v1",version:VERSION,client:{core:globalThis.game?.version??null,system:globalThis.game?.system?.id??null,
    systemVersion:globalThis.game?.system?.version??null,midiVersion:version("midi-qol")},status,incidents,rollWindows,...(observation?{observation}:{}),
    ...(worldLoad?{worldLoad}:{}),...(operations.length?{operations}:{}),...(startup?{startup}:{}),
    ...(combatCommands.length?{combatCommands}:{}),
    readAs:{time:"at 为 UTC；其余 atMs/startMs/endMs 为该次页面导航后的毫秒。durationMs 为重叠信号的时间并集，不是 CPU 总和。",
      callback:"hook-sync 的 owner 为注册点，core-stage 为 V13.351 本体 API 定义入口。inclusiveMs 是同步边界（到返回 Promise 为止）；outsideTimedChildrenMs 只扣已计时子调用，不是函数自身 CPU。dispatch 是同步发起栈。",
      samples:"leafHits 是栈顶样本数，stackHits 含子调用；不是精确的 CPU 毫秒。脚本入口与回调、布局可重叠，不可相加。",
      operations:"operation from/toMs 以 navigationAtMs 为零点；按钮命中是上界。ops.stages.ms 只计同步返回，settledByMs 另记异步完成；窄窗口可没触发长帧。windowWork 是实际实例方法，intersectsMs 与停顿相交，不是独占 CPU；只有 operationId 证明对应请求。棋子号仅本次页面监测有效。",
      combatCommands:"收刀按同一账本释放和实际每目标持久回执关联；首个确定锚点通常是账本起手，不与未经配对的确认按钮或之前的 Midi 工作流焊接。时间线全为同导航相对毫秒。结算前后窗口只按时间相交切分，非规则因果；不保留目标原 ID、骰值或 HP 内容。",
      startup:"startup 单独保留一次桌面加载的观测结果。监听就绪、世界回执、棋盘 ready 和首次已确认的输入分别计时；等待数据的时间不能代表服务器处理耗时。",
      graphicsGpu:"graphicsGpu 仅在明确的 WebGL2 图形短窗内查询少量 PIXI 原生 draw，gpuElapsedNs 为引擎回报的纳秒；不是完整帧、模组独占 GPU、显存或应用面板呈现时间。树、CPU 与光栅阶段单列。",
      context:"操作、前后事件和资源耗时仅作时间对齐；不据此判断网络、本体、GPU 或某个模组是根因。",
      observation:"走势、焦点和桌面采样的时钟是 UTC epoch 毫秒；棋盘输入 input/boundaries 的相对毫秒沿用当次页面导航。相邻且同源的帧桶才连线；隐藏区间不计 FPS。firstFrameMs 从页面收到恢复通知计到第一次帧回调，不含 OS 切窗前等待或实际呈现时间。只有 association=event 才证实同一真实按下进入相应棋盘回调；control=true 是同步观察到选中同一棋子。returned 不是 HUD 可见、可点或规则结算。",
      desktop:"本机 Electron 主进程独立采样；cpuCorePct=CPU 秒数增量/墙钟间隔，100% 为一个逻辑核心。每个 PID+createdAtMs 独立计算，首点、进程更替、采样间断无 CPU 数值。workingSetKiB 是驻留工作集；privateKiB 是 Windows 私有提交内存；GPU 进程不代表显卡引擎占用或显存。CPU 区间止于 sampledAtMs，内存是该时刻快照。pageHeap 是页面 JS 堆粗估（字节），不等于进程内存；所有占用仅时间对齐，不按模组分摊。",
      windowFocus:"host-window-* 是 Electron 主进程收到主窗口聚焦或失焦的时刻；page-window-* 是页面收到可信窗口通知的时刻。alignment 按同一开启会话中无竞争的顺序做时间对照，不是共享事件 ID。跨可见性空档、重复或未配对时分列；不把对照间隔当成操作系统切窗、隐藏时间或 CPU 成本。",
      deep:"深度入口使用棋盘渲染主线程的 V8 栈样本和 Chromium 阶段；leafSamples 与 onStackSamples 分开，callers 是该叶的一个实际同步样本。asyncEdges 仅把同一帧、无缓冲损失的同一段、相同原生定时器标识下的单次安排与触发配对；安排栈和回调内执行样本分别报告。其他异步边不推断。不同引擎阶段、样本与回调可重叠，不相加；缺样本不能证明没有工作。",
      allocation:"V8 短窗口分配采样只汇总返回的分配样本及其栈顶代码位置。fromMs/toMs 是宿主请求开始至确认停止的时间界限；样本没有逐对象时间。默认不纳入取样结束前已被 GC 回收的对象。sampledSizesSumBytes 是返回样本的大小字段之和，不是总分配、当前持有者、泄漏、停顿原因或显存。",
      rollWindows:"按下与 click 的 queueMs 各自来自浏览器 Event Timing，不相加；null 表示没有该条目，captureUpperMs 只给上界。association=event 才确认输入。buttonHitByMs 是按钮可命中的观测上界，不是首次绘制。accepted 仅表示观察到真实按钮操作后由系统确认提交。requestStack 是开窗发起栈，不是耗时归责。syncStages 仅计同步返回，证据区间及布局不可相加。"}}}
