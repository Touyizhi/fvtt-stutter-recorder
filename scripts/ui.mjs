import {ID,displayOwner,LABELS} from "./contract.mjs";
import {desktopLabel,describeAction,describeEvent,describeWindowFocus,incidentProcesses,recentActions,trendPanel} from "./trend-ui.mjs";
import {allocationPanel,deepCaller,deepDetails,deepStatus} from "./deep-ui.mjs";
import {operationPanel,windowWorkPanel} from "./operation-ui.mjs";
import {startup06Panel} from "./startup06-ui.mjs";
import {depth06Controls,depth06Details,depth06GpuDetails,depth06Progress} from "./depth06-ui.mjs";
import {combatCommand06Panel} from "./combat-flow06-ui.mjs";
const node=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
const time=s=>new Date(s).toLocaleTimeString("zh-CN",{hour12:false});
const site=s=>s?s.file+(s.line!=null?":"+s.line+(s.column!=null?":"+s.column:""):""):"没有取得位置";
const modeName=s=>s.running?"●  自动记录中":s.failed?"监测未能启动":"监测已关闭";
const toggleName=s=>s.running?"停止监测":s.failed?"关闭监测开关":"开启监测";
function updateText(el,value){
  if(el&&el.textContent!==value)el.textContent=value;
}

function worldLoadPanel(load){
  const el=node("details","fsr-detail fsr-world-load");
  el.append(node("summary","","最近一次世界加载 · "+new Date(load.navigationAtMs).toLocaleString("zh-CN",{hour12:false})));
  const end=load.state==="ready"?"到 ready 同步监听器返回（导航后 "+load.throughMs+" ms）":
    load.state==="interrupted"?"监测途中停止（导航后 "+load.throughMs+" ms）；未确认 ready 完成":"仍在观测；未确认 ready 完成";
  el.append(node("p","fsr-note","导航后 "+load.attachedMs+" ms 接入回调计时，"+end+"。此前只有浏览器仍保留的信号；不含服务器启动。"+
    (load.coverage.hiddenDuringLoad?"加载期间有后台空档，不计后台帧或回调耗时。":"")));
  const milestones=Object.entries(load.milestones);
  if(milestones.length)el.append(node("p","fsr-note",milestones.map(([key,ms])=>(LABELS[key]??key)+" "+ms+" ms").join(" · ")+"（监听器收到时）"));
  if(load.milestones.canvasReady==null)el.append(node("p","fsr-note","未观测到首次棋盘就绪通知。"));
  if(load.stages.length)el.append(node("p","fsr-note",load.stages.map(s=>(s.fn??s.hook)+(s.owner?.kind==="module"?"（"+s.owner.packageId+"）":"")+
    " "+s.syncMs+" ms").join(" · ")+"（实测同步边界，互相可重叠）"));
  for(const r of load.incidents){
    const row=node("div","fsr-row"),title=node("b","",r.loadOverlapMs+" ms 与加载相交"+(r.crossesReady?" · 跨过 ready":""));
    row.append(title,node("div","fsr-location",r.summary));el.append(row);
  }
  if(!load.incidents.length)el.append(node("p","fsr-note","当前没有已确认与加载观测窗口相交的慢条目。"));
  return el;
}

export function makeUI(api,mirror,desktopStatus){
  let hud=null,numberText=null,panel=null,Panel,corner="top-right";
  // Mirror the sidebar on this button. A body:has(...) rule also invalidates
  // unrelated board overlays when labels or windows are inserted.
  function syncSidebar(){
    hud?.toggleAttribute("data-sidebar-expanded",!!document.getElementById("sidebar-content")?.classList.contains("expanded"));
  }
  function mount(){
    if(hud||!document.body)return;
    hud=node("button","fsr-meter");hud.id="fsr-meter";hud.type="button";hud.dataset.corner=corner;
    hud.title="查看最近一次卡顿";hud.setAttribute("aria-label","实时帧率，查看最近一次卡顿");
    const number=node("b");numberText=document.createTextNode("—");number.append(numberText);
    hud.append(node("i","fsr-led"),number,node("span","","FPS"));
    globalThis.Hooks?.on("renderSidebar",syncSidebar);
    globalThis.Hooks?.on("collapseSidebar",syncSidebar);
    syncSidebar();
    hud.addEventListener("click",open);document.body.append(hud);
  }
  function unmount(){
    if(hud){
      globalThis.Hooks?.off("renderSidebar",syncSidebar);
      globalThis.Hooks?.off("collapseSidebar",syncSidebar);
      hud.remove();hud=numberText=null;
    }
    panel?.clearDepth();
  }
  // Keep the Text node: replacing children can invalidate styles far beyond the meter.
  function frames(fps,source){const v=fps==null?"—":String(fps);if(numberText&&numberText.data!==v)numberText.data=v;
    if(hud&&hud.dataset.source!==source){hud.dataset.source=source;hud.title=source+"实时帧率 · 点击查看最近一次卡顿"}}
  function position(v){corner=v;if(hud)hud.dataset.corner=v}
  function changed(){
    if(!panel?.rendered)return;
    const state=api.status();
    updateText(panel.element.querySelector(".fsr-mode"),modeName(state));
    updateText(panel.element.querySelector("[data-monitor]"),toggleName(state));
    for(const status of panel.element.querySelectorAll(".fsr-host-state"))updateText(status,desktopLabel(desktopStatus())+"。");
    const deep=panel.element.querySelector(".fsr-deep-state");if(deep)updateText(deep,deepStatus(desktopStatus().deep));
    const progress=panel.element.querySelector(".fsr-depth06-progress");if(progress)updateText(progress,depth06Progress(desktopStatus().deep));
    if(panel.provisional||panel.waitingOperation&&api.operationStatus(panel.waitingOperation)!=="pending"){
      panel.waitingOperation=null;void panel.render({force:false});
    }
    else {const b=panel.element.querySelector("[data-refresh]");if(b)updateText(b,"读取最新记录")}
  }
  function exportFile(){const report=api.report(),blob=new Blob([JSON.stringify(report,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download="fvtt-stutter-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),4000)}
  function initClass(){
    if(Panel)return Panel;
    Panel=class extends foundry.applications.api.ApplicationV2{
      static DEFAULT_OPTIONS={id:"fsr-report",classes:["fsr-report"],window:{title:"FVTT 卡顿记录器",icon:"fa-solid fa-wave-square",resizable:true},
        position:{width:736,height:760}};
      selected=null;operationSelected=null;waitingOperation=null;provisional=false;trendMode="fps";allocBusy=false;allocResult=null;
      depthEpoch=0;depthBusy=false;depthResult=null;
      clearDepth(){this.depthEpoch++;this.depthBusy=false;this.depthResult=null}
      _onClose(...args){this.clearDepth();return super._onClose(...args)}
      async beginDepth(mode,location){
        if(this.depthBusy)return;
        const generation=++this.depthEpoch;
        this.depthBusy=true;this.depthResult=null;void this.render({force:false});
        try{
          const res=await api.depthDiagnostic(mode,location);
          if(generation===this.depthEpoch&&this.rendered&&api.status().running)this.depthResult=res;
        }finally{
          if(generation===this.depthEpoch){this.depthBusy=false;if(this.rendered)void this.render({force:false})}
        }
      }
      async _renderHTML(){
        const {status,incidents,rollWindows,observation,worldLoad,operations,startup,combatCommands}=api.report(),
          r=incidents.find(v=>v.id===this.selected)??incidents[0];
        if(r)this.selected=r.id;this.provisional=!!r?.provisional;
        const root=node("section","fsr-body");
        const bar=node("div","fsr-toolbar"),go=node("button","","刷新");go.type="button";go.dataset.refresh="";
        go.onclick=()=>{this.selected=null;this.operationSelected=null;void this.render({force:false})};
        const save=node("button","","导出 JSON");save.type="button";save.onclick=exportFile;
        const toggle=node("button","",toggleName(status));toggle.type="button";toggle.dataset.monitor="";
        toggle.onclick=async()=>{
          toggle.disabled=true;
          try{
            await game.settings.set(ID,"enabled",!game.settings.get(ID,"enabled"));
            if(this.rendered)await this.render({force:false});
          }catch(error){globalThis.ui?.notifications?.error(error.message)}
          finally{toggle.disabled=false}
        };
        bar.append(node("span","fsr-mode",modeName(status)),toggle,go,save);root.append(bar);
        const body=node("div","fsr-scroll");root.append(body);
        if(r){
          const label=node("label","fsr-select-label","最近卡顿");const select=node("select");select.setAttribute("aria-label","选择卡顿记录");
          for(const x of incidents){const opt=node("option","",time(x.at)+"　"+x.durationMs+" ms　"+x.operation);opt.value=x.id;select.append(opt)}
          select.value=r.id;select.onchange=()=>{this.selected=select.value;this.operationSelected=null;void this.render({force:false})};
          label.append(select);body.append(label);
          const heading=node("header","fsr-reading");const a=node("div");
          const sheet=r.operationRef?.kind==="sheet-open",reference=operations?.find(o=>o.id===r.operationRef?.id);
          a.append(node("span","fsr-eyebrow",r.level+(r.provisional?" · 正在补齐":"")),node("h2","",sheet?"慢段内确认："+r.operation:r.operation));
          const big=node("strong","fsr-duration",String(r.durationMs));big.title="该条卡顿的墙钟区间";
          big.append(node("small",""," ms"));heading.append(a,big);
          body.append(heading,node("p","fsr-summary",r.summary),node("p","fsr-meta",time(r.at)+" · "+r.phase+" · "+r.signals.map(s=>s.type).join(" / ")));
          const caller=deepCaller(r);if(caller)body.append(node("p","fsr-action",caller));
          if(sheet)body.append(node("p","fsr-action","此窗阶段已对上同一开卡请求"+
            (reference?.wallMs!=null?"，该次操作观测窗 "+reference.wallMs+" ms":"")+"；上方是合并慢段，不是开卡耗时。"));
          if(r.nearbyOperation)body.append(node("p","fsr-action","仅时间相关的操作："+r.nearbyOperation+"。"));
          if(r.windowFocus)body.append(node("p","fsr-action",describeWindowFocus(r.windowFocus)+"。"));
          for(const f of (r.focusRecovery??[]).filter(f=>f.fromMs!==r.windowFocus?.pageAtMs).slice(0,2))
            body.append(node("p","fsr-action",describeEvent(f)+"。"));
          for(const a of (r.inputActions??[]).slice(-3))body.append(node("p","fsr-action",(a.kind==="right-click"?"右键":"选棋")+" · "+describeAction(a)+"。"));
        }else body.append(node("h2","fsr-empty","还没有卡顿记录"),node("p","fsr-meta",status.running?"照常游玩，卡顿后点击 FPS 查看记录。":"点击「开启监测」，再重复一次刚才的操作。"));
        if(observation.desktop.deep?.mode==="deep")body.append(node("p","fsr-note fsr-deep-state",deepStatus(observation.desktop.deep)));
        const ops=operationPanel(operations,{selected:this.operationSelected,incident:r,
          choose:id=>{this.operationSelected=id;void this.render({force:false})}});
        if(ops)body.append(ops);
        const combat=combatCommand06Panel(combatCommands);if(combat)body.append(combat);
        const shownOp=operations?.find(o=>o.id===(this.operationSelected??r?.operationRef?.id))??operations?.[0];
        this.waitingOperation=shownOp?.depthState==="pending"?shownOp.id:null;
        const work=windowWorkPanel(r?.windowWork,r);if(work)body.append(work);
        const depth=deepDetails(r?.deep);if(depth)body.append(depth);
        const additionalDepth=depth06Details(r?.deep);if(additionalDepth)body.append(additionalDepth);
        if(startup)body.append(startup06Panel(startup));
        if(worldLoad)body.append(worldLoadPanel(worldLoad));
        const graph=()=>trendPanel(observation,r,this.trendMode,k=>{
          this.trendMode=k;
          const old=body.querySelector(".fsr-trend"),next=graph();old.replaceWith(next);
          next.querySelector('[data-trend="'+k+'"]').focus({preventScroll:true});
        });
        body.append(graph());
        if(r)body.append(incidentProcesses(r,observation.desktop));
        const activeOp=operations?.find(o=>o.id===(this.operationSelected??r?.operationRef?.id));
        const diagnostics=depth06Controls(observation.desktop.deep,{running:status.running,busy:this.depthBusy,result:this.depthResult,
          incident:activeOp?.deep??r?.deep,start:(mode,location)=>this.beginDepth(mode,location)});
        if(diagnostics)body.append(diagnostics);
        const gpu=depth06GpuDetails(observation.graphicsGpu);if(gpu)body.append(gpu);
        const allocations=allocationPanel(observation,{running:status.running,busy:this.allocBusy,result:this.allocResult,start:async()=>{
          this.allocBusy=true;this.allocResult=null;void this.render({force:false});
          try{const res=await api.sampleAllocations();this.allocResult=res.state}
          finally{this.allocBusy=false;if(this.rendered)void this.render({force:false})}
        }});
        if(allocations)body.append(allocations);
        const actions=recentActions(observation);if(actions)body.append(actions);
        if(rollWindows.length){
          const w=rollWindows[0],details=node("details","fsr-detail");
          details.append(node("summary","","最近骰窗 · "+time(w.at)+" · "+w.windowClass),node("p","",w.summary));
          for(const why of w.explanation??[])details.append(node("p","",why));
          const q=x=>x?.queueMs!=null?x.queueMs+" ms":x?"未取得原生计时":"未关联";
          details.append(node("p","","按下排队 "+q(w.input.pointerdown)+"；点击排队 "+q(w.input.click)+"。"),
            node("p","",w.opening.downToButtonUpperMs!=null?"按下后最迟 "+w.opening.downToButtonUpperMs+" ms，掷骰按钮已可命中。":"未确认从按下到按钮可用的完整区间。"));
          body.append(details);
        }
        if(r){
          function row(name,value,detail){
            const el=node("div","fsr-row"),line=node("div","fsr-row-title");line.append(node("b","",name),node("span","",value));
            el.append(line,node("div","fsr-location",detail));evidence.append(el);
          }
          const evidence=node("details","fsr-detail fsr-evidence");evidence.append(node("summary","","耗时入口、发起链与完整证据"));body.append(evidence);
          for(const s of r.samples.slice(0,2))row(displayOwner(s.owner)+" · "+(s.owner.fn??"匿名函数"),"栈顶 "+s.leafHits+" / 经过 "+s.stackHits+" 次",site(s.owner));
          for(const c of r.callbacks.slice(0,4))row(displayOwner(c.owner)+" · "+(c.fn??"匿名回调"),c.inclusiveMs+" ms 同步（含子调用）",
            c.hook+" × "+c.calls+(c.source==="hook-sync"?"　注册点 ":"　计时入口 ")+site(c.owner)+(c.outsideTimedChildrenMs!=null?"　扣除已计时子调用后 "+c.outsideTimedChildrenMs+" ms":"")+
            (c.dispatch?.[0]?"；发起链入口 "+displayOwner(c.dispatch[0])+" · "+(c.dispatch[0].fn??site(c.dispatch[0])):""));
          for(const s of r.scripts.slice(0,2))row(displayOwner(s.owner)+" · "+(s.fn??"脚本入口"),s.ms+" ms 入口",site(s.owner)+(s.charIndex!=null?"　字符偏移 "+s.charIndex:"")+
            (s.overlapMs!=null?"；重叠 "+s.overlapMs+" ms":"")+"；含下游调用");
          if(r.forcedLayoutMs)row("强制样式／布局",r.forcedLayoutMs+" ms","已包含在脚本耗时内");
          if(r.missing)evidence.append(node("p","fsr-note",r.missing));
          const details=node("details","fsr-detail");details.append(node("summary","","查看时间线与完整证据"));
          details.ontoggle=()=>{if(details.open&&details.children.length===1)details.append(node("pre","",JSON.stringify(r,null,2)))};
          evidence.append(details);
        }
        const foot=node("div","fsr-foot");foot.append(node("span","",(status.storage??"本机")+" · 最近 "+incidents.length+" 条"));
        const fs=mirror.status();
        if(fs.supported){const linked=["自动写入","仅此次写入"].includes(fs.state);
          const link=node("button","",linked?"停止日志同步":(fs.state==="需重新授权"?"恢复文件授权":"自动写入本机 JSON…"));
          link.type="button";link.title=linked?"保留已写出的文件":"选择一个专用 JSON 文件；以后自动用最近的记录更新，AI 可直接读取。";
          link.onclick=async()=>{try{if(linked)await mirror.detach();else await mirror.attach();void this.render({force:false})}
            catch(e){if(e.name!=="AbortError")globalThis.ui?.notifications?.warn(e.message)}};
          foot.append(link)}
        if(incidents.length||rollWindows.length||worldLoad||startup||operations?.length||combatCommands?.length||observation.frames.length||observation.events.length){const clear=node("button","","清空本机记录");clear.type="button";clear.onclick=()=>{if(window.confirm("清空这个客户端、世界与账号的卡顿、操作、加载和走势记录？")){api.clear();this.clearDepth();this.selected=null;this.operationSelected=null;void this.render({force:false})}};foot.append(clear)}
        root.append(foot);return root;
      }
      _replaceHTML(result,content){
        const y=content.querySelector(".fsr-scroll")?.scrollTop??0;
        for(const sel of [".fsr-startup06",".fsr-world-load:not(.fsr-startup06)",".fsr-window-work",".fsr-depth06-gpu",".fsr-depth06-isolated"]){
          const previous=content.querySelector(sel),next=result.querySelector(sel);
          if(previous&&next)next.open=previous.open;
        }
        for(const next of result.querySelectorAll("[data-combat-command]")){
          const previous=[...content.querySelectorAll("[data-combat-command]")].find(x=>x.dataset.combatCommand===next.dataset.combatCommand);
          if(previous)next.open=previous.open;
        }
        const previousOp=content.querySelector(".fsr-operations"),nextOp=result.querySelector(".fsr-operations");
        if(previousOp?.dataset.operation===nextOp?.dataset.operation&&previousOp&&nextOp){
          nextOp.open=previousOp.open||nextOp.open;
          const oldStages=previousOp.querySelector(":scope > details.fsr-operation-stages"),nextStages=nextOp.querySelector(":scope > details.fsr-operation-stages");
          if(oldStages&&nextStages)nextStages.open=oldStages.open;
        }
        content.replaceChildren(result);result.querySelector(".fsr-scroll").scrollTop=y;panel=this;
      }
    };return Panel;
  }
  function open(){const C=initClass();panel??=new C();panel.selected=null;panel.operationSelected=null;void panel.render({force:true})}
  return {mount,unmount,position,frames,changed,open,initClass,fileStateChanged:()=>{if(panel?.rendered)void panel.render({force:false})}};
}
