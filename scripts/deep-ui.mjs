import {displayOwner} from "./contract.mjs";
import {dominantExecution,dominantTimer,PHASE_NAMES} from "./deep-report.mjs";
const n=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const name=s=>displayOwner(s)+(s?.fn?" · "+s.fn:"");
const place=s=>s.file+(s.line==null?"":":"+s.line+(s.column==null?"":":"+s.column));
const time=t=>new Date(t).toLocaleTimeString("zh-CN",{hour12:false});
const codes={starting:"正在接入棋盘渲染线程",sampling:"持续预采样中",waiting:"等待世界就绪",stopped:"深度采样已停止",
  conflict:"已有调试或跟踪会话，未接管",interrupted:"深度采样中断",unmapped:"采样段未能对准棋盘时钟",
  "outside-window":"这段已超出留样窗口","not-flushed":"这段未及时取得引擎数据",unavailable:"深度采样不可用"};
export function deepStatus(d){
  if(d?.mode!=="deep")return "";
  return (codes[d.state]??"深度采样未接入")+(d.overflowWindows?" · "+d.overflowWindows+" 段有缓冲损失":"")+
    (d.nearFullWindows?" · "+d.nearFullWindows+" 段缓冲近满，覆盖可能缺失":"")+
    (d.unmappedWindows?" · "+d.unmappedWindows+" 段无时钟对齐":"");
}
export function deepCaller(r){
  if(r.deepConclusion!=="sampled-execution")return null;
  const d=r.deep,execution=dominantExecution(d);
  const pair=dominantTimer(d,execution?.source,r.durationMs);
  if(pair)return "原生单次定时器 #"+pair.timerId+" · 安排："+(pair.scheduledBy?name(pair.scheduledBy):"未定位")+
    "；执行："+name(pair.executedAt.site)+"（"+pair.executedAt.leafSamples+" 个栈顶样本）。";
  const leaf=execution?.leaf;
  if(!leaf)return null;
  const caller=leaf.callers?.find(c=>(c.kind==="module"||c.kind==="system")&&c.packageId!==leaf.site.packageId);
  return caller?"同一同步采样栈上的调用方："+name(caller)+"。":"未取得跨任务的发起配对；栈顶样本只说明执行位置。";
}
export function deepDetails(d){
  if(!d)return null;
  const root=n("details",null,"fsr-detail fsr-deep-detail");
  root.append(n("summary","深度证据 · V8 栈与引擎阶段"));
  if(!d.coverage){
    root.append(n("p",d.pending?"采样段尚未刷出，先显示页面已有证据。":codes[d.state]??"没有这段的深度样本。","fsr-note"));
    return root;
  }
  const c=d.coverage;
  root.append(n("p","确认栈覆盖 "+c.cpuCoveredMs+" ms；阶段覆盖 "+c.phaseCoveredMs+" ms（未确认覆盖 "+c.uncoveredMs+
    " ms）。"+(c.nearFullWindows?"缓冲近满，涉及 "+c.possibleBufferLossMs+" ms 覆盖可能缺失；仅保留已取得的证据。":"")+
    (c.overflow?"本段有数据截断。":"")+(c.cpuHasAmbiguity?"多个栈源不能唯一确定。":""),"fsr-note"));
  if(d.threads?.length)root.append(n("p","棋盘主线程："+d.threads.map(t=>"PID "+t.pid+" · TID "+t.tid).join(" / "),"fsr-note"));
  root.append(n("p",d.sampleCount+" 个栈样本，"+d.unknownLeafCount+" 个栈顶不在可定位代码内。同栈出现不等于执行者。"+
    (d.leafSources?.length&&!dominantExecution(d)?"这些栈样本不足以确定主要执行来源。":"")+
    (d.asyncEdges?.length?"只配对同帧、同段、同标识的单次定时器。":"这一段没有已配对的异步发起。"),"fsr-note"));
  if(d.leafSources?.length)root.append(n("p","按执行来源计栈顶："+d.leafSources.map(s=>displayOwner(s)+" "+s.leafSamples).join("；")+
    (c.leafSourceOmissions?"；另有 "+c.leafSourceOmissions+" 个来源":"")+"。","fsr-note"));
  for(const e of d.asyncEdges??[]){
    const row=n("div",null,"fsr-row");
    row.append(n("b","安排 → 执行 · 单次定时器 #"+e.timerId),
      n("div","安排 "+(e.scheduledBy?name(e.scheduledBy)+" · "+place(e.scheduledBy):"未取到静态安排栈顶"),"fsr-location"),
      n("div","执行 "+(e.executedAt?name(e.executedAt.site)+" · "+place(e.executedAt.site):"未取到足够的执行样本"),"fsr-location"),
      n("div","安排到触发 "+(e.fireFromMs-e.installAtMs).toFixed(1)+" ms（墙钟）；执行采样限于原生回调区间。","fsr-location"));
    root.append(row);
  }
  for(const s of d.sites??[]){
    const row=n("div",null,"fsr-row");
    row.append(n("b",name(s.site)),n("div","栈顶 "+s.leafSamples+" / 同栈 "+s.onStackSamples+" · "+place(s.site),"fsr-location"));
    if(s.callers?.length)row.append(n("div","同步调用链："+s.callers.map(name).join(" ← "),"fsr-location"));
    root.append(row);
  }
  for(const p of d.phases??[]){
    const row=n("div",null,"fsr-row");
    row.append(n("b",PHASE_NAMES[p.phase]??p.phase),n("div","覆盖停顿 "+p.overlapUnionMs+" ms · "+p.events+
      " 次 · 最长相交 "+p.peakMs+" ms","fsr-location"));root.append(row);
  }
  root.append(n("p","同类阶段先合并时间区间；不同阶段、JS 样本和回调可能重叠，不能相加。","fsr-note"));
  return root;
}
export function allocationPanel(obs,{running,busy,result,start}){
  const d=obs.desktop.deep,history=obs.allocation;
  if(d?.mode!=="deep"&&!history)return null;
  const root=n("section",null,"fsr-process fsr-allocation"),header=n("div",null,"fsr-trend-header"),b=n("button",busy?"正在采样…":"采 5 秒分配样本");
  b.type="button";b.disabled=busy||!running||d?.state!=="sampling";b.dataset.allocation="";
  b.onclick=start;header.append(n("h3","JS 分配来源"),b);root.append(header);
  root.append(n("p","短窗口只报告 V8 返回的分配样本，不表示当前持有者、泄漏或显存。","fsr-note"));
  if(result&&result!=="recorded")root.append(n("p",({busy:"已有取样正在运行。",cancelled:"取样已取消。",
    unavailable:"未取得这次分配样本。"})[result]??"未取得这次分配样本。","fsr-note"));
  if(!history)return root;
  root.append(n("p",time(history.fromMs)+" 至 "+time(history.toMs)+" · "+history.sampleCount+" 个样本 · "+history.unknownSourceCount+
    " 个无可定位分配点"+(history.coverage.clipped?" · 已截断":""),"fsr-note"));
  for(const s of history.sites.slice(0,4)){
    const row=n("div",null,"fsr-row");
    row.append(n("b",name(s.site)),n("div",s.sampleCount+" 个分配样本 · "+(s.sampledSizesSumBytes/1048576).toFixed(2)+
      " MiB（样本字段合计） · "+place(s.site),"fsr-location"));root.append(row);
  }
  return root;
}
