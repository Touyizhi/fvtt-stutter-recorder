import {t,locale,label} from "./i18n.mjs";

const el=(tag,cls,text)=>{
  const n=document.createElement(tag);
  if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
};
const svg=(tag,attrs={})=>{
  const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
  return n;
};
const roles=["main","board","gpu","reader"];
const roleName=role=>roles.includes(role)?t("Trend.role."+role):role;
const units={fps:"FPS",cpu:"%",memory:"MiB"};
const when=stamp=>new Date(stamp).toLocaleTimeString(locale(),{hour12:false});
const heapMiB=n=>(n/1048576).toFixed(1)+" MiB";
const mib=n=>n==null?"—":(n/1024).toFixed(1)+" MiB";
const cpuPct=n=>n==null?"—":n.toFixed(1)+"%";
const desktopStates=["sampling","unavailable","waiting","connecting","gm-only","interrupted","stopping","stop-unconfirmed","stopped"];
export const desktopLabel=d=>{
  if(d.state==="sampling"&&d.sampleStale)return t("Trend.desktop.stale");
  return t("Trend.desktop."+(desktopStates.includes(d.state)?d.state:"inactive"));
};
const hostState=d=>el("span","fsr-host-state",t("Panel.sentence",{text:desktopLabel(d)}));
export function describeAction(r){
  const interval=r.input?.queueMs!=null?t("Trend.queue",{ms:r.input.queueMs}):
    r.input?t("Trend.capture",{ms:r.input.captureUpperMs}):"";
  const actions=(r.boundaries??[]).map(s=>{
    const outcome=s.result==="threw"?t("Trend.threw"):s.result==="refused"?t("Trend.refused"):t("Trend.returned");
    const target=s.target==="token"?t("Trend.token"):t("Label.canvas");
    const call=t(s.action==="clickRight2"?"Trend.doubleRight":"Trend.callback",{target,ms:s.syncMs});
    return call+" · "+outcome+(s.control===true?" · "+t("Trend.selected"):"");
  });
  const separator=t("Trend.separator");
  return [interval,actions.length?t("Trend.sameEvent",{actions:actions.join(separator)}):t("Trend.pressOnly")].filter(Boolean).join(separator);
}
const eventKinds=["hidden-gap","blur","focus-return","monitor-on","monitor-off","host-window-focus","host-window-blur",
  "page-window-focus","page-window-blur"];
function eventName(e){
  if(e.kind==="right-click")return t("Label.rightClick");
  if(e.kind==="selection")return t("Label.select");
  return eventKinds.includes(e.kind)?t("Trend.event."+e.kind):e.kind;
}
const firstFrame=(source,ms)=>t("Trend.firstFrame",{source:label(source)?.toLowerCase(),ms});
export function describeWindowFocus(x){
  const frame=x.pageToFirstFrameMs==null?t("Trend.focusMissing"):
    t("Trend.focusFrame",{source:label(x.source)?.toLowerCase(),ms:x.pageToFirstFrameMs});
  return t("Trend.focus",{ms:x.hostToPageMs,frame});
}
export function describeEvent(e){
  if(e.kind==="host-window-focus"||e.kind==="host-window-blur")return t("Trend.hostNotice");
  if(e.kind==="page-window-blur")return t("Trend.blurNotice");
  if(e.kind==="page-window-focus"){
    if(e.alignment)return describeWindowFocus(e.alignment);
    if(!e.visibleAtNotification)return t("Trend.hiddenNotice");
    return t("Trend.unpaired")+t("Trend.separator")+
      (e.firstFrameAtMs==null?t("Trend.noFrame"):firstFrame(e.source,e.firstFrameAtMs-e.fromMs));
  }
  if(e.kind==="focus-return"){
    const trigger=e.via?.includes("visibility")?t("Trend.visible"):t("Trend.refocused");
    return trigger+t("Trend.separator")+(e.firstFrameMs==null?t("Trend.noReturnFrame"):firstFrame(e.source,e.firstFrameMs));
  }
  if(e.kind==="hidden-gap")return t("Trend.gap",{seconds:((e.toMs-e.fromMs)/1000).toFixed(1)})+(e.ongoing?t("Trend.ongoing"):"");
  if(e.kind==="right-click"||e.kind==="selection")return describeAction(e);
  if(e.kind==="blur")return t("Trend.blurVisible");
  return e.kind==="monitor-off"?t("Trend.off"):t("Trend.on");
}

function draw(obs,mode,range,anchor){
  const {start,end}=range, x=t=>640*(t-start)/(end-start), mid=(a,b)=>(a+b)/2;
  const frames=obs.frames.filter(r=>r.toMs>=start&&r.fromMs<=end);
  const rows=obs.desktop.samples.filter(r=>r.sampledAtMs>=start&&r.sampledAtMs<=end);
  const items=new Map();
  function add(role,value,at,connect,slow){
    if(!Number.isFinite(value)||at<start||at>end)return;
    if(!items.has(role))items.set(role,[]);
    items.get(role).push({at,value,connect,slow});
  }
  if(mode==="fps"){
    for(let i=0;i<frames.length;i++){
      const r=frames[i],prev=frames[i-1], same=prev&&prev.run===r.run&&prev.source===r.source&&prev.focused===r.focused&&
        Math.abs(r.fromMs-prev.toMs)<2;
      add("fps",r.fps,Math.max(start,mid(r.fromMs,r.toMs)),same,r.slowFrames!==0);
    }
  }else{
    for(let i=0;i<rows.length;i++)for(const p of rows[i].processes){
      const r=rows[i],prev=rows[i-1],last=prev?.processes.find(a=>p.role===a.role&&p.pid===a.pid&&p.createdAtMs!=null&&p.createdAtMs===a.createdAtMs);
      const value=mode==="cpu"?p.cpuCorePct:p.workingSetKiB==null?null:p.workingSetKiB/1024;
      const same=last&&prev.run===r.run&&r.seq===prev.seq+1&&r.sampledAtMs-prev.sampledAtMs<=1800&&
        (mode==="cpu"?last.cpuCorePct!=null&&r.cpuFromMs!=null:last.workingSetKiB!=null);
      add(p.role,value,r.sampledAtMs,same,false);
    }
  }
  let peak=mode==="fps"?60:mode==="cpu"?100:128;
  for(const points of items.values())for(const p of points)peak=Math.max(peak,p.value);
  const step=mode==="fps"?30:mode==="cpu"?25:128,ceil=Math.ceil(peak/step)*step,y=v=>84-76*v/ceil;
  const chart=svg("svg",{viewBox:"0 0 640 92",role:"img","aria-label":t("Trend.chart."+mode),preserveAspectRatio:"none"});
  chart.append(svg("path",{class:"fsr-grid",d:"M0 8H640 M0 46H640 M0 84H640"}));
  for(const ev of obs.events){
    if(ev.kind==="hidden-gap"&&ev.toMs>=start&&ev.fromMs<=end){
      chart.append(svg("rect",{class:"fsr-away",x:x(Math.max(start,ev.fromMs)),y:0,
        width:x(Math.min(end,ev.toMs))-x(Math.max(start,ev.fromMs)),height:92}));
    }
    if(["right-click","selection","focus-return","monitor-off","host-window-focus","page-window-focus"].includes(ev.kind)&&ev.fromMs>=start&&ev.fromMs<=end){
      const xx=x(ev.fromMs), line=svg("path",{class:"fsr-event-mark",d:"M"+xx+" 85v7"});
      const title=svg("title");title.textContent=when(ev.fromMs)+" · "+eventName(ev);line.append(title);chart.append(line);
    }
  }
  for(const [role,points] of items){
    let path="",dots="";
    points.forEach((p,i)=>{
      const px=x(p.at).toFixed(2),py=y(p.value).toFixed(2);
      path+=(p.connect?"L":"M")+px+" "+py+" ";
      if(!p.connect||i===points.length-1||p.slow)dots+="M"+px+" "+py+"l0.04 0 ";
    });
    chart.append(svg("path",{class:"fsr-series fsr-"+role,d:path}),svg("path",{class:"fsr-points fsr-"+role,d:dots}));
    if(role==="fps"){
      let slow="";
      for(const p of points.filter(a=>a.slow))slow+="M"+x(p.at).toFixed(2)+" "+y(p.value).toFixed(2)+"l0.04 0 ";
      chart.append(svg("path",{class:"fsr-points fsr-slow",d:slow}));
    }
  }
  if(anchor!=null&&anchor>=start&&anchor<=end){
    const xx=x(anchor);chart.append(svg("path",{class:"fsr-anchor",d:"M"+xx+" 0V92"}));
  }
  return {chart,ceil,shown:items.size>0,roles:[...items.keys()]};
}

export function trendPanel(obs,incident,mode,selectMode){
  const root=el("section","fsr-trend"), header=el("div","fsr-trend-header");
  const title=el("h3","",t("Trend.title")),choices=el("div","fsr-trend-tabs");
  const hostData=obs.desktop.state!=="unavailable"||obs.desktop.samples.length>0;
  if(!hostData)mode="fps";
  for(const k of ["fps","cpu","memory"]){
    const b=el("button","",t("Trend.tab."+k));b.type="button";b.dataset.trend=k;b.setAttribute("aria-pressed",String(mode===k));b.onclick=()=>selectMode(k);choices.append(b);
  }
  header.append(title);if(hostData)header.append(choices);root.append(header);
  const frames=obs.frames, d=obs.desktop, marker=incident&&Date.parse(incident.at);
  const times=[...frames.map(f=>f.fromMs),...obs.events.map(e=>e.fromMs),...d.samples.map(s=>s.sampledAtMs)], first=Math.min(...times);
  const end=Math.max(frames.at(-1)?.toMs??0,...obs.events.map(e=>e.toMs),d.samples.at(-1)?.sampledAtMs??0);
  const start=Math.max(end-obs.windowSeconds*1000,Math.min(first,end-2000));
  if(end>0){
    const {chart,ceil,shown,roles}=draw(obs,mode,{start,end},marker);
    const story=el("div","fsr-graph");story.append(el("span","fsr-axis-hi",ceil+" "+units[mode]),el("span","fsr-axis-lo","0"),chart);
    if(!shown)story.append(el("span","fsr-graph-empty",mode==="fps"?t("Trend.waiting"):t("Trend.noSamples")));
    const caption=el("div","fsr-graph-times");caption.append(el("span","",when(start)),el("span","",when(end)));
    root.append(story,caption);
    const legend=el("div","fsr-legend");
    const tag=(name,key)=>{const a=el("span","fsr-legend-item");a.append(el("i","fsr-"+key),el("span","",name));legend.append(a)};
    if(mode==="fps"){tag(t("Trend.tab.fps"),"fps");tag(t("Trend.slow"),"slow");tag(t("Trend.hidden"),"away")}
    else for(const role of roles)tag(roleName(role),role);
    if(marker>=start&&marker<=end)tag(t("Trend.marker"),"anchor");
    if(legend.childElementCount)root.append(legend);
  }else root.append(el("p","fsr-note",t("Trend.empty")));
  const note=el("p","fsr-note fsr-graph-note",t("Trend.caption."+mode)+" ");
  if(hostData)note.append(hostState(d));
  root.append(note);
  return root;
}
export function recentActions(obs){
  if(!obs.events.length)return null;
  const details=el("details","fsr-detail fsr-recent-actions");details.append(el("summary","",t("Trend.history")));
  const list=el("ul","fsr-event-list");
  for(const e of obs.events.slice(-12).reverse()){
    const row=el("li","");row.append(el("b","",when(e.fromMs)+" · "+eventName(e)),el("span","",describeEvent(e)));list.append(row);
  }
  if(obs.eventsDropped)details.append(el("p","fsr-note",t("Trend.dropped")));
  if(obs.desktop.hostFocusMissed)details.append(el("p","fsr-note",t("Trend.missedFocus")));
  details.append(list);return details;
}

export function incidentProcesses(r,d){
  const heap=r.pageHeap?t("Trend.heap",{size:heapMiB(r.pageHeap.usedBytes),time:when(r.pageHeap.sampledAtMs)}):null;
  if(!r.desktop?.sample&&d.state==="unavailable"){
    return heap?el("p","fsr-note",heap):document.createDocumentFragment();
  }
  const root=el("section","fsr-process");
  root.append(el("h3","",t("Trend.processes")));
  const exact=r.desktop,s=exact?.sample;
  if(s){
    const relation=exact.relation==="overlap"?t("Trend.overlap",{ms:exact.cpuOverlapMs}):t("Trend.nearby");
    const sampled=when(s.sampledAtMs);
    const interval=s.cpuFromMs==null?t("Trend.firstSample"):t("Trend.interval",{from:when(s.cpuFromMs),to:sampled});
    root.append(el("p","fsr-note",relation+" · "+interval+" · "+t("Trend.memoryTime",{time:sampled})));
    const table=el("table","fsr-process-table"),head=el("thead"),line=el("tr");
    for(const name of [t("Trend.process"),"CPU",t("Trend.workingSet"),t("Trend.private")])line.append(el("th","",name));head.append(line);
    const body=el("tbody");
    for(const role of roles){
      const p=s.processes.find(q=>q.role===role), row=el("tr");
      if(role==="reader"&&!p)continue;
      const name=el("th","",roleName(role));name.scope="row";
      if(p)name.append(el("small",""," PID "+p.pid));
      row.append(name,el("td","",cpuPct(p?.cpuCorePct)),el("td","",mib(p?.workingSetKiB)),el("td","",mib(p?.privateKiB)));body.append(row);
    }
    table.append(head,body);root.append(table);
    root.append(el("p","fsr-note",t("Trend.processNote")));
  }else{
    const note=el("p","fsr-note",(r.observationRun?t("Trend.noMatch"):t("Trend.legacy"))+" ");
    note.append(hostState(d));root.append(note);
  }
  root.append(el("p","fsr-note",heap?heap+t("Trend.separate"):t("Trend.noHeap")));
  return root;
}
