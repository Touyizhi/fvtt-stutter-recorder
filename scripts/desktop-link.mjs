const roles=new Set(["main","board","gpu","reader"]);
const number=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:null;
export const desktopBridge=()=>globalThis.fvttStutterHost?.version===1?globalThis.fvttStutterHost:null;

export function watchDesktop({bridge=desktopBridge(),run,now,save,saveEvent=()=>{},publish,
  requests=()=>[],saveEvidence=()=>{},saveStartup=()=>{}}){
  let state=bridge?"waiting":"unavailable", periodMs=null, after=0, missed=0, lastSampleAtMs=null,
    timer=0, pending=null, sent=false, live=true, lastPull=-Infinity, startedAtMs=null,focusAfter=0,hostFocusMissed=0;
  const windowFocus=bridge?.windowFocus===true;
  const opted=bridge?.deep===true;
  let deep=opted?{mode:"deep",state:"waiting"}:{mode:bridge?"light":"unavailable",state:bridge?"light":"unavailable"};
  function status(){return {state,periodMs,hostMissed:missed,lastSampleAtMs,startedAtMs,windowFocus,hostFocusMissed,deep}}
  function set(next){if(state!==next){state=next;publish(status())}}
  function consume(batch,cutoff=Infinity){
    if(!Array.isArray(batch?.rows))return false;
    periodMs=number(batch.periodMs);missed+=number(batch.missed)??0;
    for(const x of batch.rows.slice(-120)){
      if(!Number.isSafeInteger(x?.seq)||x.seq<=after)continue;
      after=x.seq;
      const stamp=number(x.sampledAtMs);
      if(stamp==null||stamp>cutoff||stamp<startedAtMs-2||!Array.isArray(x.processes))continue;
      lastSampleAtMs=stamp;
      const processes=x.processes.slice(0,4).filter(p=>roles.has(p?.role)&&Number.isSafeInteger(p.pid)&&p.pid>0).map(p=>({
        role:p.role,pid:p.pid,createdAtMs:number(p.createdAtMs),cpuCorePct:number(p.cpuCorePct),
        workingSetKiB:number(p.workingSetKiB),privateKiB:number(p.privateKiB)}));
      save({id:run+".d"+x.seq,run,seq:x.seq,sampledAtMs:stamp,cpuFromMs:number(x.cpuFromMs),processes});
    }
    if(windowFocus&&Array.isArray(batch.windowEvents)){
      const loss=number(batch.focusMissed)??0;hostFocusMissed+=loss;let first=true;
      for(const x of batch.windowEvents.slice(-48)){
        if(!Number.isSafeInteger(x?.seq)||x.seq<=focusAfter)continue;
        focusAfter=x.seq;
        const at=number(x.atMs);
        if(at==null||at>cutoff||at<startedAtMs-2||!["host-window-focus","host-window-blur"].includes(x.kind))continue;
        saveEvent({id:run+".w"+x.seq,run,kind:x.kind,fromMs:at,toMs:at,...(first&&loss?{bufferGapBefore:true}:{})});first=false;
      }
    }
    if(opted&&batch.deep?.mode==="deep"){
      deep=batch.deep;
      for(const row of (batch.deepEvidence??[]).slice(0,10))
        if(row.toMs<=cutoff)saveEvidence(row);
    }
    if(batch.startup)saveStartup(batch.startup);
    return true;
  }
  function request(fn){
    lastPull=now();
    pending=Promise.resolve().then(()=>live?fn():null).then(b=>{
      if(!live)return;
      if(!consume(b)||b.state!=="sampling"){set("interrupted");return}
      if(state==="sampling")publish(status());else set("sampling");
    }).catch(()=>{if(live)set("interrupted")}).finally(()=>{pending=null});
    return pending;
  }
  function pull(){
    if(!live||!sent)return;
    return pending??(now()-lastPull>=750?request(()=>bridge.read(run,after,focusAfter,opted?requests():undefined)):undefined);
  }
  function begin(isGM){
    if(!bridge||sent||!live)return;
    if(!isGM){offStartup();set("gm-only");return}
    sent=true;startedAtMs=now();set("connecting");
    request(()=>bridge.start(run));
    timer=setInterval(()=>{void pull()},1500);
  }
  function offStartup(){try{void Promise.resolve(bridge?.startupOff?.()).catch(()=>{})}catch{}}
  function stop(cutoff){
    if(!live)return;
    live=false;clearInterval(timer);offStartup();
    if(!sent){if(bridge)set("stopped");return}
    set("stopping");
    const deadline=setTimeout(()=>set("stop-unconfirmed"),3500);
    return (async()=>{
      try{
        const b=await bridge.stop(run,after,focusAfter,opted?requests():undefined);
        if(!consume(b,cutoff)||b.state!=="stopped"){set("stop-unconfirmed");return}
        set("stopped");
      }catch{set("stop-unconfirmed")}finally{clearTimeout(deadline)}
    })();
  }
  publish(status());
  async function allocation(){
    if(!opted||!live||deep.state!=="sampling")return {state:"unavailable"};
    try{const r=await bridge.allocations(run);return live?r:{state:"cancelled"}}
    catch{return {state:"unavailable"}}
  }
  async function diagnostic(mode,location){
    if(!opted||!live||deep.state!=="sampling"||typeof bridge?.depth06!=="function")return {state:"unavailable",mode};
    try{const r=await bridge.depth06(run,mode,location);return live?r:{state:"cancelled",mode}}
    catch{return {state:"unavailable",mode}}
  }
  return {status,begin,pull,stop,allocation,diagnostic,deepEnabled:opted,watchesFocus:()=>windowFocus&&sent&&live,
    awaiting:t=>["connecting","sampling"].includes(state)&&(lastSampleAtMs??0)<t};
}
