const el=(tag,cls,text)=>{
  const n=document.createElement(tag);
  if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
};
const svg=(tag,attrs={})=>{
  const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
  return n;
};
const names={main:"主进程",board:"棋盘渲染",gpu:"GPU 进程",reader:"独立阅读窗"};
const units={fps:"FPS",cpu:"%",memory:"MiB"};
const when=t=>new Date(t).toLocaleTimeString("zh-CN",{hour12:false});
const heapMiB=n=>(n/1048576).toFixed(1)+" MiB";
const mib=n=>n==null?"—":(n/1024).toFixed(1)+" MiB";
const cpuPct=n=>n==null?"—":n.toFixed(1)+"%";
export const desktopLabel=d=>{
  if(d.state==="sampling")return d.sampleStale?"桌面传回的采样有间断":"桌面进程采样中";
  return ({
    unavailable:"未接入本机桌面宿主",waiting:"等待世界就绪",connecting:"正在连接桌面宿主",
    "gm-only":"桌面采样仅限本机 GM","interrupted":"桌面采样中断","stopping":"正在停止桌面采样",
    "stop-unconfirmed":"尚未收到桌面停采确认",stopped:"桌面采样已停止"
  })[d.state]??"桌面未采样";
};
export function describeAction(r){
  const interval=r.input?.queueMs!=null?"输入排队 "+r.input.queueMs+" ms":
    r.input?"按下到监听器 ≤"+r.input.captureUpperMs+" ms（无原生排队值）":"";
  const actions=(r.boundaries??[]).map(s=>{
    const outcome=s.result==="threw"?"抛出异常":s.result==="refused"?"返回拒绝":"同步返回";
    return (s.target==="token"?"棋子":"棋盘")+(s.action==="clickRight2"?"双右键":"")+"回调 "+s.syncMs+" ms · "+outcome+
      (s.control===true?" · 同次确认选中":"");
  });
  return [interval,actions.length?"同一真实事件："+actions.join("；"):"只确认按下，未确认棋盘回调或结果"].filter(Boolean).join("；");
}
function eventName(e){
  return ({"hidden-gap":"后台空档",blur:"离开焦点","focus-return":"恢复首帧","right-click":"右键","selection":"选棋",
    "monitor-on":"开启监测","monitor-off":"关闭监测","host-window-focus":"桌面聚焦","host-window-blur":"桌面失焦",
    "page-window-focus":"页面聚焦","page-window-blur":"页面失焦"})[e.kind]??e.kind;
}
export function describeWindowFocus(x){
  return "桌面通知 → 页面通知 "+x.hostToPageMs+" ms"+
    (x.pageToFirstFrameMs==null?"；未取得页面通知后的首帧":" → "+x.source+"首帧 "+x.pageToFirstFrameMs+" ms")+"（仅时间对照）";
}
export function describeEvent(e){
  if(e.kind==="host-window-focus"||e.kind==="host-window-blur")return "Electron 主进程收到主窗口通知";
  if(e.kind==="page-window-blur")return "页面收到窗口失焦通知";
  if(e.kind==="page-window-focus"){
    if(e.alignment)return describeWindowFocus(e.alignment);
    if(!e.visibleAtNotification)return "收到窗口通知时页面仍隐藏；未配对";
    return "页面通知未与桌面配对；"+(e.firstFrameAtMs==null?"未取得首帧":(e.firstFrameAtMs-e.fromMs)+" ms 后收到"+e.source+"首帧回调");
  }
  if(e.kind==="focus-return"){
    const trigger=e.via?.includes("visibility")?"页面恢复可见":"窗口重新聚焦";
    return trigger+"；"+(e.firstFrameMs==null?"未取得恢复后首帧":e.firstFrameMs+" ms 后收到"+e.source+"首帧回调");
  }
  if(e.kind==="hidden-gap")return ((e.toMs-e.fromMs)/1000).toFixed(1)+" 秒未计帧"+(e.ongoing?"（仍在后台）":"");
  if(e.kind==="right-click"||e.kind==="selection")return describeAction(e);
  if(e.kind==="blur")return "若仍可见，帧率继续记录";
  return e.kind==="monitor-off"?"监测空档不补记":"开始记录此客户端";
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
  const chart=svg("svg",{viewBox:"0 0 640 92",role:"img","aria-label":mode==="fps"?"帧率时间趋势，线条中断代表没有连续样本":mode==="cpu"?"进程 CPU 趋势":"进程驻留内存趋势",preserveAspectRatio:"none"});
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
  const title=el("h3","","近期走势"),choices=el("div","fsr-trend-tabs");
  const hostData=obs.desktop.state!=="unavailable"||obs.desktop.samples.length>0;
  if(!hostData)mode="fps";
  for(const [k,label] of [["fps","帧率"],["cpu","进程 CPU"],["memory","驻留内存"]]){
    const b=el("button","",label);b.type="button";b.dataset.trend=k;b.setAttribute("aria-pressed",String(mode===k));b.onclick=()=>selectMode(k);choices.append(b);
  }
  header.append(title);if(hostData)header.append(choices);root.append(header);
  const frames=obs.frames, d=obs.desktop, marker=incident&&Date.parse(incident.at);
  const times=[...frames.map(f=>f.fromMs),...obs.events.map(e=>e.fromMs),...d.samples.map(s=>s.sampledAtMs)], first=Math.min(...times);
  const end=Math.max(frames.at(-1)?.toMs??0,...obs.events.map(e=>e.toMs),d.samples.at(-1)?.sampledAtMs??0);
  const start=Math.max(end-obs.windowSeconds*1000,Math.min(first,end-2000));
  if(end>0){
    const {chart,ceil,shown,roles}=draw(obs,mode,{start,end},marker);
    const story=el("div","fsr-graph");story.append(el("span","fsr-axis-hi",ceil+" "+units[mode]),el("span","fsr-axis-lo","0"),chart);
    if(!shown)story.append(el("span","fsr-graph-empty",mode==="fps"?"等一小段可见画面":"这段时间没有相应的桌面样本"));
    const caption=el("div","fsr-graph-times");caption.append(el("span","",when(start)),el("span","",when(end)));
    root.append(story,caption);
    const legend=el("div","fsr-legend");
    const tag=(name,key)=>{const a=el("span","fsr-legend-item");a.append(el("i","fsr-"+key),el("span","",name));legend.append(a)};
    if(mode==="fps"){tag("帧率","fps");tag("慢帧桶","slow");tag("页面隐藏","away")}
    else for(const role of roles)tag(names[role],role);
    if(marker>=start&&marker<=end)tag("所选卡顿","anchor");
    if(legend.childElementCount)root.append(legend);
  }else root.append(el("p","fsr-note","还没有走势。开启监测后照常游玩即可。"));
  const caption=mode==="fps"?"断开处无连续帧样本；隐藏区间不计 FPS。":
    mode==="cpu"?"100% = 一个逻辑核心。GPU 行是该进程的 CPU，不是显卡利用率。":"显示驻留工作集，不是 JS 堆或显存。";
  const note=el("p","fsr-note fsr-graph-note",caption+" ");
  if(hostData)note.append(el("span","fsr-host-state",desktopLabel(d)+"。"));
  root.append(note);
  return root;
}
export function recentActions(obs){
  if(!obs.events.length)return null;
  const details=el("details","fsr-detail fsr-recent-actions");details.append(el("summary","","近期操作与间断"));
  const list=el("ul","fsr-event-list");
  for(const e of obs.events.slice(-12).reverse()){
    const row=el("li","");row.append(el("b","",when(e.fromMs)+" · "+eventName(e)),el("span","",describeEvent(e)));list.append(row);
  }
  if(obs.eventsDropped)details.append(el("p","fsr-note","较早的操作已滚动淘汰。"));
  if(obs.desktop.hostFocusMissed)details.append(el("p","fsr-note","桌面窗口通知有缓冲缺失；无法关联的时刻各自显示。"));
  details.append(list);return details;
}

export function incidentProcesses(r,d){
  if(!r.desktop?.sample&&d.state==="unavailable"){
    return r.pageHeap?el("p","fsr-note","页面 JS 堆粗估 "+heapMiB(r.pageHeap.usedBytes)+" · "+when(r.pageHeap.sampledAtMs)):document.createDocumentFragment();
  }
  const root=el("section","fsr-process");
  root.append(el("h3","","当时的本机进程"));
  const exact=r.desktop,s=exact?.sample;
  if(s){
    const relation=exact.relation==="overlap"?"CPU 采样区间与停顿相交 "+exact.cpuOverlapMs+" ms":"进程快照仅在时间上接近";
    const interval=s.cpuFromMs==null?"该点没有前一 CPU 样本":"CPU "+when(s.cpuFromMs)+" 至 "+when(s.sampledAtMs);
    root.append(el("p","fsr-note",relation+" · "+interval+" · 内存 "+when(s.sampledAtMs)));
    const table=el("table","fsr-process-table"),head=el("thead"),line=el("tr");
    for(const name of ["进程","CPU","工作集","私有提交"])line.append(el("th","",name));head.append(line);
    const body=el("tbody");
    for(const role of (s.processes.some(p=>p.role==="reader")?["main","board","gpu","reader"]:["main","board","gpu"])){
      const p=s.processes.find(q=>q.role===role), row=el("tr");
      const name=el("th","",names[role]);name.scope="row";
      if(p)name.append(el("small",""," PID "+p.pid));
      row.append(name,el("td","",cpuPct(p?.cpuCorePct)),el("td","",mib(p?.workingSetKiB)),el("td","",mib(p?.privateKiB)));body.append(row);
    }
    table.append(head,body);root.append(table);
    root.append(el("p","fsr-note","— 为未取得值。进程用量仅供时间对照。"));
  }else{
    const note=el("p","fsr-note",(r.observationRun?"这一段未取得可对齐的进程样本。":"这是一条旧版记录。")+" ");
    note.append(el("span","fsr-host-state",desktopLabel(d)+"。"));root.append(note);
  }
  root.append(el("p","fsr-note",r.pageHeap?"页面 JS 堆粗估 "+heapMiB(r.pageHeap.usedBytes)+" · "+when(r.pageHeap.sampledAtMs)+"（与进程内存分开）":"这一段未取得页面 JS 堆值。"));
  return root;
}
