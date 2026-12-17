import {displayOwner,label,locale,t} from "./i18n.mjs";
import {dominantExecution,dominantTimer,PHASE_NAMES} from "./deep-report.mjs";
const n=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const name=s=>displayOwner(s)+(s?.fn?" · "+s.fn:"");
const place=s=>s.file+(s.line==null?"":":"+s.line+(s.column==null?"":":"+s.column));
const time=ms=>new Date(ms).toLocaleTimeString(locale(),{hour12:false});
const sentences=(...parts)=>parts.filter(Boolean).join(locale()==="zh-CN"?"":" ");
const codes={starting:"Deep.starting",sampling:"Deep.sampling",waiting:"Deep.waiting",stopped:"Deep.stopped",
  conflict:"Deep.conflict",interrupted:"Deep.interrupted",unmapped:"Deep.unmapped",
  "outside-window":"Deep.outsideWindow","not-flushed":"Deep.notFlushed",unavailable:"Deep.unavailable"};
const stateText=(state,fallback)=>t(Object.hasOwn(codes,state)?codes[state]:fallback);
export function deepStatus(d){
  if(d?.mode!=="deep")return "";
  return [stateText(d.state,"Deep.disconnected"),
    d.overflowWindows&&t("Deep.overflowWindows",{count:d.overflowWindows}),
    d.nearFullWindows&&t("Deep.nearFullWindows",{count:d.nearFullWindows}),
    d.unmappedWindows&&t("Deep.unmappedWindows",{count:d.unmappedWindows})].filter(Boolean).join(" · ");
}
export function deepCaller(r){
  if(r.deepConclusion!=="sampled-execution")return null;
  const d=r.deep,execution=dominantExecution(d);
  const pair=dominantTimer(d,execution?.source,r.durationMs);
  if(pair)return t("Deep.timerCaller",{timer:pair.timerId,scheduled:pair.scheduledBy?name(pair.scheduledBy):t("Deep.unknownLocation"),
    executed:name(pair.executedAt.site),count:pair.executedAt.leafSamples});
  const leaf=execution?.leaf;
  if(!leaf)return null;
  const caller=leaf.callers?.find(c=>(c.kind==="module"||c.kind==="system")&&c.packageId!==leaf.site.packageId);
  return caller?t("Deep.syncCaller",{caller:name(caller)}):t("Deep.unknownCaller");
}
export function deepDetails(d){
  if(!d)return null;
  const root=n("details",null,"fsr-detail fsr-deep-detail");
  root.append(n("summary",t("Deep.detailTitle")));
  if(!d.coverage){
    root.append(n("p",d.pending?t("Deep.pending"):stateText(d.state,"Deep.noSamples"),"fsr-note"));
    return root;
  }
  const c=d.coverage;
  root.append(n("p",sentences(t("Deep.coverage",{cpu:c.cpuCoveredMs,phase:c.phaseCoveredMs,gap:c.uncoveredMs}),
    c.nearFullWindows&&t("Deep.possibleLoss",{duration:c.possibleBufferLossMs}),
    c.overflow&&t("Deep.truncated"),c.cpuHasAmbiguity&&t("Deep.ambiguous")),"fsr-note"));
  if(d.threads?.length)root.append(n("p",t("Deep.threads",{threads:d.threads.map(x=>"PID "+x.pid+" · TID "+x.tid).join(" / ")}),"fsr-note"));
  root.append(n("p",sentences(t("Deep.stackCounts",{count:d.sampleCount,unknown:d.unknownLeafCount}),
    d.leafSources?.length&&!dominantExecution(d)&&t("Deep.noDominant"),
    d.asyncEdges?.length?t("Deep.timerRule"):t("Deep.noPair")),"fsr-note"));
  if(d.leafSources?.length){
    const sources=d.leafSources.map(s=>displayOwner(s)+" "+s.leafSamples);
    if(c.leafSourceOmissions)sources.push(t("Deep.otherSources",{count:c.leafSourceOmissions}));
    root.append(n("p",t("Deep.topSources",{sources:sources.join(t("Deep.sourceSeparator"))}),"fsr-note"));
  }
  for(const e of d.asyncEdges??[]){
    const row=n("div",null,"fsr-row");
    row.append(n("b",t("Deep.timerTitle",{timer:e.timerId})),
      n("div",t("Deep.scheduled",{site:e.scheduledBy?name(e.scheduledBy)+" · "+place(e.scheduledBy):t("Deep.noScheduler")}),"fsr-location"),
      n("div",t("Deep.executed",{site:e.executedAt?name(e.executedAt.site)+" · "+place(e.executedAt.site):t("Deep.noExecution")}),"fsr-location"),
      n("div",t("Deep.timerWait",{duration:(e.fireFromMs-e.installAtMs).toFixed(1)}),"fsr-location"));
    root.append(row);
  }
  for(const s of d.sites??[]){
    const row=n("div",null,"fsr-row");
    row.append(n("b",name(s.site)),n("div",t("Deep.siteCounts",{leaf:s.leafSamples,stack:s.onStackSamples,site:place(s.site)}),"fsr-location"));
    if(s.callers?.length)row.append(n("div",t("Deep.syncChain",{chain:s.callers.map(name).join(" ← ")}),"fsr-location"));
    root.append(row);
  }
  for(const p of d.phases??[]){
    const row=n("div",null,"fsr-row");
    row.append(n("b",label(PHASE_NAMES[p.phase]??p.phase)),n("div",t("Deep.phaseOverlap",{
      duration:p.overlapUnionMs,count:p.events,peak:p.peakMs}),"fsr-location"));root.append(row);
  }
  root.append(n("p",t("Deep.phaseLimit"),"fsr-note"));
  return root;
}
export function allocationPanel(obs,{running,busy,result,start}){
  const d=obs.desktop.deep,history=obs.allocation;
  if(d?.mode!=="deep"&&!history)return null;
  const root=n("section",null,"fsr-process fsr-allocation"),header=n("div",null,"fsr-trend-header"),
    b=n("button",busy?t("Deep.allocationRunning"):t("Deep.allocationStart"));
  b.type="button";b.disabled=busy||!running||d?.state!=="sampling";b.dataset.allocation="";
  b.onclick=start;header.append(n("h3",t("Deep.allocationTitle")),b);root.append(header);
  root.append(n("p",t("Deep.allocationLimit"),"fsr-note"));
  if(result&&result!=="recorded")root.append(n("p",result==="busy"?t("Deep.allocationBusy"):
    result==="cancelled"?t("Deep.allocationCancelled"):t("Deep.allocationUnavailable"),"fsr-note"));
  if(!history)return root;
  root.append(n("p",t("Deep.allocationHistory",{start:time(history.fromMs),end:time(history.toMs),count:history.sampleCount,
    unknown:history.unknownSourceCount})+(history.coverage.clipped?" · "+t("Deep.clipped"):""),"fsr-note"));
  for(const s of history.sites.slice(0,4)){
    const row=n("div",null,"fsr-row");
    row.append(n("b",name(s.site)),n("div",t("Deep.allocationSize",{samples:t("Deep.allocationSamples",{count:s.sampleCount}),
      size:(s.sampledSizesSumBytes/1048576).toFixed(2),site:place(s.site)}),"fsr-location"));root.append(row);
  }
  return root;
}
