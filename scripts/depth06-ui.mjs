import {displayOwner} from "./contract.mjs";
import {canShareDepth06,downloadDepth06Conclusion} from "./depth06-share.mjs";

const n=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const note=(text)=>n("p",text,"fsr-note");
const location=s=>s.file+(s.line==null?"":":"+s.line+(s.column==null?"":":"+s.column));
const name=s=>s?displayOwner(s)+(s.fn?" · "+s.fn:"")+" / "+location(s):"未取得可定位栈顶";
const time=t=>new Date(t).toLocaleTimeString("zh-CN",{hour12:false});
const stage={layout:"布局",style:"样式重算"};
const writer={"inline-style":"内联样式变更",attribute:"属性变更","style-rule":"样式规则失效",
  "tree-insertion":"节点加入","tree-removal":"节点移除",class:"类名变更","style-invalidation":"样式失效"};
const gfx={commit:"提交合成树","wait-commit":"主线程等合成提交","raster-task":"光栅任务",
  "paint-image":"图像绘制记录","image-decode":"图像解码"};
const gpuGap={"no-board-renderer":"当时没有可用的 PIXI 棋盘渲染器。","not-webgl2":"当前棋盘没有使用 WebGL2。",
  "timer-unsupported":"当前棋盘的 GL 上下文没有可用的 elapsed 计时器。","timer-in-use":"探测到其他计时查询，已让路。",
  "existing-instrumentation":"现有渲染探针或方法已经替换，未叠加计时。","context-lost":"渲染上下文失效或换景，已丢弃这次样本。",
  hidden:"棋盘不在可见状态，已结束本次取证。",disjoint:"驱动报告时钟不连续，已丢弃这次样本。",
  "query-unready":"查询结果未在短窗内可读，没有等待或估算。","no-draw":"短窗没有碰到可抽样的棋盘 draw。",
  "query-failed":"当前 GL 计时查询失败，已移除探针。",cancelled:"这次 GPU 取证已停止。"};
const edge={property:"属性",context:"闭包变量",element:"元素",internal:"引擎引用"};
const kind={object:"对象",array:"数组",closure:"函数",regexp:"正则",native:"原生节点",code:"代码节点",synthetic:"根",engine:"引擎节点"};
const asyncKind={await:"await","promise-then":"Promise.then","promise-catch":"Promise.catch",
  "promise-finally":"Promise.finally","async-function":"异步函数",timer:"定时任务","post-message":"消息",
  microtask:"微任务","engine-async-parent":"V8 异步父栈"};
const errors={busy:"已有深度诊断在运行。",cancelled:"本次诊断已取消。",unavailable:"当前没有可用的棋盘调试会话。",
  "isolation-required":"请用自己管理的隔离深度副本。","invalid-location":"请选择棋盘脚本中的有效源码行。",
  "unresolved-location":"已加载脚本在该行没有可执行位置。选 await / 回调内的实际语句所在行。",
  "async-timeout":"这次没命中所选位置，已撤掉断点。",
  timeout:"在本次时限内未能完成保留图。","graph-budget":"连对象索引都超出分析预算，未取得保留证据。",
  "transport-budget":"快照传输超过收集缓冲限额，已停止。","memory-preflight":"现在的可用内存不足以再取一张图。",
  "worker-budget":"保留图触及隔离解析的内存上限。","isolate-changed":"棋盘 V8 隔离区已变，不能比较对象身份。",
  "parse-failed":"未能解析完整保留图。","unsupported-format":"这一版本的保留图格式未能识别。"};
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
  return [...groups.values()].map(w=>"页面变更："+name(w.site)+"（"+(writer[w.role]??"失效")+" ×"+w.count+"）");
}

export function depth06Details(deep){
  const d=deep?.depth06,c=d?.coverage;
  if(!c||!d.messages.length&&!d.layout.length&&!d.graphics.length&&!c.messageHandles&&
    !c.layoutDetailMs&&!c.graphicsDetailMs)return null;
  const root=n("details",null,"fsr-detail fsr-depth06-detail");
  const sections=[d.messages.length||c.messageHandles?"消息":null,d.layout.length||c.layoutDetailMs?"布局":null,
    d.graphics.length||c.graphicsDetailMs?"图形":null].filter(Boolean);
  root.append(n("summary","深度补证 · "+sections.join(" / ")));
  for(const e of d.messages){
    row(root,"原生消息的发出 → 执行",e.overlapMs+" ms 与所选区间相交",
      "发出："+name(e.sentBy),"执行："+(e.executedAt?name(e.executedAt.site)+"（"+e.executedAt.leafSamples+" 个栈顶样本）":"未取到足够的执行样本"),
      "同一渲染主线程的消息标识匹配；发出到开始处理 "+e.waitWallMs+" ms 是墙钟等待。");
  }
  if(c.messageHandles>c.linkedMessageHandles)
    root.append(note((c.messageHandles-c.linkedMessageHandles)+" 次消息处理缺唯一的同段发出端，未连线。"));
  if(d.messages.length||c.messageHandles)root.append(note("这组标识不覆盖普通 Promise；需要时可在隔离副本取一次 V8 异步父栈。"));
  for(const s of d.layout){
    const reads=s.triggeredBy?"同步触发栈："+name(s.triggeredBy):"引擎运行了此阶段，未取到同步触发栈。";
    const writes=writeLines(s.writers);
    const basis=s.writerBasis==="same-style-pass-and-layout-root"?"同轮样式失效、同布局根；同现的其他写入不归给这段。":
      s.writerBasis==="node-in-next-style-pass"?"直接对上下一次样式重算的失效节点；不是整个阶段的独占耗时。":
      c.layoutDetailMs?"这段未取得可按节点连起的写入。":"尚未取得写入端；可先开布局短窗再复现。";
    row(root,stage[s.phase]??s.phase,s.overlapMs+" ms 与所选区间相交",reads,...writes,basis,
      s.unlinkedWriters?"另有 "+s.unlinkedWriters+" 个失效事件没有通过节点配对。":null);
  }
  if(c.layoutDetailMs&&!d.layout.length)root.append(note("布局短窗覆盖 "+c.layoutDetailMs+" ms；未取到可列出的布局／样式阶段。"));
  for(const g of d.graphics)row(root,gfx[g.phase]??g.phase,g.overlapUnionMs+" ms 相交",
    (g.scope==="renderer-main-thread"?"棋盘渲染主线程":"同渲染进程的另一线程")+" · "+g.events+" 次；最长单次相交 "+g.peakMs+" ms。");
  for(const p of d.imagePaints){
    const [x,y,w,h]=p.sizePx;
    row(root,"绘制资源 · "+p.type.toUpperCase(),p.overlapMs+" ms 相交",
      (x&&y?"原图 "+x+"×"+y+" px":"未取得原图尺寸")+(w&&h?" → 绘制 "+w+"×"+h+" px":"")+"；省略资源路径。");
  }
  if(c.graphicsDetailMs||d.graphics.length)root.append(note(d.graphics.length?
    "这些是 Chromium 的绘制、光栅与提交阶段；跨线程同现不能说明挡住主线程，也不代表显卡执行或已出画。":
    "图形短窗覆盖 "+c.graphicsDetailMs+" ms；未取得与所选时段交叠的图形阶段。"));
  if(c.messagesClipped||c.layoutClipped||c.graphicsClipped)root.append(note("有局部证据截断，不能用缺项排除活动。"));
  return root;
}

export function depth06GpuDetails(g){
  if(!g)return null;
  const root=n("details",null,"fsr-detail fsr-depth06-gpu");
  root.append(n("summary","棋盘 GPU 计时 · "+(g.state==="recorded"?g.samples.length+" 个 WebGL2 draw":"未取得样本")));
  if(g.state!=="recorded"){
    root.append(note(gpuGap[g.state]??"当前短窗没有 GPU 计时证据。"));
    return root;
  }
  root.append(note("在 "+time(g.fromMs)+" 至 "+time(g.untilMs)+" 抽样。每条只包住一个原生 draw；结果为驱动的 GPU 时间，不含排队到 CPU 提交的等待。"));
  for(const x of g.samples){
    const a=(x.fromMs-g.fromMs).toFixed(1),b=(x.toMs-g.fromMs).toFixed(1);
    row(root,x.draw+" · "+x.mode,x.gpuElapsedNs.toLocaleString("zh-CN")+" ns",
      "CPU 提交："+(a===b?"短窗第 "+a+" ms（同一时钟刻度）":"短窗第 "+a+"–"+b+" ms")+" · "+
        x.count+" 个顶点／索引"+(x.instanceCount>1?" × "+x.instanceCount+" 实例":""),
      "提交点："+name(x.submitter));
  }
  if(g.unready)root.append(note(g.unready+" 个查询未及时返回。"));
  root.append(note("同一批次可以包含多个 MOD 的内容；不据此分摊时间、推断整帧长度或出画时刻。"));
  return root;
}

function renderRetained(root,result){
  const base=result.baseline??result,groups=base.groups;
  if(Number.isFinite(base.snapshotBytes)&&base.graph?.nodes>0){
    root.append(note("第一次图 "+(base.snapshotBytes/1048576).toFixed(1)+" MiB · "+base.graph.nodes.toLocaleString("zh-CN")+
      " 个节点 · "+base.graph.edges.toLocaleString("zh-CN")+" 条边。"+(result.baseline&&result.state==="compared"?
        "第二次仅按 ID 比较 "+(result.snapshotBytes/1048576).toFixed(1)+" MiB。":"")));
  }
  root.append(note("V8 保留图有 "+base.locatedObjects+" 个节点可定位分配点"+
    (base.newWithoutAllocation?"，另有 "+base.newWithoutAllocation+" 个新识别节点无分配位置":"")+"。列表大小是浅层之和，不是释放量。"));
  if(base.graph?.paths==="budget-limited")root.append(note("完整强引用图超出工作内存预算；此处只报告对象定义、分配来源及可比较的对象身份。"));
  if(base.graph?.allocationTree==="budget-limited")root.append(note("分配追踪表超过预算；没有把对象定义当作分配位置。"));
  const renderGroup=(parent,g)=>{
    const delta=result.baseline&&result.groups.find(x=>x.cohort===g.cohort),holder=g.holder;
    const steps=holder&&holder.distance<=g.path.length?g.path.slice(0,holder.distance).reverse().map(p=>edge[p.edge]??"引用").join(" → "):null;
    row(parent,"保留组 "+g.cohort+" · "+g.objects+" 个节点",(g.shallowBytes/1024).toFixed(1)+" KiB",
      g.allocatedAt?"分配："+name(g.allocatedAt):"未取得分配栈"+
        (g.definedAt?"；对象定义："+name(g.definedAt):""),
      holder?"持有路径上可定位的"+(kind[holder.type]??"节点")+"定义："+name(holder.site):
        g.fate==="strong-path"?"有强引用路径，未定位持有侧源码。":g.fate==="scope-limited"?"此次未建立完整保留图。":"未证实强引用路径。",
      steps?"从该持有者到目标对象的引用："+steps+"。":null,
      delta?"同一引擎 GC 后核对 "+delta.checked+" 个：仍可见 "+delta.present+"，未出现 "+delta.absentAfterGC+"。"+
        (delta.checked<g.objects?"只比较了本组的部分节点。":""):null);
  };
  for(const g of groups.slice(0,2))renderGroup(root,g);
  if(groups.length>2){
    const more=n("details",null,"fsr-detail");
    more.append(n("summary","另 "+(groups.length-2)+" 组"));
    for(const g of groups.slice(2))renderGroup(more,g);
    root.append(more);
  }
  if(base.groupsClipped||base.groupsOmitted)root.append(note("仍有未展示的保留组。"));
  if(!result.baseline&&groups.length)root.append(note("现在按原操作释放引用，等界面回到同状态，再点「比较释放后」。路径说明存在这条引用，不判断唯一持有者。"));
}

function renderResult(root,result){
  if(!result)return;
  if(result.state==="captured"||result.state==="compared"){renderRetained(root,result);return}
  if(result.state==="allocation-only"){
    const s=result.sampling;
    root.append(note("可用内存不足以收集引用图，已改为 V8 分配抽样。共 "+s.sampleCount+" 个样本，不定位持有者。"));
    for(const x of s.sites.slice(0,4))row(root,name(x.site),x.sampleCount+" 个分配样本");
    return;
  }
  if(result.state==="async-hit"){
    row(root,"断点已命中并恢复",null,"命中："+name(result.hit),
      result.parentAvailable?"两端来自同次 V8 暂停快照；本次不计耗时。":
        "这次命中没有可读取的异步父栈，不借用附近操作。");
    for(const p of result.parents)row(root,asyncKind[p.kind]??"V8 异步父栈",null,
      "父栈顶："+name(p.top),p.related.length?"同父栈："+p.related.map(name).join(" ← "):null,
      p.parentNotInline?"更远父链未随这次命中返回。":null);
    return;
  }
  if(result.state==="tracking"||result.state==="recording"||result.state==="cleared")return;
  root.append(note(result.state==="snapshot-budget"?"单张保留图超过 "+(result.budget?.wireMiB??"本次")+" MiB 的传输预算。":
    errors[result.state]??"未取得这次诊断结果。"));
  if(result.restartRequired)root.append(note("深度会话已结束。重新开关本客户端实时监测后，可先用「采 5 秒分配样本」缩小范围。"));
  if(result.baseline?.groups){
    root.append(note("下面仍是第一次取到的结果；未确认释放后的对象状态。"));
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
    return "断点已就绪；现在复现，等待至 "+time(d.asyncUntilMs)+"，命中即恢复。";
  if(d?.retentionState==="collecting")return "正在收集并解析保留图；完成前不要切换场景。";
  return "正在准备或读取这次补证…";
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
  root.append(n("h3","复现一次，补齐深度证据"));
  const actions=n("div",null,"fsr-trend-tabs");root.append(actions);
  button(actions,"开 5 秒布局短窗","layout",available&&!activeBurst&&idle,start);
  button(actions,"开 5 秒图形短窗","graphics",available&&!activeBurst&&idle,start);
  if(activeBurst)root.append(note((activeBurst==="layout"?"布局":"图形")+"短窗已开启至 "+time(upto)+"。现在复现，结束后点「读取最新记录」。"));
  else root.append(note("布局查谁写、谁同步触发重排；图形查提交等待、光栅和图像。短窗额外收集引擎事件。"));
  if(d?.retentionAllowed){
    const extra=n("details",null,"fsr-detail fsr-depth06-isolated");
    extra.open=!!result?.mode&&(result.mode.startsWith("retention-")||result.mode==="async-probe")||!idle||busy;
    extra.append(n("summary","隔离补查 · JS 保留 / 异步父栈"),
      note("这两项会暂停滚动深度采样；保留快照会主动回收并阻塞一会儿。只用来验证对象或调用关系，不用于量卡顿。"));
    const heap=n("div",null,"fsr-trend-tabs");extra.append(heap);
    if(idle)button(heap,"开始跟踪 JS 分配","retention-baseline",available&&!activeBurst,start);
    else{
      button(heap,holding==="captured"?"比较释放后":tier==="allocation"?"查看分配来源":"检查当前保留",
        "retention-compare",available&&!activeBurst,start);
      button(heap,"结束保留验证","retention-clear",available,start);
    }
    if(holding==="tracking")extra.append(note(tier==="allocation"?
      "可用内存不足以取保留图；已开始分配抽样。请在 "+time(result?.deadlineMs??d?.retentionUntilMs)+" 前复现，再查看分配来源。":
      "已开始跟踪新分配。请在 "+time(result?.deadlineMs??d?.retentionUntilMs)+" 前复现，再检查当前保留。"));
    else if(holding==="captured")extra.append(note("这组对象身份只留在本机内存，"+time(result?.deadlineMs??d?.retentionUntilMs)+" 后过期。"));
    const line=n("input"),label=n("label","一次性异步父栈 ", "fsr-select-label"),hint=n("div",null,"fsr-trend-tabs");
    line.type="text";line.autocomplete="off";line.maxLength=270;line.placeholder="文件相对路径:行[:列]";
    const suggestion=incident?.sites?.find(x=>x.leafSamples>=2&&x.site?.line)?.site;
    if(suggestion)line.value=location(suggestion);
    label.append(line);hint.append(label);
    button(hint,"等这行命中一次","async-probe",available&&!activeBurst&&idle,start,()=>{
      const m=/^([^:]+):([0-9]+)(?::([0-9]+))?$/.exec(line.value.trim());
      return m?{file:m[1],line:Number(m[2]),...(m[3]?{column:Number(m[3])}:{})}:null;
    });
    extra.append(hint,note("填 await 之后或 Promise 回调中的实际语句行；命中会立即恢复，最多等待 15 秒。"));
    root.append(extra);
    if(result?.mode==="async-probe"||result?.mode?.startsWith("retention-")){
      renderResult(extra,result);
      if(canShareDepth06(result)){
        const bar=n("div",null,"fsr-trend-tabs");
        const b=n("button","下载脱敏结论 JSON");b.type="button";b.dataset.depth06Share="";
        b.onclick=()=>downloadDepth06Conclusion(result);
        bar.append(b,note("只分享脚本位置、计数和结论；常规日志不会附上这一份。"));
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
