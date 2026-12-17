import {overlap,r1} from "./contract.mjs";
import {eventTime} from "./input-timing.mjs";

// Rank observed boundaries, not suspects. A caller and the work below it are not additive.
export function phaseEvidence(ranges,entries){
  if(!ranges.length)return [];
  const inside=(t,end)=>ranges.reduce((n,[a,b])=>n+overlap(t,end,a,b),0);
  const relevant=s=>inside(s.t,s.end)>=4;
  const hooks=entries.spans.filter(relevant).map(s=>({type:s.meta.kind,site:s.meta.registration,fn:s.meta.fn,hook:s.meta.hook,
    fromMs:r1(s.t),inclusiveMs:r1(s.end-s.t),overlapMs:r1(inside(s.t,s.end))}));
  const scripts=entries.scripts.filter(relevant).map(s=>({type:"browser-script",site:s.owner,fn:s.fn,charIndex:s.charIndex,
    fromMs:s.t,inclusiveMs:s.ms,overlapMs:r1(inside(s.t,s.end)),wholeScriptLayoutMs:s.forcedLayoutMs}));
  const samples=entries.samples.filter(s=>ranges.some(([a,b])=>s.t>=a&&s.t<=b)&&s.frames?.[0])
    .slice(-3).map(s=>({type:"sample-leaf",atMs:r1(s.t),site:s.frames[0]}));
  return [...hooks,...scripts].filter(s=>s.overlapMs>=4).sort((a,b)=>b.overlapMs-a.overlapMs).slice(0,3).concat(samples);
}
export function rollCause(list){
  const known=x=>x.site?.kind==="module"||x.site?.kind==="system";
  const entry=list.find(x=>x.type==="hook-sync"&&known(x))??list.find(x=>x.type==="browser-script"&&known(x));
  const layout=list.find(x=>x.type==="browser-script"&&x.wholeScriptLayoutMs>=12&&x.overlapMs>=x.inclusiveMs-1);
  return {entry,layout};
}
export function describeRoll(r,entries){
  const g=r.gesture,down=eventTime(g?.pointerdown),click=eventTime(r.trigger!=="pointerdown"&&g?.click&&g.click.start<=r.request+1?g.click:null);
  const dispatched=r.link==="event"?g?.[r.trigger]?.capture:null;
  const pre=dispatched==null?null:r1(Math.max(0,r.request-dispatched));
  const qs=[down,click].filter(e=>e?.queueMs!=null&&e.queueMs>0).map(e=>[e.startMs,e.processingStartMs]).sort((a,b)=>a[0]-b[0]);
  if(qs.length===2&&qs[1][0]<=qs[0][1])qs.splice(0,2,[qs[0][0],Math.max(qs[0][1],qs[1][1])]);
  const maxQueue=Math.max(0,down?.queueMs??0,click?.queueMs??0),busy=Math.max(0,...r.stages.map(s=>s.ms));
  const isQueue=r.link==="event"&&maxQueue>=40,isBuild=busy>=40;
  const queueEvidence=phaseEvidence(qs,entries);
  const openingEnd=r.hit??r.end??r.renderedAt;
  const opening=openingEnd==null?[]:[[r.request,openingEnd]];
  const openingEvidence=phaseEvidence(opening,entries);
  const tag=isQueue&&isBuild?"mixed":isQueue?"input-queue":isBuild?"window-build":
    pre>=80?"before-window":r.renderedAt!=null&&r.renderedAt-r.request<80&&openingEnd-r.renderedAt>=80?"button-wait":
    openingEnd!=null&&openingEnd-r.request>=80?"opening-wait":"undetermined";
  const summaries={"input-queue":"输入已到达，主线程迟迟未开始处理。","window-build":"骰窗自己的构建步骤出现同步长耗时（含子调用）。",
    mixed:"输入排队及骰窗构建中均测到明显等待。","before-window":"输入已开始处理，但在请求骰窗前仍等了较久。","button-wait":"骰窗已经渲染，较晚才观察到按钮可用或结束观察；这不是构建 CPU 时间。","opening-wait":"已请求开窗，到观察终点仍有较长墙钟时间；不能全部算作构建 CPU。",undetermined:"没有足够证据指认明显的输入排队或同步构建瓶颈。"};
  const start=down?.startMs??null;
  function reason(list,label){
    const {entry:e,layout}=rollCause(list);
    if(e)return label+"："+e.site.packageId+" 的"+(e.type==="hook-sync"?"已计时回调 ":"脚本入口 ")+(e.fn??e.hook??"（匿名）")+" 覆盖 "+e.overlapMs+" ms，含下游。";
    if(layout)return label+"：该脚本内强制样式／布局 "+layout.wholeScriptLayoutMs+" ms，尚未确定具体发起者。";
    return label+"：未测到足以定位到具体模组的执行边界。";
  }
  const explanation=[];
  const before=pre>=40?phaseEvidence([[dispatched,r.request]],entries):[];
  if(tag==="before-window")explanation.push(reason(before,"请求骰窗前"));
  if(isQueue)explanation.push(reason(queueEvidence,"排队期间"));
  if(isBuild||tag==="opening-wait")explanation.push(reason(openingEvidence,"开窗期间"));
  return {id:r.id,at:r.at,windowClass:r.cls,instance:r.instance,openKind:r.kind,association:r.link,
    verdict:tag,summary:summaries[tag],explanation,requestStack:r.caller,input:{trigger:r.trigger??null,pointerdown:down,click},
    opening:{requestMs:r1(r.request),renderRequestMs:r1(r.render),renderObservedMs:r.renderedAt==null?null:r1(r.renderedAt),
      syncStages:r.stages.map(s=>({...s})),endState:r.state,buttonHitByMs:r.hit==null?null:r1(r.hit),
      downToButtonUpperMs:r.link==="event"&&r.hit!=null&&start!=null?r1(r.hit-start):null,
      captureToRequestMs:pre,lastNotHittableMs:r.lastMiss==null?null:r1(r.lastMiss),
      buttonAction:r.action??null,accepted:r.accepted,checks:r.checks,setupCostMs:r1(r.setupMs??0),maxCheckMs:r1(r.maxCheck)},
    evidence:{queue:queueEvidence,beforeRequest:before,opening:openingEvidence}};
}
