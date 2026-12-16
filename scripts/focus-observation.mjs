const LIMIT_MS=5000;
const HOST_FOCUS="host-window-focus",HOST_BLUR="host-window-blur",
  PAGE_FOCUS="page-window-focus",PAGE_BLUR="page-window-blur";

// The two processes do not share an event ID. Match only an unambiguous direction
// and order, in the same enabled run, with no intervening blur or known hidden gap.
export function alignWindowFocus(rows,lostThrough=0){
  const host=rows.filter(e=>e.kind===HOST_FOCUS), page=rows.filter(e=>e.kind===PAGE_FOCUS);
  if(!host.length||!page.length)return rows;
  const claimed=new Set(),pairs=new Map();
  for(const p of page){
    if(!p.visibleAtNotification||lostThrough>0&&p.fromMs-LIMIT_MS<=lostThrough||
      rows.some(e=>e.run===p.run&&e.bufferGapBefore&&e.fromMs<=p.fromMs&&p.fromMs-e.fromMs<=LIMIT_MS))continue;
    const candidates=host.filter(h=>h.run===p.run&&!claimed.has(h.id)&&h.fromMs<=p.fromMs&&p.fromMs-h.fromMs<=LIMIT_MS);
    if(candidates.length!==1)continue;
    const h=candidates[0], prev=h.fromMs, next=rows.find(e=>e.run===p.run&&(e.kind===HOST_BLUR||e.kind===HOST_FOCUS)
      &&e.fromMs>prev);
    if(next&&next.fromMs<=p.fromMs)continue;
    if(rows.some(e=>e.run===p.run&&(
      e.kind==="hidden-gap"&&e.fromMs<=p.fromMs&&e.toMs>prev||
      (e.kind===HOST_BLUR||e.kind===PAGE_BLUR)&&e.fromMs>=prev&&e.fromMs<=p.fromMs)))continue;
    if(page.filter(e=>e.run===p.run&&e.fromMs>=prev&&e.fromMs-prev<=LIMIT_MS&&(!next||e.fromMs<next.fromMs)).length!==1)continue;
    claimed.add(h.id);
    pairs.set(p.id,{relation:"time-only",hostEvent:h.id,pageEvent:p.id,hostAtMs:prev,pageAtMs:p.fromMs,
      hostToPageMs:p.fromMs-prev,firstFrameAtMs:p.firstFrameAtMs??null,
      pageToFirstFrameMs:p.firstFrameAtMs==null?null:p.firstFrameAtMs-p.fromMs,source:p.source??null});
  }
  return rows.map(e=>pairs.has(e.id)?{...e,alignment:pairs.get(e.id)}:e);
}

export function withWindowFocus(row,events){
  if(!row.observationRun)return row;
  const a=Date.parse(row.at),b=a+(row.endMs-row.startMs);
  let best=null,max=0;
  for(const e of events){
    const x=e.alignment;
    if(!x||e.run!==row.observationRun)continue;
    const overlap=Math.min(b,x.firstFrameAtMs??x.pageAtMs)-Math.max(a,x.hostAtMs);
    if(overlap>max){max=overlap;best=x}
  }
  return best?{...row,operation:["操作未知","指针按下"].includes(row.operation)?"切回窗口附近":row.operation,windowFocus:best}:row;
}
