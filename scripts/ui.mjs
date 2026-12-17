import {ID,LABELS} from "./contract.mjs";
import {displayOwner,key,label,locale,t,translationsReady} from "./i18n.mjs";
import {presentIncident,presentOperation,presentRoll,summaryText} from "./presentation.mjs";
import {desktopLabel,describeAction,describeEvent,describeWindowFocus,incidentProcesses,recentActions,trendPanel} from "./trend-ui.mjs";
import {allocationPanel,deepCaller,deepDetails,deepStatus} from "./deep-ui.mjs";
import {operationPanel,windowWorkPanel} from "./operation-ui.mjs";
import {startup06Panel} from "./startup06-ui.mjs";
import {depth06Controls,depth06Details,depth06GpuDetails,depth06Progress} from "./depth06-ui.mjs";
import {combatCommand06Panel} from "./combat-flow06-ui.mjs";
const node=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
const time=s=>new Date(s).toLocaleTimeString(locale(),{hourCycle:"h23"});
const site=s=>s?s.file+(s.line!=null?":"+s.line+(s.column!=null?":"+s.column:""):""):t("Evidence.siteUnknown");
const modeName=s=>t(s.running?"Panel.running":s.failed?"Panel.failed":"Panel.off");
const toggleName=s=>t(s.running?"Panel.stop":s.failed?"Panel.disable":"Panel.start");
const sentence=text=>t("Panel.sentence",{text});
function updateText(el,value){
  if(el&&el.textContent!==value)el.textContent=value;
}

function worldLoadPanel(load){
  const el=node("details","fsr-detail fsr-world-load");
  const time=new Date(load.navigationAtMs).toLocaleString(locale(),{hourCycle:"h23"});
  el.append(node("summary","",t("Load.heading",{time})));
  const end=load.state==="ready"?t("Load.ready",{ms:load.throughMs}):
    load.state==="interrupted"?t("Load.interrupted",{ms:load.throughMs}):t("Load.waiting");
  el.append(node("p","fsr-note",t("Load.intro",{ms:load.attachedMs,end})+(load.coverage.hiddenDuringLoad?t("Load.gap"):"")));
  const milestones=Object.entries(load.milestones);
  if(milestones.length){
    const list=milestones.map(([key,ms])=>label(LABELS[key]??key)+" "+ms+" ms").join(" · ");
    el.append(node("p","fsr-note",t("Load.milestones",{list})));
  }
  if(load.milestones.canvasReady==null)el.append(node("p","fsr-note",t("Load.canvas")));
  if(load.stages.length){
    const list=load.stages.map(s=>(s.fn??label(s.hook))+(s.owner?.kind==="module"?" ("+s.owner.packageId+")":"")+
      " "+s.syncMs+" ms").join(" · ");
    el.append(node("p","fsr-note",t("Load.stages",{list})));
  }
  for(const r of load.incidents){
    const row=node("div","fsr-row"),title=node("b","",t("Load.overlap",{ms:r.loadOverlapMs})+(r.crossesReady?t("Load.cross"):""));
    row.append(title,node("div","fsr-location",summaryText(r.summary)));el.append(row);
  }
  if(!load.incidents.length)el.append(node("p","fsr-note",t("Load.empty")));
  return el;
}

export function makeUI(api,mirror,desktopStatus){
  let hud=null,numberText=null,panel=null,Panel,corner="top-right";
  // Mirror the sidebar on this button. A body:has(...) rule also invalidates
  // unrelated board overlays when labels or windows are inserted.
  function syncSidebar(){
    hud?.toggleAttribute("data-sidebar-expanded",!!document.getElementById("sidebar-content")?.classList.contains("expanded"));
  }
  // Saved opt-in can mount the meter before Foundry loads the client's language.
  function localizeMeter(){
    if(!hud)return;
    hud.disabled=!translationsReady();
    if(hud.disabled)return;
    const source=hud.dataset.source;
    hud.title=source?t("Meter.source",{source:label(source)}):t("Meter.title");
    hud.setAttribute("aria-label",t("Meter.aria"));
  }
  function mount(){
    if(hud||!document.body)return;
    hud=node("button","fsr-meter");hud.id="fsr-meter";hud.type="button";hud.dataset.corner=corner;
    localizeMeter();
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
    if(hud&&hud.dataset.source!==source){hud.dataset.source=source;localizeMeter()}}
  function position(v){corner=v;if(hud)hud.dataset.corner=v}
  function changed(){
    if(!panel?.rendered)return;
    const state=api.status();
    updateText(panel.element.querySelector(".fsr-mode"),modeName(state));
    updateText(panel.element.querySelector("[data-monitor]"),toggleName(state));
    for(const status of panel.element.querySelectorAll(".fsr-host-state"))updateText(status,sentence(desktopLabel(desktopStatus())));
    const deep=panel.element.querySelector(".fsr-deep-state");if(deep)updateText(deep,deepStatus(desktopStatus().deep));
    const progress=panel.element.querySelector(".fsr-depth06-progress");if(progress)updateText(progress,depth06Progress(desktopStatus().deep));
    if(panel.provisional||panel.waitingOperation&&api.operationStatus(panel.waitingOperation)!=="pending"){
      panel.waitingOperation=null;void panel.render({force:false});
    }
    else {const b=panel.element.querySelector("[data-refresh]");if(b)updateText(b,t("Panel.latest"))}
  }
  function exportFile(){const report=api.report(),blob=new Blob([JSON.stringify(report,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download="fvtt-stutter-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),4000)}
  function initClass(){
    if(Panel)return Panel;
    Panel=class extends foundry.applications.api.ApplicationV2{
      static DEFAULT_OPTIONS={id:"fsr-report",classes:["fsr-report"],window:{title:key("Panel.title"),icon:"fa-solid fa-wave-square",resizable:true},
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
        const {status,incidents,rollWindows,observation,worldLoad,operations:rawOps,startup,combatCommands}=api.report();
        const r=presentIncident(incidents.find(v=>v.id===this.selected)??incidents[0]);
        const operations=rawOps?.map(presentOperation);
        if(r)this.selected=r.id;this.provisional=!!r?.provisional;
        const root=node("section","fsr-body");
        const bar=node("div","fsr-toolbar"),go=node("button","",t("Panel.refresh"));go.type="button";go.dataset.refresh="";
        go.onclick=()=>{this.selected=null;this.operationSelected=null;void this.render({force:false})};
        const save=node("button","",t("Panel.save"));save.type="button";save.onclick=exportFile;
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
          const picker=node("label","fsr-select-label",t("Panel.recent"));const select=node("select");select.setAttribute("aria-label",t("Panel.select"));
          for(const x of incidents){const opt=node("option","",time(x.at)+"　"+x.durationMs+" ms　"+label(x.operation));opt.value=x.id;select.append(opt)}
          select.value=r.id;select.onchange=()=>{this.selected=select.value;this.operationSelected=null;void this.render({force:false})};
          picker.append(select);body.append(picker);
          const heading=node("header","fsr-reading");const a=node("div");
          const sheet=r.operationRef?.kind==="sheet-open",reference=operations?.find(o=>o.id===r.operationRef?.id);
          a.append(node("span","fsr-eyebrow",r.level+(r.provisional?" · "+t("Panel.pending"):"")),node("h2","",sheet?t("Panel.matched",{action:r.operation}):r.operation));
          const big=node("strong","fsr-duration",String(r.durationMs));big.title=t("Panel.duration");
          big.append(node("small",""," ms"));heading.append(a,big);
          body.append(heading,node("p","fsr-summary",r.summary),node("p","fsr-meta",time(r.at)+" · "+r.phase+" · "+r.signals.map(s=>s.type).join(" / ")));
          const caller=deepCaller(r);if(caller)body.append(node("p","fsr-action",caller));
          if(sheet)body.append(node("p","fsr-action",t("Panel.sheet",{
            window:reference?.wallMs!=null?t("Panel.window",{ms:reference.wallMs}):""})));
          if(r.nearbyOperation)body.append(node("p","fsr-action",t("Panel.nearby",{action:r.nearbyOperation})));
          if(r.windowFocus)body.append(node("p","fsr-action",sentence(describeWindowFocus(r.windowFocus))));
          for(const f of (r.focusRecovery??[]).filter(f=>f.fromMs!==r.windowFocus?.pageAtMs).slice(0,2))
            body.append(node("p","fsr-action",sentence(describeEvent(f))));
          for(const a of (r.inputActions??[]).slice(-3))
            body.append(node("p","fsr-action",label(a.kind==="right-click"?"右键":"选棋")+" · "+sentence(describeAction(a))));
        }else body.append(node("h2","fsr-empty",t("Panel.empty")),
          node("p","fsr-meta",t(status.running?"Panel.play":status.failed?"Panel.recover":"Panel.retry")));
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
          const w=presentRoll(rollWindows[0]),details=node("details","fsr-detail");
          details.append(node("summary","",t("Roll.title",{time:time(w.at),name:w.windowClass})),node("p","",w.summary));
          for(const why of w.explanation??[])details.append(node("p","",why));
          const q=x=>x?.queueMs!=null?x.queueMs+" ms":t(x?"Roll.timing":"Roll.none");
          details.append(node("p","",t("Roll.queue",{press:q(w.input.pointerdown),click:q(w.input.click)})),
            node("p","",w.opening.downToButtonUpperMs!=null?t("Roll.hit",{ms:w.opening.downToButtonUpperMs}):t("Roll.noHit")));
          body.append(details);
        }
        if(r){
          function row(name,value,detail){
            const el=node("div","fsr-row"),line=node("div","fsr-row-title");line.append(node("b","",name),node("span","",value));
            el.append(line,node("div","fsr-location",detail));evidence.append(el);
          }
          const evidence=node("details","fsr-detail fsr-evidence");evidence.append(node("summary","",t("Evidence.heading")));body.append(evidence);
          for(const s of r.samples.slice(0,2))row(displayOwner(s.owner)+" · "+(s.owner.fn??t("Evidence.anon")),
            t("Evidence.hits",{leaf:s.leafHits,stack:s.stackHits}),site(s.owner));
          for(const c of r.callbacks.slice(0,4))row(displayOwner(c.owner)+" · "+(c.fn??t("Evidence.callback")),t("Evidence.sync",{ms:c.inclusiveMs}),
            c.hook+" × "+c.calls+t(c.source==="hook-sync"?"Evidence.registered":"Evidence.timed")+site(c.owner)+
            (c.outsideTimedChildrenMs!=null?t("Evidence.children",{ms:c.outsideTimedChildrenMs}):"")+
            (c.dispatch?.[0]?t("Evidence.dispatch")+displayOwner(c.dispatch[0])+" · "+(c.dispatch[0].fn??site(c.dispatch[0])):""));
          for(const s of r.scripts.slice(0,2))row(displayOwner(s.owner)+" · "+(s.fn??t("Evidence.entry")),t("Evidence.entryMs",{ms:s.ms}),
            site(s.owner)+(s.charIndex!=null?t("Evidence.offset",{offset:s.charIndex}):"")+
            (s.overlapMs!=null?t("Evidence.overlap",{ms:s.overlapMs}):"")+t("Evidence.includes"));
          if(r.forcedLayoutMs)row(t("Evidence.layout"),r.forcedLayoutMs+" ms",t("Evidence.included"));
          if(r.missing)evidence.append(node("p","fsr-note",r.missing));
          const details=node("details","fsr-detail");details.append(node("summary","",t("Evidence.timeline")));
          details.ontoggle=()=>{if(details.open&&details.children.length===1)details.append(node("pre","",JSON.stringify(r,null,2)))};
          evidence.append(details);
        }
        const foot=node("div","fsr-foot");foot.append(node("span","",t("Panel.storage",{place:label(status.storage??"本机"),count:incidents.length})));
        const fs=mirror.status();
        if(fs.supported){const linked=["自动写入","仅此次写入"].includes(fs.state);
          const link=node("button","",t(linked?"File.stop":fs.state==="需重新授权"?"File.reconnect":"File.link"));
          link.type="button";link.title=t(linked?"File.keep":"File.choose");
          link.onclick=async()=>{try{if(linked)await mirror.detach();else await mirror.attach();void this.render({force:false})}
            catch(e){if(e.name!=="AbortError")globalThis.ui?.notifications?.warn(e.message)}};
          foot.append(link)}
        if(incidents.length||rollWindows.length||worldLoad||startup||operations?.length||combatCommands?.length||observation.frames.length||observation.events.length){const clear=node("button","",t("Panel.clear"));clear.type="button";clear.onclick=()=>{if(window.confirm(t("Panel.confirm"))){api.clear();this.clearDepth();this.selected=null;this.operationSelected=null;void this.render({force:false})}};foot.append(clear)}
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
  function open(){
    if(!translationsReady())return;
    const C=initClass();panel??=new C();panel.selected=null;panel.operationSelected=null;void panel.render({force:true});
  }
  return {mount,unmount,position,localizeMeter,frames,changed,open,initClass,fileStateChanged:()=>{if(panel?.rendered)void panel.render({force:false})}};
}
