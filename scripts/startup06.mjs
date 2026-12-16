// A pinned comparison for one navigation, not an extension of the 20 slow
// frames. Different monitoring runs or a later reload cannot fill this row.
export const STARTUP06_BYTES=32*1024;
const kinds=new Set(["board-selected","board-pointer-handled","hud-command-applied"]);
const time=(x)=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
const uuid=x=>typeof x==="string"&&/^[0-9a-f-]{36}$/.test(x);
const limited=(x,n)=>Array.isArray(x)&&x.length<=n;

export function validStartup06(x){
  return x?.version===1&&uuid(x.id)&&uuid(x.bootId)&&time(x.navigationAtMs)&&time(x.hostNavigationAtMs)&&
    ["owned-replica","client-only"].includes(x.source)&&x.page&&time(x.page.preloadMs)&&
    x.page.marks&&typeof x.page.marks==="object"&&x.page.timing&&typeof x.page.timing==="object"&&
    limited(x.page.stages,32)&&limited(x.page.frames,6)&&
    (!x.join||x.join.source==="join-renderer"&&limited(x.join.submitsAtMs,12)&&x.join.submitsAtMs.every(time))&&
    (!x.native||x.native.source==="replica-native"&&limited(x.native.stages,40)&&limited(x.native.vends,6)&&
      limited(x.native.auths,6)&&limited(x.native.documents,6))&&
    (!x.deep||limited(x.deep.intervals,4))&&(!x.local||limited(x.local.stages,6))&&
    (!x.interaction||kinds.has(x.interaction.kind)&&time(x.interaction.fromMs)&&time(x.interaction.toMs)&&
      x.interaction.fromMs<=x.interaction.toMs);
}

export function makeStartup06({origin,publish}){
  let host=null,local=null,input=null,stopAt=Infinity,lastAux="",lastHost=null;
  globalThis.fvttStutterHost?.startupAttached?.();
  function flush(){
    if(!host)return;
    const since=host.page.marks["ready-dispatch-returned"]??local?.throughMs;
    const interaction=time(since)&&input?.fromMs>=since&&origin+input.toMs<=stopAt?input:null;
    const data={...host,...(local?{local}:{}),...(interaction?{interaction}:{})};
    const aux=JSON.stringify([local,interaction]);
    if(!validStartup06(data)||aux===lastAux&&lastHost===host)return;
    lastHost=host;lastAux=aux;publish(data);
  }
  return {
    receive(value){
      // Chrome's clocks are compared on this exact document, not rounded to a
      // join second. A previous renderer or restarted desktop cannot match.
      if(!validStartup06(value)||Math.abs(value.navigationAtMs-origin)>0.11||
        host&&value.id!==host.id)return;
      host=value;flush();
    },
    worldLoad(row){
      if(Math.abs(row?.navigationAtMs-origin)>0.11||!time(row?.attachedMs))return;
      local={attachedMs:row.attachedMs,readyMs:row.milestones?.ready??null,throughMs:row.throughMs??null,
        state:row.state,stages:(row.stages??[]).slice(0,6)};
      flush();
    },
    interaction({kind,fromMs,toMs}={}){
      if(input||!kinds.has(kind)||!time(fromMs)||!time(toMs)||toMs<fromMs||origin+toMs>stopAt)return;
      const ready=host?.page.marks["ready-dispatch-returned"]??local?.throughMs;
      if(!time(ready)||fromMs<ready)return;
      input={kind,fromMs,toMs};flush();
    },
    stop(cutoff){if(time(cutoff))stopAt=Math.min(stopAt,cutoff);flush()}
  };
}
