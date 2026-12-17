import {displayOwner,locale,t} from "./i18n.mjs";
import {canShareDepth06,downloadDepth06Conclusion} from "./depth06-share.mjs";

const n=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const note=(text)=>n("p",text,"fsr-note");
const location=s=>s.file+(s.line==null?"":":"+s.line+(s.column==null?"":":"+s.column));
const name=s=>s?displayOwner(s)+(s.fn?" · "+s.fn:"")+" / "+location(s):t("Deep.noTop");
const time=ms=>new Date(ms).toLocaleTimeString(locale(),{hour12:false});
const sentences=(...parts)=>parts.filter(Boolean).join(locale()==="zh-CN"?"":" ");
const describe=(table,value,fallback)=>Object.hasOwn(table,value)?t(table[value]):fallback?t(fallback):value;
const stage={layout:"Deep.layout",style:"Deep.style"};
const writer={"inline-style":"Deep.inlineStyle",attribute:"Deep.attribute","style-rule":"Deep.styleRule",
  "tree-insertion":"Deep.treeInsertion","tree-removal":"Deep.treeRemoval",class:"Deep.classChange","style-invalidation":"Deep.styleInvalidation"};
const gfx={commit:"Deep.commit","wait-commit":"Deep.waitCommit","raster-task":"Deep.rasterTask",
  "paint-image":"Deep.paintImage","image-decode":"Deep.decodeImage"};
const gpuGap={"no-board-renderer":"Deep.noRenderer","not-webgl2":"Deep.notWebgl2","timer-unsupported":"Deep.timerUnsupported",
  "timer-in-use":"Deep.timerInUse","existing-instrumentation":"Deep.existingInstrumentation","context-lost":"Deep.contextLost",
  hidden:"Deep.hidden",disjoint:"Deep.disjoint","query-unready":"Deep.queryUnready","no-draw":"Deep.noDraw",
  "query-failed":"Deep.queryFailed",cancelled:"Deep.gpuCancelled"};
const edge={property:"Deep.property",context:"Deep.context",element:"Deep.element",internal:"Deep.internal"};
const kind={object:"Deep.object",array:"Deep.array",closure:"Deep.closure",regexp:"Deep.regexp",native:"Deep.native",
  code:"Deep.code",synthetic:"Deep.synthetic",engine:"Deep.engine"};
const asyncCode={await:"await","promise-then":"Promise.then","promise-catch":"Promise.catch","promise-finally":"Promise.finally"};
const asyncKind={"async-function":"Deep.asyncFunction",timer:"Deep.timerTask","post-message":"Deep.message",microtask:"Deep.microtask"};
const errors={busy:"Deep.busy",cancelled:"Deep.cancelled",unavailable:"Deep.noSession","isolation-required":"Deep.isolationRequired",
  "invalid-location":"Deep.invalidLocation","unresolved-location":"Deep.unresolvedLocation","async-timeout":"Deep.asyncTimeout",
  timeout:"Deep.timeout","graph-budget":"Deep.graphBudget","transport-budget":"Deep.transportBudget","memory-preflight":"Deep.memoryPreflight",
  "worker-budget":"Deep.workerBudget","isolate-changed":"Deep.isolateChanged","parse-failed":"Deep.parseFailed","unsupported-format":"Deep.unsupportedFormat"};
function row(root,title,value,...lines){
  const e=n("div",null,"fsr-row"),top=n("div",null,"fsr-row-title");
  top.append(n("b",title));if(value)top.append(n("span",value));
  e.append(top,...lines.filter(Boolean).map(line=>n("div",line,"fsr-location")));root.append(e);
}

function writeLines(writers){
  const groups=new Map();
  for(const w of writers){
    const {site:s,role,count}=w,k=[s.file,s.line,s.fn,role].join("|"),prev=groups.get(k);
    groups.set(k,{site:prev?{...s,column:null}:s,role,count:(prev?.count??0)+count});
  }
  return [...groups.values()].map(w=>t("Deep.write",{site:name(w.site),role:describe(writer,w.role,"Deep.invalidation"),count:w.count}));
}

export function depth06Details(deep){
  const d=deep?.depth06,c=d?.coverage;
  if(!c||!d.messages.length&&!d.layout.length&&!d.graphics.length&&!c.messageHandles&&
    !c.layoutDetailMs&&!c.graphicsDetailMs)return null;
  const root=n("details",null,"fsr-detail fsr-depth06-detail");
  const sections=[d.messages.length||c.messageHandles?t("Deep.messages"):null,d.layout.length||c.layoutDetailMs?t("Deep.layout"):null,
    d.graphics.length||c.graphicsDetailMs?t("Deep.graphics"):null].filter(Boolean);
  root.append(n("summary",t("Deep.supplemental",{sections:sections.join(" / ")})));
  for(const e of d.messages){
    row(root,t("Deep.nativeMessage"),t("Deep.selectedOverlap",{duration:e.overlapMs}),
      t("Deep.sent",{site:name(e.sentBy)}),t("Deep.handler",{execution:e.executedAt?
        t("Deep.handlerSite",{site:name(e.executedAt.site),count:e.executedAt.leafSamples}):t("Deep.noExecution")}),
      t("Deep.messageWait",{duration:e.waitWallMs}));
  }
  if(c.messageHandles>c.linkedMessageHandles)
    root.append(note(t("Deep.unlinkedMessages",{count:c.messageHandles-c.linkedMessageHandles})));
  if(d.messages.length||c.messageHandles)root.append(note(t("Deep.messageLimit")));
  for(const s of d.layout){
    const reads=s.triggeredBy?t("Deep.triggeredBy",{site:name(s.triggeredBy)}):t("Deep.noTrigger");
    const writes=writeLines(s.writers);
    const basis=s.writerBasis==="same-style-pass-and-layout-root"?t("Deep.sameLayoutRoot"):
      s.writerBasis==="node-in-next-style-pass"?t("Deep.nextStylePass"):
      c.layoutDetailMs?t("Deep.noLinkedWriters"):t("Deep.noWriters");
    row(root,describe(stage,s.phase),t("Deep.selectedOverlap",{duration:s.overlapMs}),reads,...writes,basis,
      s.unlinkedWriters?t("Deep.unlinkedWriters",{count:s.unlinkedWriters}):null);
  }
  if(c.layoutDetailMs&&!d.layout.length)root.append(note(t("Deep.noLayout",{duration:c.layoutDetailMs})));
  for(const g of d.graphics)row(root,describe(gfx,g.phase),t("Deep.overlap",{duration:g.overlapUnionMs}),
    t("Deep.graphicsEvents",{thread:g.scope==="renderer-main-thread"?t("Deep.rendererThread"):t("Deep.otherThread"),count:g.events,peak:g.peakMs}));
  for(const p of d.imagePaints){
    const [x,y,w,h]=p.sizePx;
    const original=x&&y?t("Deep.imageOriginal",{width:x,height:y}):t("Deep.imageUnknown");
    const dimensions=original+(w&&h?" → "+t("Deep.imageSize",{width:w,height:h}):"");
    row(root,t("Deep.paintedResource",{type:p.type.toUpperCase()}),t("Deep.overlap",{duration:p.overlapMs}),t("Deep.imagePath",{dimensions}));
  }
  if(c.graphicsDetailMs||d.graphics.length)root.append(note(d.graphics.length?
    t("Deep.graphicsLimit"):t("Deep.noGraphics",{duration:c.graphicsDetailMs})));
  if(c.messagesClipped||c.layoutClipped||c.graphicsClipped)root.append(note(t("Deep.partial")));
  return root;
}

export function depth06GpuDetails(g){
  if(!g)return null;
  const root=n("details",null,"fsr-detail fsr-depth06-gpu");
  root.append(n("summary",g.state==="recorded"?t("Deep.gpuRecorded",{count:g.samples.length}):t("Deep.gpuMissing")));
  if(g.state!=="recorded"){
    root.append(note(describe(gpuGap,g.state,"Deep.gpuUnavailable")));
    return root;
  }
  root.append(note(t("Deep.gpuRange",{start:time(g.fromMs),end:time(g.untilMs)})));
  for(const x of g.samples){
    const a=(x.fromMs-g.fromMs).toFixed(1),b=(x.toMs-g.fromMs).toFixed(1);
    const range=a===b?t("Deep.gpuOneTick",{start:a}):t("Deep.gpuTicks",{start:a,end:b});
    row(root,x.draw+" · "+x.mode,x.gpuElapsedNs.toLocaleString(locale())+" ns",
      t("Deep.gpuSubmit",{range,count:x.count})+(x.instanceCount>1?" × "+t("Deep.gpuInstances",{count:x.instanceCount}):""),
      t("Deep.gpuSite",{site:name(x.submitter)}));
  }
  if(g.unready)root.append(note(t("Deep.gpuUnready",{count:g.unready})));
  root.append(note(t("Deep.gpuLimit")));
  return root;
}

function renderRetained(root,result){
  const base=result.baseline??result,groups=base.groups;
  if(Number.isFinite(base.snapshotBytes)&&base.graph?.nodes>0){
    root.append(note(sentences(t("Deep.firstGraph",{size:(base.snapshotBytes/1048576).toFixed(1),
      nodes:base.graph.nodes.toLocaleString(locale()),edges:base.graph.edges.toLocaleString(locale())}),
      result.baseline&&result.state==="compared"&&t("Deep.secondGraph",{size:(result.snapshotBytes/1048576).toFixed(1)}))));
  }
  root.append(note(t("Deep.located",{count:base.locatedObjects})+
    (base.newWithoutAllocation?t("Deep.unlocated",{count:base.newWithoutAllocation}):"")+t("Deep.shallowSize")));
  if(base.graph?.paths==="budget-limited")root.append(note(t("Deep.pathBudget")));
  if(base.graph?.allocationTree==="budget-limited")root.append(note(t("Deep.allocationBudget")));
  const renderGroup=(parent,g)=>{
    const delta=result.baseline&&result.groups.find(x=>x.cohort===g.cohort),holder=g.holder;
    const steps=holder&&holder.distance<=g.path.length?
      g.path.slice(0,holder.distance).reverse().map(p=>describe(edge,p.edge,"Deep.reference")).join(" → "):null;
    row(parent,t("Deep.retainedGroup",{group:g.cohort,count:g.objects}),(g.shallowBytes/1024).toFixed(1)+" KiB",
      g.allocatedAt?t("Deep.allocatedAt",{site:name(g.allocatedAt)}):t("Deep.noAllocationStack")+
        (g.definedAt?t("Deep.definedAt",{site:name(g.definedAt)}):""),
      holder?t("Deep.holder",{type:describe(kind,holder.type,"Deep.node"),site:name(holder.site)}):
        g.fate==="strong-path"?t("Deep.strongPath"):g.fate==="scope-limited"?t("Deep.scopeLimited"):t("Deep.noStrongPath"),
      steps?t("Deep.steps",{path:steps}):null,
      delta?sentences(t("Deep.comparison",{checked:delta.checked,present:delta.present,absent:delta.absentAfterGC}),
        delta.checked<g.objects&&t("Deep.partialGroup")):null);
  };
  for(const g of groups.slice(0,2))renderGroup(root,g);
  if(groups.length>2){
    const more=n("details",null,"fsr-detail");
    more.append(n("summary",t("Deep.moreGroups",{count:groups.length-2})));
    for(const g of groups.slice(2))renderGroup(more,g);
    root.append(more);
  }
  if(base.groupsClipped||base.groupsOmitted)root.append(note(t("Deep.omittedGroups")));
  if(!result.baseline&&groups.length)root.append(note(t("Deep.releaseHint",{action:t("Deep.compare")})));
}

function renderResult(root,result){
  if(!result)return;
  if(result.state==="captured"||result.state==="compared"){renderRetained(root,result);return}
  if(result.state==="allocation-only"){
    const s=result.sampling;
    root.append(note(t("Deep.allocationOnly",{count:s.sampleCount})));
    for(const x of s.sites.slice(0,4))row(root,name(x.site),t("Deep.allocationSamples",{count:x.sampleCount}));
    return;
  }
  if(result.state==="async-hit"){
    row(root,t("Deep.breakpointHit"),null,t("Deep.hit",{site:name(result.hit)}),
      result.parentAvailable?t("Deep.parentAvailable"):t("Deep.noParent"));
    for(const p of result.parents)row(root,Object.hasOwn(asyncCode,p.kind)?asyncCode[p.kind]:describe(asyncKind,p.kind,"Deep.asyncParent"),null,
      t("Deep.parentTop",{site:name(p.top)}),p.related.length?t("Deep.parentRelated",{chain:p.related.map(name).join(" ← ")}):null,
      p.parentNotInline?t("Deep.parentNotInline"):null);
    return;
  }
  if(result.state==="tracking"||result.state==="recording"||result.state==="cleared")return;
  if(result.state==="snapshot-budget")root.append(note(result.budget?.wireMiB==null?
    t("Deep.snapshotLimit"):t("Deep.snapshotBudget",{limit:result.budget.wireMiB})));
  else root.append(note(describe(errors,result.state,"Deep.noResult")));
  if(result.restartRequired)root.append(note(t("Deep.restart",{action:t("Deep.allocationStart")})));
  if(result.baseline?.groups){
    root.append(note(t("Deep.baselineOnly")));
    renderRetained(root,result.baseline);
  }
}
function button(root,label,mode,enabled,start,args){
  const b=n("button",label);b.type="button";b.dataset.depth06=mode;b.disabled=!enabled;
  b.onclick=()=>start(mode,args?.());root.append(b);return b;
}

export function depth06Progress(deep){
  const d=deep?.diagnostics;
  if(d?.asyncState==="waiting"&&d.asyncUntilMs>0)
    return t("Deep.asyncReady",{time:time(d.asyncUntilMs)});
  if(d?.retentionState==="collecting")return t("Deep.collecting");
  return t("Deep.preparing");
}

export function depth06Controls(deep,{running=false,busy=false,result=null,start,incident}){
  const d=deep?.diagnostics;
  if(!d&&!result)return null;
  const root=n("section",null,"fsr-process fsr-depth06-controls");
  const now=Date.now(),mode=d?.traceMode,upto=result?.state==="recording"?result.untilMs:d?.untilMs;
  const activeBurst=upto>now&&(result?.mode??mode);
  const retentionResult=result?.mode?.startsWith("retention-")&&result.state!=="busy";
  const liveRetentionResult=retentionResult&&["tracking","captured"].includes(result.state)&&result.deadlineMs>now;
  const completedRequest=retentionResult&&result.mode===d?.busy;
  const available=running&&!busy&&!result?.restartRequired&&deep?.state==="sampling"&&(!d?.busy||completedRequest);
  // An authoritative reply can beat the next periodic status poll. Do not
  // keep offering Compare against a finished/cleared retention diagnostic.
  const holding=retentionResult?(liveRetentionResult?result.state:"idle"):d?.retentionState;
  const tier=liveRetentionResult?result.tier??d?.retentionTier:d?.retentionTier;
  const idle=!holding||holding==="idle";
  root.append(n("h3",t("Deep.controlsTitle")));
  const actions=n("div",null,"fsr-trend-tabs");root.append(actions);
  button(actions,t("Deep.captureLayout"),"layout",available&&!activeBurst&&idle,start);
  button(actions,t("Deep.captureGraphics"),"graphics",available&&!activeBurst&&idle,start);
  if(activeBurst)root.append(note(t("Deep.captureUntil",{phase:activeBurst==="layout"?t("Deep.layout"):t("Deep.graphics"),
    time:time(upto),action:t("Panel.latest")})));
  else root.append(note(t("Deep.captureHint")));
  if(d?.retentionAllowed){
    const extra=n("details",null,"fsr-detail fsr-depth06-isolated");
    extra.open=!!result?.mode&&(result.mode.startsWith("retention-")||result.mode==="async-probe")||!idle||busy;
    extra.append(n("summary",t("Deep.isolatedTitle")),note(t("Deep.isolatedHint")));
    const heap=n("div",null,"fsr-trend-tabs");extra.append(heap);
    if(idle)button(heap,t("Deep.track"),"retention-baseline",available&&!activeBurst,start);
    else{
      button(heap,holding==="captured"?t("Deep.compare"):tier==="allocation"?t("Deep.showAllocations"):t("Deep.inspect"),
        "retention-compare",available&&!activeBurst,start);
      button(heap,t("Deep.stopRetention"),"retention-clear",available,start);
    }
    if(holding==="tracking")extra.append(note(t(tier==="allocation"?"Deep.trackingAllocations":"Deep.trackingGraph",
      {time:time(result?.deadlineMs??d?.retentionUntilMs)})));
    else if(holding==="captured")extra.append(note(t("Deep.expires",{time:time(result?.deadlineMs??d?.retentionUntilMs)})));
    const line=n("input"),label=n("label",t("Deep.parentInput")+" ", "fsr-select-label"),hint=n("div",null,"fsr-trend-tabs");
    line.type="text";line.autocomplete="off";line.maxLength=270;line.size=28;line.placeholder=t("Deep.parentPlaceholder");
    const suggestion=incident?.sites?.find(x=>x.leafSamples>=2&&x.site?.line)?.site;
    if(suggestion)line.value=location(suggestion);
    label.append(line);hint.append(label);
    button(hint,t("Deep.waitForHit"),"async-probe",available&&!activeBurst&&idle,start,()=>{
      const m=/^([^:]+):([0-9]+)(?::([0-9]+))?$/.exec(line.value.trim());
      return m?{file:m[1],line:Number(m[2]),...(m[3]?{column:Number(m[3])}:{})}:null;
    });
    extra.append(hint,note(t("Deep.parentHint")));
    root.append(extra);
    if(result?.mode==="async-probe"||result?.mode?.startsWith("retention-")){
      renderResult(extra,result);
      if(canShareDepth06(result)){
        const bar=n("div",null,"fsr-trend-tabs");
        const b=n("button",t("Deep.download"));b.type="button";b.dataset.depth06Share="";
        b.onclick=()=>downloadDepth06Conclusion(result);
        bar.append(b,note(t("Deep.shareHint")));
        extra.append(bar);
      }
    }
  }
  if(busy){
    const progress=note(depth06Progress(deep));
    progress.classList.add("fsr-depth06-progress");progress.setAttribute("role","status");
    root.append(progress);
  }
  else if(result?.mode==="layout"||result?.mode==="graphics")renderResult(root,result);
  return root;
}
