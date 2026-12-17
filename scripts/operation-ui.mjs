import {r1} from "./contract.mjs";
import {t,locale,label,displayOwner} from "./i18n.mjs";
import {OPERATION_LABELS} from "./operation-trace.mjs";
import {deepDetails} from "./deep-ui.mjs";
import {depth06Details} from "./depth06-ui.mjs";
const node=(tag,cls,text)=>{
  const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;
};
const line=(tag,text)=>node(tag,"fsr-note",text);
const when=stamp=>new Date(stamp).toLocaleTimeString(locale(),{hour12:false});
const since=(a,b)=>a!=null&&b!=null?r1(Math.max(0,b-a))+" ms":"—";
const named=s=>displayOwner(s)+(s.fn?" · "+s.fn:"");
const token=subject=>t("Operation.token",{number:subject.ordinal});
const TERMINAL=new Set([
  "mounted","not-mounted","render-unpaired","render-rejected","render-tracking-ended","render-capacity",
  "status-control-hittable","status-control-blocked-or-unobserved","status-control-not-observed","hit-test-unavailable",
  "hit-check-timeout","bind-superseded","no-exact-hud-bind","bind-threw","bind-rejected","bind-timeout","hud-not-mounted",
  "hud-closed","canvas-changed","page-hidden","monitor-stopped","selected"
]);
const RESULT=new Set(["created","deleted","unchanged","threw","rejected","submitted","observed-click","unverified-result"]);
const DEPTH=new Set(["pending","not-flushed","capacity","too-short"]);
function stageLine(s,from){
  const name=(s.implementation?s.implementation+" · ":"")+s.method+(s.partId?" · "+s.partId:"");
  let text=t("Operation.stage",{name,ms:s.ms,start:since(from,s.fromMs)});
  if(s.return==="promise"||s.return==="rejected")text+=s.settledByMs!=null?
    t(s.return==="rejected"?"Operation.rejected":"Operation.fulfilled",{time:since(s.fromMs,s.settledByMs)}):t("Operation.pending");
  if(s.code?.packageId)text+=" · "+s.code.packageId;
  return node("div","fsr-location",text);
}

export function operationPanel(operations,{selected,choose,incident}={}){
  if(!operations?.length)return null;
  const root=node("details","fsr-detail fsr-operations");
  const op=operations.find(x=>x.id===(selected??incident?.operationRef?.id))??operations[0];
  root.dataset.operation=op.id;
  root.open=!!selected;root.append(node("summary","",t("Operation.title",{action:label(OPERATION_LABELS[op.kind])})));
  const select=node("select");select.setAttribute("aria-label",t("Operation.select"));
  for(const x of operations){
    const choice=node("option","",when(x.at)+"　"+label(OPERATION_LABELS[x.kind])+(x.subject?" · "+token(x.subject):"")+
      (x.wallMs!=null?"　"+x.wallMs+" ms":""));
    choice.value=x.id;select.append(choice);
  }
  select.value=op.id;select.onchange=()=>choose(select.value);
  const field=node("label","fsr-select-label",t("Operation.sameAction"));field.append(select);root.append(field);
  const subject=op.subject?token(op.subject):op.app?.class?op.app.class+" #"+op.app.instance:t("Operation.unknownTarget");
  root.append(node("p","",subject+" · "+(op.association==="same-input"?t("Operation.sameInput"):t("Operation.requestOnly"))));
  if(op.summary)root.append(node("p","fsr-summary fsr-op-summary",op.summary));
  const steps=[];
  if(op.input)steps.push(op.input.queueMs!=null?t("Operation.queue",{ms:op.input.queueMs}):
    t("Operation.capture",{ms:op.input.captureUpperMs}));
  steps.push(t("Operation.request",{time:since(op.fromMs,op.requestMs)}));
  if(op.inputBoundary)steps.push(t("Operation.canvas",{ms:op.inputBoundary.syncMs}));
  if(op.mountedByMs!=null)steps.push(t("Operation.mounted",{time:since(op.fromMs,op.mountedByMs)}));
  if(op.lastNotHittableMs!=null)steps.push(t("Operation.blocked",{time:since(op.fromMs,op.lastNotHittableMs)}));
  if(op.hittableByMs!=null)steps.push(t("Operation.clickable",{time:since(op.fromMs,op.hittableByMs)}));
  const end=[t("Operation.terminal."+(TERMINAL.has(op.terminal)?op.terminal:"unknown"))+(op.laterHit?t("Operation.later"):"")];
  if(op.wallMs!=null)end.push(t("Operation.duration",{ms:op.wallMs}));
  if(op.probeMs!=null)end.push(t("Operation.tests",{count:op.probeChecks??1,ms:op.probeMs}));
  root.append(line("p",steps.join(" · ")),line("p",end.join(" · ")));
  if(op.caller?.length)root.append(line("p",t("Operation.caller",{stack:op.caller.map(named).join(" ← ")})));
  for(const c of op.commands){
    const parts=[t("Operation.click",{time:since(op.fromMs,c.clickMs)})];
    if(c.submitMs!=null)parts.push(t(c.syncMs==null?"Operation.submitUnknown":"Operation.submit",{delay:since(c.clickMs,c.submitMs),ms:c.syncMs}));
    if(c.resultMs!=null)parts.push(t("Operation.delay",{time:since(c.submitMs,c.resultMs)}));
    parts.push(t("Operation.result."+(RESULT.has(c.result)?c.result:"unknown")));
    root.append(node("div","fsr-row fsr-command",parts.join(" · ")));
  }
  if(op.stages?.length){
    const details=node("details","fsr-detail fsr-operation-stages");
    details.append(node("summary","",t("Operation.stages",{app:op.app?.class??t("Operation.hud"),count:op.stages.length})+
      (op.stageDrops?t("Operation.dropped",{count:op.stageDrops}):"")));
    for(const s of op.stages)details.append(stageLine(s,op.fromMs));
    root.append(details);
  }else if(op.stageAssociation)root.append(line("p",t("Operation.unmatched")));
  if(op.deep){
    const d=deepDetails(op.deep);if(d)root.append(d);
    const d06=depth06Details(op.deep);if(d06)root.append(d06);
  }else{
    root.append(line("p",t("Operation.depth."+(DEPTH.has(op.depthState)?op.depthState:"unavailable"))));
  }
  return root;
}

export function windowWorkPanel(w,incident){
  if(!w?.length)return null;
  const root=node("details","fsr-detail fsr-window-work"),headline=node("summary","",t("Operation.work",{app:w[0].app.class}));
  root.append(headline,line("p",t("Operation.workNote")));
  for(const s of w){
    const el=node("div","fsr-row");
    el.append(node("b","",s.app.class+" #"+s.app.instance+" · "+s.method+(s.partId?" · "+s.partId:"")),
      node("div","fsr-location",t("Operation.overlap",{ms:s.intersectsMs})+" · "+(s.implementation??t("Operation.implementation"))+" · "+
        (s.operationId&&s.operationId===incident?.operationRef?.id?t("Operation.matched"):t("Operation.independent"))));
    root.append(el);
  }
  if(incident?.windowWorkDropped)root.append(line("p",t("Operation.more",{count:incident.windowWorkDropped})));
  return root;
}
