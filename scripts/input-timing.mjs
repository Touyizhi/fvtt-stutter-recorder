import {r1} from "./contract.mjs";

// Targets are never serialized. Event identity, unlike "last click", survives an awaited opener.
export function inputTimeline({publish=()=>{}}={}){
  let rows=[],byEvent=new WeakMap(),seq=0;
  function capture(e,t,board=false){
    const right=e.type==="pointerdown"&&e.button===2;
    if(!e.isTrusted||(e.button!==0&&!right)||(e.type==="pointerdown"&&e.isPrimary===false)||!Number.isFinite(e.timeStamp)
      ||e.timeStamp<0||e.timeStamp>t+1||(e.type==="click"&&e.detail===0))return;
    if(e.type!=="pointerdown"&&e.type!=="click")return;
    let g=e.type==="click"?rows.findLast(x=>x.button===e.button):null;
    if(e.type==="pointerdown"||!g||g.click||g.pointer!==e.pointerId){
      rows.push(g={n:++seq,button:e.button,board,pointer:e.pointerId,boundaries:[]});if(rows.length>40)rows.shift();
    }
    g[e.type]={start:e.timeStamp,capture:t,native:null};byEvent.set(e,g);
    if(right&&board)update(g);
  }
  function timing(e){
    if(e.name!=="pointerdown"&&e.name!=="click")return;
    const matches=rows.filter(g=>Math.abs((g[e.name]?.start??-Infinity)-e.startTime)<0.51);
    if(matches.length!==1||!Number.isFinite(e.processingStart)||e.processingStart<e.startTime)return;
    matches[0][e.name].native={start:e.startTime,dispatch:e.processingStart};
    if(e.name==="pointerdown")update(matches[0]);
  }
  function match(e,t){
    const native=e?.originalEvent??e,exact=native&&byEvent.get(native);
    if(exact?.button===0)return {gesture:exact,link:"event",trigger:native.type};
    const candidates=rows.filter(g=>{const dt=t-(g.click??g.pointerdown).capture;return g.button===0&&dt>=0&&dt<=800});
    return candidates.length===1?{gesture:candidates[0],link:"time-only"}:{gesture:null,link:candidates.length?"ambiguous":"none"};
  }
  function near(a,b){
    return rows.flatMap(g=>["pointerdown","click"].flatMap(k=>{
      const x=g[k];return x&&x.start<=b+1&&x.capture>=a-1?[{event:k,...(g.button===2?{button:"right"}:{}),...eventTime(x)}]:[];
    })).slice(-6);
  }
  function describe(g){
    if(!g.board||!g.pointerdown||g.button!==2&&!g.boundaries.some(s=>s.control===true))return null;
    return {n:g.n,kind:g.button===2?"right-click":"selection",association:g.boundaries.length?"event":"input-only",
      input:eventTime(g.pointerdown),captureMs:r1(g.pointerdown.capture),boundaries:g.boundaries.slice()};
  }
  function update(g){const r=describe(g);if(r)publish(r)}
  function exactBoard(event){
    const n=event?.nativeEvent;
    if(n?.type!=="pointerdown"||!n.isTrusted||!n.eventPhase)return null;
    const g=byEvent.get(n);
    return g?.board&&g.pointerdown&&rows.includes(g)?g:null;
  }
  return {capture,timing,match,near,exactBoard,boundary(g,row){if(g.boundaries.length<4){g.boundaries.push(row);update(g)}},
    actions(a,b){return rows.flatMap(g=>{
      const r=describe(g);return r&&r.input.startMs<=b+1&&Math.max(r.captureMs,...r.boundaries.map(s=>s.toMs))>=a-1?[r]:[];
    }).slice(-6)},clear(){rows=[];byEvent=new WeakMap()}};
}
export function eventTime(x){
  if(!x)return null;
  const n=x.native;
  return {startMs:r1(n?.start??x.start),processingStartMs:n?r1(n.dispatch):null,
    queueMs:n?r1(n.dispatch-n.start):null,captureUpperMs:r1(Math.max(0,x.capture-x.start))};
}
