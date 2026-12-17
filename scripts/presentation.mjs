import {label,locale,t} from "./i18n.mjs";
import {r1} from "./contract.mjs";
import {sheetStages} from "./operation-trace.mjs";
import {rollCause} from "./roll-report.mjs";

// v1 stores the actual conclusion, including for load entries where the original
// evidence may have rolled out of history. Decode only its fixed sentence forms;
// never infer a new cause by re-ranking a truncated set of callbacks or samples.
const owner = text => {
  if(text==="Foundry 本体")return label(text);
  const i=text.indexOf(" ");
  return i<0?label(text):label(text.slice(0,i))+text.slice(i);
};
const fn = name => name==="匿名函数"?t("Evidence.anon"):name==="（未命名）"?t("Summary.unnamed"):name;
const issues={"检测到主线程长任务":"longTask","连续多帧未按目标节奏更新":"consecutive","检测到帧间隔延长":"delay"};
export function summaryText(text){
  if(!text||locale()==="zh-CN")return text;
  let m;
  if((m=/^(.+?) · (.+) 是 (\d+) 个执行栈样本的栈顶。$/.exec(text)))
    return t("Summary.leaf",{owner:owner(m[1]),fn:fn(m[2]),count:m[3]});
  if((m=/^PIXI 画布渲染提交同步占用 ([\d.]+) ms（含下游绘制和可能的驱动等待）；不是 GPU 执行时长。$/.exec(text)))
    return t("Summary.render",{ms:m[1]});
  if((m=/^Foundry 本体「(.+)」阶段同步占用 ([\d.]+) ms（含下游），扣除已计时子调用后 ([\d.]+) ms。$/.exec(text)))
    return t("Summary.core",{hook:label(m[1]),ms:m[2],outside:m[3]});
  if((m=/^(.+?) 注册的 (.+) 回调同步占用 ([\d.]+) ms（含子调用）。$/.exec(text)))
    return t("Summary.callback",{owner:owner(m[1]),fn:m[2],ms:m[3]});
  if((m=/^浏览器实测单个脚本入口内的强制样式／布局最多 ([\d.]+) ms；下方入口可能包含下游工作。$/.exec(text)))
    return t("Summary.layout",{ms:m[1]});
  if((m=/^(.+?) 的脚本入口 (.+) 与停顿重叠 ([\d.]+) ms，包含下游调用。$/.exec(text)))
    return t("Summary.script",{owner:owner(m[1]),fn:fn(m[2]),ms:m[3]});
  if((m=/^同一真实按下进入(棋子|棋盘)回调，至同步(抛出|返回) ([\d.]+) ms（含下游）；内部耗时尚未拆开。$/.exec(text)))
    return t("Summary.input",{target:t(m[1]==="棋子"?"Summary.token":"Summary.canvas"),outcome:t(m[2]==="抛出"?"Summary.threw":"Summary.returned"),ms:m[3]});
  if((m=/^(.+?) 入口 (.+) 覆盖 ([\d.]+) ms；内部耗时未拆开。$/.exec(text)))
    return t("Summary.outer",{owner:owner(m[1]),fn:fn(m[2]),ms:m[3]});
  if((m=/^页面收到恢复通知后，等了 ([\d.]+) ms 才收到首帧回调；此前的后台空档另计。等待原因未知。$/.exec(text)))
    return t("Summary.return",{ms:m[1]});
  if((m=/^([^，]+)，(操作仅供对齐；)?没有足够证据归责到某个组件。$/.exec(text))&&Object.hasOwn(issues,m[1]))
    return t(m[2]?"Summary.correlated":"Summary.unresolved",{issue:t("Summary."+issues[m[1]])});
  if((m=/^Chromium 在棋盘线程记录到(.+)，与停顿重叠 ([\d.]+) ms。同现的脚本不因此承担这段耗时。$/.exec(text)))
    return t("Summary.phase",{phase:label(m[1]),ms:m[2]});
  if((m=/^(.+?) 命中 (\d+) \/ (\d+) 个已取得的 V8 栈顶样本(?:，其中 (.+) (\d+) 个)?。样本数不等于独占 CPU 时间。$/.exec(text)))
    return t("Summary.sampled",{owner:owner(m[1]),hits:m[2],samples:m[3],leaf:m[4]?t("Summary.sampleLeaf",{fn:fn(m[4]),hits:m[5]}):""});
  if((m=/^在取得的 (\d+) 个 V8 栈样本中，没有明显主导的可定位执行来源。各来源和未知栈顶见深度证据。$/.exec(text)))
    return t("Summary.mixed",{samples:m[1]});
  if((m=/^(.+) 同步边界与停顿相交 ([\d.]+) ms（含下游；不是该窗口独占 CPU）。$/.exec(text)))
    return t("Summary.window",{name:m[1],ms:m[2]});
  return text;
}

// The API and downloaded evidence stay in the same v1 format in every locale.
export function presentIncident(r){
  if(!r||locale()==="zh-CN")return r;
  const timing=x=>({...x,hook:label(x.hook)});
  const source=x=>x?.source?{...x,source:label(x.source)}:x;
  const missing=r.coverage?.stackMode==="host-trace"?"host":r.coverage?.stackMode==="sampling"?"sampling":"noStacks";
  return {...r,phase:label(r.phase),operation:label(r.operation),level:label(r.level),nearbyOperation:label(r.nearbyOperation),
    summary:summaryText(r.summary),missing:r.missing?t("Summary."+missing):r.missing,
    signals:r.signals.map(s=>({...s,type:label(s.type)})),context:r.context?.map(c=>({...c,event:label(c.event)})),
    callbacks:r.callbacks.map(c=>({...timing(c),level:label(c.level),parents:c.parents?.map(timing)})),
    focusRecovery:r.focusRecovery?.map(source),windowFocus:source(r.windowFocus)};
}

function actionSummary(row){
  if(row.kind==="sheet-open"){
    const {selected,parent}=sheetStages(row);
    if(!selected)return row.summary;
    const stage=s=>{
      const k="Action."+s.method;
      const name=game.i18n.has("FVTTStutter."+k)?t(k):s.method;
      return t("Action.step",{name,ms:s.ms});
    };
    const end=parent??selected;
    let text=parent?t("Action.parent",{step:stage(selected),parent:stage(parent)}):stage(selected);
    if(end.settledByMs!=null&&end.settledByMs>end.toMs)
      text+=t(end.return==="rejected"?"Action.rejected":"Action.settled",{ms:r1(end.settledByMs-end.fromMs)});
    return text+".";
  }
  const ms=row.inputBoundary?.syncMs;
  if(row.kind==="token-hud"){
    const result=row.commands.findLast(x=>x.result==="created"||x.result==="deleted")?.result;
    const parts=[];
    if(ms!=null)parts.push(t("Action.right",{ms}));
    if(row.hittableByMs!=null)parts.push(t("Action.hit",{ms:r1(row.hittableByMs-row.fromMs)}));
    if(result)parts.push(t(result==="created"?"Action.added":"Action.removed"));
    return parts.length?parts.join(". ")+".":row.summary;
  }
  return ms!=null?t("Action.select",{ms}):row.summary;
}
export function presentOperation(row){
  return !row.summary||locale()==="zh-CN"?row:{...row,summary:actionSummary(row)};
}

export function presentRoll(row){
  if(locale()==="zh-CN")return row;
  const explanation=[];
  function explain(name,list){
    const label=t("Roll."+name);
    const {entry,layout}=rollCause(list??[]);
    if(entry)explanation.push(t("Roll.work",{label,package:entry.site.packageId,
      kind:t(entry.type==="hook-sync"?"Roll.timed":"Roll.entry"),fn:entry.fn??entry.hook??t("Roll.anon"),ms:entry.overlapMs}));
    else if(layout)explanation.push(t("Roll.layout",{label,ms:layout.wholeScriptLayoutMs}));
    else explanation.push(t("Roll.unknown",{label}));
  }
  const {verdict,evidence}=row;
  if(verdict==="before-window")explain("before",evidence.beforeRequest);
  if(["input-queue","mixed"].includes(verdict))explain("queuing",evidence.queue);
  if(["window-build","mixed","opening-wait"].includes(verdict))explain("opening",evidence.opening);
  return {...row,summary:t("Roll.verdict."+verdict),explanation};
}
