import {displayOwner,LABELS} from "./contract.mjs";
export const PHASE_NAMES={layout:"布局",style:"样式计算",prepaint:"绘制前准备",paint:"绘制记录",
  "composite-submit":"合成提交","minor-gc":"次要 GC","major-gc":"主要 GC"};
const pendingState=new Set(["waiting","starting","sampling"]);
export function waitDeep(state,evidence){return pendingState.has(state)&&(!evidence||evidence.pending)}
export function dominantExecution(deep){
  const source=deep?.leafSources?.[0];
  // Include opaque leaves in the denominator. Do not crown a leader among
  // only those functions we can name, or treat an ancestor as executing.
  if(!source||source.leafSamples<2||source.leafSamples<deep.sampleCount*.6)return null;
  const leaf=deep.sites?.find(s=>s.site.kind===source.kind&&s.site.packageId===source.packageId);
  return {source,leaf:leaf&&leaf.leafSamples>=2&&leaf.leafSamples>=source.leafSamples*.6?leaf:null};
}
export function dominantTimer(deep,source,durationMs){
  return source&&deep.asyncEdges?.find(e=>e.executedAt&&e.executedAt.site.kind===source.kind&&e.executedAt.site.packageId===source.packageId&&
    Math.min(deep.toMs,e.fireToMs)-Math.max(deep.fromMs,e.fireFromMs)>=durationMs*.56);
}
export function applyDeep(row,evidence,status={}){
  const deep=evidence??{state:status.state??"unavailable",pending:pendingState.has(status.state),reason:status.reason??null};
  const r={...row,deep};
  const execution=dominantExecution(deep);
  const phase=deep.phases?.[0]; // Ordered by overlapping wall time, never by CPU samples.
  const substantivePhase=phase&&phase.overlapUnionMs>=Math.max(12,row.durationMs*.13);
  const observedOperation=!!row.operationRef||!!row.operationRefs?.length||(row.inputActions?.length===1&&row.inputActions[0].association==="event")||
    row.operation==="切回窗口后首帧"||row.callbacks?.some(c=>c.inclusiveMs>=8&&(LABELS[c.hook]??c.hook)===row.operation);
  const setOperation=label=>{
    if(observedOperation||row.operation===label)return;
    if(row.operation&&row.operation!=="操作未知")r.nearbyOperation=row.operation;
    r.operation=label;
  };
  if(substantivePhase&&(!execution||phase.overlapUnionMs>=row.durationMs*.56)){
    const name=PHASE_NAMES[phase.phase]??phase.phase;
    setOperation("引擎"+name);r.deepConclusion="engine-phase";
    r.level="直接证据";
    r.summary="Chromium 在棋盘线程记录到"+name+"，与停顿重叠 "+phase.overlapUnionMs+
      " ms。同现的脚本不因此承担这段耗时。";
  }else if(execution){
    const {source,leaf}=execution;
    if(dominantTimer(deep,source,row.durationMs))setOperation("单次定时任务");
    r.level="直接证据";r.deepConclusion="sampled-execution";
    r.summary=displayOwner(source)+" 命中 "+source.leafSamples+" / "+deep.sampleCount+" 个已取得的 V8 栈顶样本"+
      (leaf?"，其中 "+(leaf.site.fn??"匿名函数")+" "+leaf.leafSamples+" 个":"")+"。样本数不等于独占 CPU 时间。";
  }else if(deep.leafSources?.length){
    // Weak samples add detail without replacing a measured page conclusion
    // or promoting its evidence level.
    r.deepConclusion="mixed-execution";
    if(row.level!=="直接证据"&&!observedOperation)
      r.summary="在取得的 "+deep.sampleCount+" 个 V8 栈样本中，没有明显主导的可定位执行来源。各来源和未知栈顶见深度证据。";
  }
  return r;
}
