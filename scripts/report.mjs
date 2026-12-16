import {LABELS,r1,overlap,displayOwner} from "./contract.mjs";

const union=intervals=>{
  let n=0,edge=-Infinity;
  for(const [a,b] of intervals.sort((x,y)=>x[0]-y[0])){n+=Math.max(0,b-Math.max(edge,a));edge=Math.max(edge,b)}
  return r1(n);
};
const noteOf=k=>LABELS[k]??k;
const keyOf=s=>s?[s.file,s.line??s.charIndex,s.column,s.fn].join(":"):"unknown";
export function buildIncident(group, data, session, provisional=false){
  const a=group.t,b=group.end,durationMs=r1(b-a);
  const during=x=>overlap(a,b,x.t,x.end)>0;
  const rows=new Map();
  for(const s of data.spans.filter(during)){
    const m=s.meta,k=[m.hook,m.fn,keyOf(m.registration)].join("|");
    let v=rows.get(k);
    if(!v){v={source:m.kind??"hook-sync",level:"直接证据",owner:m.registration,hook:m.hook,fn:m.fn,atMs:r1(s.t),calls:0,
      inclusiveMs:0,outsideTimedChildrenMs:0,partial:false,dispatch:s.callers,parents:s.parents,intervals:[]};rows.set(k,v)}
    v.calls++;v.intervals.push([Math.max(a,s.t),Math.min(b,s.end)]);
    if(s.t<a-1||s.end>b+1)v.partial=true;
    v.outsideTimedChildrenMs+=Math.max(0,s.end-s.t-s.children);
    if(!v.dispatch.length && s.callers.length)v.dispatch=s.callers;
  }
  const callbacks=[...rows.values()].map(({intervals,...v})=>({...v,inclusiveMs:union(intervals),
    outsideTimedChildrenMs:v.partial?null:r1(v.outsideTimedChildrenMs)}))
    .sort((x,y)=>(y.outsideTimedChildrenMs??0)-(x.outsideTimedChildrenMs??0)||y.inclusiveMs-x.inclusiveMs);
  const entries=data.scripts.filter(during).map(x=>({...x,overlapMs:r1(overlap(a,b,x.t,x.end))})).sort((x,y)=>y.overlapMs-x.overlapMs);
  const sampleMap=new Map();let sampleCount=0;
  for(const s of data.samples){
    if(s.t<a||s.t>b)continue;
    sampleCount++;
    const seen=new Set();s.frames.forEach((f,i)=>{
      if(!f)return;const k=keyOf(f);if(seen.has(k))return;seen.add(k);
      let v=sampleMap.get(k);if(!v){v={owner:f,atMs:r1(s.t),leafHits:0,stackHits:0,stack:s.frames.slice(0,6)};sampleMap.set(k,v)}
      v.stackHits++;if(i===0)v.leafHits++;
    });
  }
  const samples=[...sampleMap.values()].sort((x,y)=>y.leafHits-x.leafHits||y.stackHits-x.stackHits);
  const marks=data.marks.filter(m=>m.t>=a-900&&m.t<=b+450);
  const nearest=[...marks].reverse().find(m=>m.t<=b+2);
  const within=callbacks.find(x=>x.inclusiveMs>=8);
  const inputActions=data.actions??[],focusRecovery=data.focus??[];
  const exact=inputActions.length===1&&inputActions[0];
  const recoverySignal=focusRecovery.length&&Object.hasOwn(group.signals,"恢复后首帧等待");
  const operation=recoverySignal?"切回窗口后首帧":
    exact?.kind==="right-click"?(exact.association==="event"?"棋盘右键":"右键输入附近"):
    exact?.kind==="selection"?"选棋":within?noteOf(within.hook):nearest?noteOf(nearest.key):"操作未知";
  const signals=Object.entries(group.signals).map(([type,v])=>({type,peakMs:r1(v.peak),count:v.count}));
  const byType=t=>signals.some(x=>x.type===t);
  const floor=Math.max(12,durationMs*0.12), hot=callbacks.find(c=>(c.outsideTimedChildrenMs??0)>=floor&&c.owner);
  const layout=Math.max(0,...entries.filter(s=>s.t>=a-1&&s.end<=b+1).map(s=>s.forcedLayoutMs||0));
  const moduleEntry=entries.find(e=>e.owner&&["module","system"].includes(e.owner.kind)&&e.overlapMs>=floor);
  const outer=entries.find(e=>e.overlapMs>=floor);
  const measuredInput=exact?.association==="event"&&exact.boundaries.find(s=>overlap(a,b,s.fromMs,s.toMs)>=floor);
  const hit=samples.find(s=>s.leafHits>=2 && s.leafHits>=sampleCount*0.16);
  const phase=[...data.phases].reverse().find(m=>m.t<=a+1)?.key??"模组接入前";
  let level="未知",summary,missing=null;
  if(hit){level="直接证据";summary=displayOwner(hit.owner)+" · "+(hit.owner.fn??"匿名函数")+" 是 "+hit.leafHits+" 个执行栈样本的栈顶。"}
  else if(hot){level="直接证据";summary=hot.source==="render-stage"?
    "PIXI 画布渲染提交同步占用 "+hot.inclusiveMs+" ms（含下游绘制和可能的驱动等待）；不是 GPU 执行时长。":hot.source==="core-stage"?
    "Foundry 本体「"+hot.hook+"」阶段同步占用 "+hot.inclusiveMs+" ms（含下游），扣除已计时子调用后 "+hot.outsideTimedChildrenMs+" ms。":
    displayOwner(hot.owner)+" 注册的 "+(hot.fn??hot.hook)+" 回调同步占用 "+hot.inclusiveMs+" ms（含子调用）。"}
  else if(layout>=floor){level="直接证据";summary="浏览器实测单个脚本入口内的强制样式／布局最多 "+r1(layout)+" ms；下方入口可能包含下游工作。"}
  else if(moduleEntry){level="直接证据";summary=displayOwner(moduleEntry.owner)+" 的脚本入口 "+(moduleEntry.fn??"（未命名）")+" 与停顿重叠 "+moduleEntry.overlapMs+" ms，包含下游调用。"}
  else if(measuredInput){
    const s=measuredInput;
    level="直接证据";summary="同一真实按下进入"+(s.target==="token"?"棋子":"棋盘")+"回调，至同步"+(s.result==="threw"?"抛出":"返回")+" "+s.syncMs+" ms（含下游）；内部耗时尚未拆开。";
  }else if(outer?.owner){level="仅时间相关";summary=displayOwner(outer.owner)+" 入口 "+(outer.fn??"（未命名）")+" 覆盖 "+outer.ms+" ms；内部耗时未拆开。"}
  else if(recoverySignal){summary="页面收到恢复通知后，等了 "+focusRecovery[0].firstFrameMs+" ms 才收到首帧回调；此前的后台空档另计。等待原因未知。"}
  else {const k=byType("主线程长任务")?"检测到主线程长任务":byType("连续慢帧")?"连续多帧未按目标节奏更新":"检测到帧间隔延长";
    if(nearest||inputActions.length)level="仅时间相关";
    summary=k+"，"+(nearest||inputActions.length?"操作仅供对齐；":"")+"没有足够证据归责到某个组件。"}
  if(level!=="直接证据") missing=session.cpu.mode==="host-trace"?
    "此处是页面证据；棋盘渲染主线程的栈与阶段另见「深度证据」。":session.cpu.mode==="sampling"?
    "这段没有足够的同一叶函数样本。可对照下次自动记录中的执行栈、同步回调和布局。":
    "当前页面没有可用的 JS 采样栈。自动记录仍会计时列出的 Hook；若反复只见同一外层入口，需为这个入口另加定向探针。";
  const resources=data.resources.filter(during).sort((x,y)=>y.ms-x.ms);
  const incomplete=Object.entries(data.loss).filter(([,v])=>v>0).map(([k])=>k);
  return {
    id:group.id,at:new Date(session.origin+a).toISOString(),startMs:r1(a),endMs:r1(b),durationMs,provisional,phase,operation,level,summary,
    signals,callbacks:callbacks.slice(0,8),scripts:entries.slice(0,6),forcedLayoutMs:r1(layout),inputActions,focusRecovery,
    samples:samples.slice(0,6),stackSampleCount:sampleCount,resources:resources.slice(0,4),
    context:marks.slice(-16).map(m=>({offsetMs:r1(m.t-a),event:noteOf(m.key),count:m.count})),missing,
    coverage:{callbackStartMs:r1(session.start),beforeCallbacks:a<session.start,stackMode:session.cpu.mode,sampleIntervalMs:session.cpu.intervalMs,
      sampleBufferFull:session.cpu.full,observerDrops:{...session.observerDrops},buffersWithLoss:incomplete,
      clipped:{callbacks:Math.max(0,callbacks.length-8),scripts:Math.max(0,entries.length-6),samples:Math.max(0,samples.length-6),resources:Math.max(0,resources.length-4),context:Math.max(0,marks.length-16)}}
  };
}
let enableSession=0;
export class Episodes {
  constructor(){this.pending=[];this.overflow=0;this.seq=0;this.prefix=Math.round(performance.timeOrigin).toString(36)+"."+(++enableSession).toString(36)}
  add(t,end,type){
    if(!Number.isFinite(t)||!Number.isFinite(end)||end<=t)return;
    // Native timestamps are rounded. Only combine intervals with real overlap (small rounding allowance for equal starts).
    const same=this.pending.filter(g=>overlap(t,end,g.t,g.end)>0.8||Math.abs(t-g.t)<0.8);
    const g=same.shift()??{t,end,id:this.prefix+"-"+(++this.seq).toString(36),signals:{}};
    g.t=Math.min(t,g.t);g.end=Math.max(end,g.end);
    for(const h of same){
      g.t=Math.min(g.t,h.t);g.end=Math.max(g.end,h.end);this.pending.splice(this.pending.indexOf(h),1);
      for(const [k,v] of Object.entries(h.signals)){const s=g.signals[k]??={peak:0,count:0};s.peak=Math.max(s.peak,v.peak);s.count+=v.count}
    }
    const s=g.signals[type]??={peak:0,count:0};s.peak=Math.max(end-t,s.peak);s.count++;
    if(!this.pending.includes(g)){this.pending.push(g);if(this.pending.length>32){this.pending.shift();this.overflow++}}
    return g;
  }
}
