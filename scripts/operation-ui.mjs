import {r1,displayOwner} from "./contract.mjs";
import {OPERATION_LABELS} from "./operation-trace.mjs";
import {deepDetails} from "./deep-ui.mjs";
import {depth06Details} from "./depth06-ui.mjs";
const node=(tag,cls,text)=>{
  const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;
};
const line=(tag,text)=>node(tag,"fsr-note",text);
const when=t=>new Date(t).toLocaleTimeString("zh-CN",{hour12:false});
const since=(a,b)=>a!=null&&b!=null?r1(Math.max(0,b-a))+" ms":null;
const named=s=>displayOwner(s)+(s.fn?" · "+s.fn:"");
const TERMINAL={
  mounted:"卡片已挂入页面","not-mounted":"渲染调用返回但未观察到卡片挂入","render-unpaired":"请求和渲染阶段无法唯一匹配",
  "render-rejected":"窗口渲染失败","render-tracking-ended":"窗口接入结束","render-capacity":"超过连续请求容量",
  "status-control-hittable":"确认状态按钮可命中","status-control-blocked-or-unobserved":"未确认按钮可命中（遮挡、禁用或不在视区）",
  "status-control-not-observed":"未观察到状态按钮","hit-test-unavailable":"当前页面没有按钮命中观测接口",
  "hit-check-timeout":"未及时收到按钮命中检查","bind-superseded":"未到终点，菜单请求已被下一目标替换",
  "no-exact-hud-bind":"同次同步右键中未见菜单绑定","bind-threw":"绑定抛出错误","bind-rejected":"菜单绑定返回失败",
  "bind-timeout":"菜单绑定未及时结束","hud-not-mounted":"菜单返回，但未观察到挂入","hud-closed":"菜单已关闭",
  "canvas-changed":"画布已切换","page-hidden":"页面转入后台","monitor-stopped":"监测已关闭",selected:"观察到同一次选棋"
};
const RESULT={created:"状态已加",deleted:"状态已移除",unchanged:"规则返回未改变",threw:"提交抛错",rejected:"提交被拒",
  submitted:"已进入提交，结果未确认","observed-click":"确认真实点击，未观测到提交","unverified-result":"原生返回无法验证"};
function stageLine(s,from){
  const label=(s.implementation?s.implementation+" · ":"")+s.method+(s.partId?" · "+s.partId:"");
  let text=label+"：同步 "+s.ms+" ms，开始 +"+since(from,s.fromMs);
  if(s.return==="promise"||s.return==="rejected")text+=s.settledByMs!=null?
    "；到 "+(s.return==="rejected"?"拒绝":"Promise 完成")+" "+since(s.fromMs,s.settledByMs)+"（含等待，不算同步）":"；后续完成未观察到";
  if(s.code?.packageId)text+=" · "+s.code.packageId;
  return node("div","fsr-location",text);
}

export function operationPanel(operations,{selected,choose,incident}={}){
  if(!operations?.length)return null;
  const root=node("details","fsr-detail fsr-operations");
  const op=operations.find(x=>x.id===(selected??incident?.operationRef?.id))??operations[0];
  root.dataset.operation=op.id;
  root.open=!!selected;root.append(node("summary","","最近操作 · "+OPERATION_LABELS[op.kind]));
  const select=node("select");select.setAttribute("aria-label","选择操作记录");
  for(const x of operations){
    const choice=node("option","",when(x.at)+"　"+OPERATION_LABELS[x.kind]+(x.subject?" · 棋子 #"+x.subject.ordinal:"")+
      (x.wallMs!=null?"　"+x.wallMs+" ms":""));
    choice.value=x.id;select.append(choice);
  }
  select.value=op.id;select.onchange=()=>choose(select.value);
  const label=node("label","fsr-select-label","同一次操作");label.append(select);root.append(label);
  const subject=op.subject?"棋子 #"+op.subject.ordinal:op.app?.class?op.app.class+" #"+op.app.instance:"目标未定位";
  root.append(node("p","",subject+" · "+(op.association==="same-input"?"绑定同一次真实输入":"观察到原生应用请求；没有绑定输入")));
  if(op.summary)root.append(node("p","fsr-summary fsr-op-summary",op.summary));
  const steps=[];
  if(op.input)steps.push(op.input.queueMs!=null?"按下排队 "+op.input.queueMs+" ms":
    "排队未获原生计时（捕获上界 "+op.input.captureUpperMs+" ms）");
  steps.push("请求 +"+since(op.fromMs,op.requestMs));
  if(op.inputBoundary)steps.push("棋盘同步回调 "+op.inputBoundary.syncMs+" ms");
  if(op.mountedByMs!=null)steps.push("挂入最迟 +"+since(op.fromMs,op.mountedByMs));
  if(op.lastNotHittableMs!=null)steps.push("最后一次确认不能命中 +"+since(op.fromMs,op.lastNotHittableMs));
  if(op.hittableByMs!=null)steps.push("状态按钮命中上界 +"+since(op.fromMs,op.hittableByMs));
  root.append(line("p",steps.join(" · ")),line("p",(TERMINAL[op.terminal]??"未取得明确终点")+
    (op.laterHit?"，后来以真实点击确认可命中":"")+
    (op.wallMs!=null?" · 操作观测窗 "+op.wallMs+" ms":"")+(op.probeMs!=null?" · "+(op.probeChecks??1)+" 次命中检查共 "+op.probeMs+" ms":"")));
  if(op.caller?.length)root.append(line("p","请求栈："+op.caller.map(named).join(" ← ")+"（只说明发起）"));
  for(const c of op.commands){
    const parts=["状态效果点击 +"+since(op.fromMs,c.clickMs)];
    if(c.submitMs!=null)parts.push("点击到提交 "+since(c.clickMs,c.submitMs)+"；提交同步 "+(c.syncMs??"未知")+" ms");
    if(c.resultMs!=null)parts.push("提交后结果 "+since(c.submitMs,c.resultMs));
    parts.push(RESULT[c.result]??"结果未知");
    root.append(node("div","fsr-row fsr-command",parts.join(" · ")));
  }
  if(op.stages?.length){
    const details=node("details","fsr-detail fsr-operation-stages");
    details.append(node("summary","","窗口阶段 · "+(op.app?.class??"原生 HUD")+" · "+op.stages.length+
      (op.stageDrops?"（另有 "+op.stageDrops+" 项未留存）":"")));
    for(const s of op.stages)details.append(stageLine(s,op.fromMs));
    root.append(details);
  }else if(op.stageAssociation)root.append(line("p","未能把具体阶段关联到这次窗口请求。"));
  if(op.deep){
    const d=deepDetails(op.deep);if(d)root.append(d);
    const d06=depth06Details(op.deep);if(d06)root.append(d06);
  }else{
    const text=op.depthState==="pending"?"深度证据正在补齐；已量得的窗口阶段可先看。":
      op.depthState==="not-flushed"?"此操作未取得完整的深度响应；页面时序证据仍可用。":
      op.depthState==="capacity"?"此操作的深度窗口因密集输入超出待取容量。":
      op.depthState==="too-short"?"此操作短于宿主时间轴的最小分辨率。":
      "此操作没有深度宿主证据；页面时序证据仍可用。";
    root.append(line("p",text));
  }
  return root;
}

export function windowWorkPanel(w,incident){
  if(!w?.length)return null;
  const root=node("details","fsr-detail fsr-window-work"),headline=node("summary","","同段窗口工作 · "+w[0].app.class);
  root.append(headline,line("p","独立量得的窗口同步边界，部件与外层可重叠；不能相加或据此把引擎开销全算给该窗。"));
  for(const s of w){
    const el=node("div","fsr-row");
    el.append(node("b","",s.app.class+" #"+s.app.instance+" · "+s.method+(s.partId?" · "+s.partId:"")),
      node("div","fsr-location","与停顿相交 "+s.intersectsMs+" ms · "+(s.implementation??"实现未定位")+" · "+
        (s.operationId&&s.operationId===incident?.operationRef?.id?"同一请求":"独立窗口工作，只按时间对照")));
    root.append(el);
  }
  if(incident?.windowWorkDropped)root.append(line("p","另有 "+incident.windowWorkDropped+" 个相交边界未列出。"));
  return root;
}
