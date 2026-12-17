import {overlap,r1,Ring} from "./contract.mjs";

export const OPERATION_LIMIT=14,OPERATION_BYTES=48*1024;
export const OPERATION_LABELS={"sheet-open":"打开人物卡","token-hud":"棋盘右键","token-select":"选棋"};
const WEIGHT=new TextEncoder();
export const operationBytes=row=>WEIGHT.encode(JSON.stringify(row)).byteLength;
export const validOperation=row=>typeof row?.id==="string"&&Object.hasOwn(OPERATION_LABELS,row.kind)&&
  typeof row.at==="string"&&Number.isFinite(row.fromMs)&&Number.isFinite(row.navigationAtMs)&&
  Array.isArray(row.stages)&&row.stages.length<=20&&Array.isArray(row.commands)&&row.commands.length<=4;

const appStep={_createComponent:"创建人物卡组件",_renderHTML:"生成窗口内容",_prepareContext:"准备窗口数据",
  _replaceHTML:"替换窗口内容",_syncPartState:"恢复部件状态",_renderFrame:"创建窗口框架",_onRender:"运行窗口渲染回调",
  _insertElement:"挂入窗口",_updatePosition:"更新窗口位置",_configureRenderOptions:"准备渲染选项"};
// Use the same measured stage and parent for the v1 record and localized views.
export function sheetStages(row){
  const measured=row.stages.filter(x=>x.ms>=2),component=measured.find(x=>x.method==="_createComponent"),
    major=measured.toSorted((a,b)=>b.ms-a.ms)[0],selected=component&&component.ms>=(major?.ms??0)*.45?component:major;
  if(!selected)return {};
  const parent=selected.parentId!=null&&row.stages.find(p=>p.id===selected.parentId&&p.app?.instance===selected.app?.instance);
  const nested=parent&&parent.ms>=selected.ms&&parent.fromMs<=selected.fromMs&&parent.toMs>=selected.toMs;
  return {selected,parent:nested?parent:null};
}
export function summarizeOperation(row){
  const native=row.inputBoundary?.syncMs;
  if(row.kind==="sheet-open"){
    const {selected,parent}=sheetStages(row);
    if(!selected)return null;
    const text=s=>(appStep[s.method]??s.method)+"同步 "+s.ms+" ms";
    const settlement=s=>s.settledByMs!=null&&s.settledByMs>s.toMs?
      "，从该阶段开始到 Promise "+(s.return==="rejected"?"拒绝":"完成")+" "+r1(s.settledByMs-s.fromMs)+" ms（含等待）":"";
    if(parent)
      return text(selected)+"；包含它的"+text(parent)+settlement(parent)+"。";
    return text(selected)+settlement(selected)+"。";
  }
  if(row.kind==="token-hud"){
    const c=row.commands.findLast(x=>x.result==="created"||x.result==="deleted");
    const parts=[native!=null?"棋盘右键同步 "+native+" ms":null,
      row.hittableByMs!=null?"状态按钮最迟 "+r1(row.hittableByMs-row.fromMs)+" ms 可命中":null,
      c?"已确认该棋子"+(c.result==="created"?"加上":"移除")+"状态":null].filter(Boolean);
    return parts.length?parts.join("；")+"。":null;
  }
  return native!=null?"同一次选棋同步 "+native+" ms。":null;
}

// One page monitoring session. Runtime objects stay in the adapter WeakMaps;
// the journal holds only bounded scalars, static code sites, and local ordinals.
export function watchOperations({origin,now=()=>performance.now(),save,deepEnabled=false,interaction=()=>{}}){
  let on=true,serial=0,targetSerial=0;
  const rows=new Map(), targets=new WeakMap(), appWork=new Ring(192), sought=new Map();
  const clock=t=>Math.round(origin+t);
  function target(object){
    if(!object)return null;
    let n=targets.get(object);if(!n){n=++targetSerial;targets.set(object,n)}
    return {kind:"token",ordinal:n};
  }
  function begin(kind,{from=now(),request=now(),association="request",subject=null,app=null,caller=[],input=null}={}){
    if(!on)return null;
    const row={id:"op."+Math.round(origin).toString(36)+"."+(++serial).toString(36),kind,navigationAtMs:origin,
      at:new Date(origin+from).toISOString(),fromMs:r1(from),requestMs:r1(request),toMs:null,association,subject,app,caller,
      input,stages:[],commands:[],terminal:"observing",hittableByMs:null,mountedByMs:null,probeMs:null,stageDrops:0,
      depthState:deepEnabled?"pending":"unavailable"};
    rows.set(row.id,row);
    if(rows.size>OPERATION_LIMIT){const id=rows.keys().next().value;rows.delete(id);sought.delete(id)}
    return row;
  }
  function keep(row){
    if(rows.get(row?.id)!==row)return;
    save(structuredClone({...row,summary:summarizeOperation(row)}));
  }
  function finish(row,state,t=now()){
    if(rows.get(row?.id)!==row||row.toMs!=null)return;
    row.terminal=state;row.toMs=r1(Math.max(row.fromMs,t));row.wallMs=r1(row.toMs-row.fromMs);
    if(deepEnabled){
      if(clock(row.toMs)>clock(row.fromMs))queueEvidence(row);
      else row.depthState="too-short";
    }
    keep(row);
  }
  function queueEvidence(row){
    sought.set(row.id,row);
    if(sought.size>10){const [id,old]=sought.entries().next().value;sought.delete(id);update(old,{depthState:"capacity"})}
  }
  function addStage(row,stage){
    if(!row||rows.get(row.id)!==row)return;
    if(row.stages.length<20)row.stages.push(stage);else row.stageDrops++;
  }
  function update(row,fields){if(rows.get(row?.id)===row){Object.assign(row,fields);if(row.toMs!=null)keep(row)}}
  function command(row,click,t=now()){
    if(!on||rows.get(row?.id)!==row)return null;
    if(row.commands.length>=4){row.commandDrops=(row.commandDrops??0)+1;return null}
    const cmd={clickMs:r1(click),observedMs:r1(t),submitMs:null,resultMs:null,syncMs:null,activeBefore:null,activeAfter:null,result:"observed-click"};
    row.commands.push(cmd);keep(row);return cmd;
  }
  function stage(row,stage){
    if(!on)return;
    if(stage.ms>=2)appWork.push({...stage,t:stage.fromMs,end:stage.toMs,operationId:row?.id??null});
    addStage(row,stage);
  }
  function spans(a,b){return appWork.values().filter(s=>overlap(a,b,s.fromMs,s.toMs)>0)}
  function near(a,b){
    return [...rows.values()].filter(r=>overlap(a,b,r.fromMs,r.toMs??Math.max(now(),r.requestMs))>0);
  }
  function requests(){
    const t=now();
    for(const [id,r] of sought)if(t-r.toMs>11000){sought.delete(id);update(r,{depthState:"not-flushed"})}
    return [...sought.values()].reverse().map(r=>({id:r.id,fromMs:clock(r.fromMs),toMs:clock(r.toMs)}));
  }
  function accept(evidence){
    const r=sought.get(evidence?.id);
    if(!r||evidence.fromMs!==clock(r.fromMs)||evidence.toMs!==clock(r.toMs))return;
    // A partial reply can refire while its trace segment is still active.
    if(evidence.pending)return;
    sought.delete(r.id);
    if(rows.get(r.id)===r){r.deep=evidence;r.depthState=evidence.state??"not-flushed";keep(r)}
  }
  function inputReady(input){
    for(const r of rows.values())if(r.input?.n===input.n&&r.input.processingStartMs!==input.input.processingStartMs){
      r.input={...input.input,n:input.n};if(r.toMs!=null)keep(r);
    }
  }
  function clear(){rows.clear();sought.clear();appWork.reset()}
  return {begin,target,finish,keep,stage,update,command,spans,near,requests,accept,inputReady,clear,
    has:r=>rows.get(r?.id)===r,active:()=>on,
    interacted:(kind,a,b)=>interaction({kind,fromMs:r1(a),toMs:r1(b)}),
    closeEvidence(){for(const r of sought.values())update(r,{depthState:"not-flushed"});sought.clear()},
    stop(){if(!on)return;for(const r of rows.values())finish(r,"monitor-stopped");on=false},
    interrupt(){for(const r of rows.values())finish(r,"page-hidden")}};
}

// Read one independently observed stage boundary. Durations are not additive
// for nested methods, and a time overlap cannot attach a caller.
export function attachOperationEvidence(row,windows,near){
  const candidates=windows.slice().sort((a,b)=>overlap(b.fromMs,b.toMs,row.startMs,row.endMs)-
    overlap(a.fromMs,a.toMs,row.startMs,row.endMs));
  const windowWork=candidates.slice(0,8).map(({t,end,...s})=>({...s,
    intersectsMs:r1(overlap(row.startMs,row.endMs,t,end))}));
  const matches=near.filter(op=>{
    if(op.kind==="token-hud"||op.kind==="token-select")return Number.isSafeInteger(op.input?.n)&&
      row.inputActions?.some(a=>a.n===op.input.n&&a.association==="event");
    // Exact request/stage binding is evidence for the operation's presence,
    // independent of how large the merged slow incident later became.
    const bound=candidates.find(s=>s.operationId===op.id&&overlap(s.fromMs,s.toMs,row.startMs,row.endMs)>=2);
    return !!bound;
  });
  const distinct=[...new Set(matches.map(r=>r.id))];
  const r={...row,...(windowWork.length?{windowWork,windowWorkDropped:Math.max(0,candidates.length-8)}:{})};
  if(distinct.length===1){
    const op=matches[0];r.operationRef={id:op.id,kind:op.kind,association:op.association};
    if(r.operation!==OPERATION_LABELS[op.kind]&&r.operation!=="操作未知"&&!row.inputActions?.some(a=>a.association==="event"))
      r.nearbyOperation=r.operation;
    r.operation=OPERATION_LABELS[op.kind];
  }else if(distinct.length>1){
    r.operationLinks="multiple-direct-windows";r.operation="同一慢段内多项操作";
    r.operationRefs=matches.map(op=>({id:op.id,kind:op.kind,association:op.association}));
  }
  const sheet=r.operationRef?.kind==="sheet-open";
  const app=windowWork.find(w=>w.intersectsMs>=Math.max(8,row.durationMs*.12)&&(!sheet||w.operationId===r.operationRef.id));
  if(app&&(sheet||row.level!=="直接证据")&&row.deepConclusion!=="engine-phase"&&row.deepConclusion!=="sampled-execution"){
    r.level="直接证据";
    r.summary=app.app.class+" · "+app.method+" 同步边界与停顿相交 "+app.intersectsMs+
      " ms（含下游；不是该窗口独占 CPU）。";
  }
  return r;
}
