import {boundedText,functionName,overlap,r1} from "./contract.mjs";

export const COMBAT_COMMAND06_LIMIT=8;
const MOD="low-level-special-arts", PAID="lowLevelBushiRelease", LEDGER=["flags",MOD,"bushi"];
const PHASES=["windup","rolled","done"];
const STATES=["windup","rolled","settling","done","incomplete"];
const ENDS=["done","done-partial","monitor-stopped","page-hidden","combat-ended","release-replaced","observation-timeout","capacity"];
const AFTER=["pending","captured","truncated","unavailable"];
const WINDOW_KINDS=["actor-sheet","combat-tracker","chat","token-hud"];
const WINDOW_LIMIT=6, TARGET_LIMIT=16, WATCH_LIMIT_MS=30000, AFTER_MS=2000;
const PART=/^[a-zA-Z][a-zA-Z0-9_.-]{0,59}$/;
const key=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(v);
const record=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const finite=v=>Number.isFinite(v)&&v>=0;
const stamp=v=>v===null||finite(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const plus=v=>count(v)&&v>0;
const exact=(v,keys)=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const label=v=>typeof v==="string"&&functionName(v)===v;
let serial=0;

// Foundry v13 passes a committed diff, usually nested. Tests and extensions
// may use dotted updates; only find the fields owned by the ledger contract.
function at(object,path,offset=0){
  if(offset===path.length)return object;
  if(!record(object))return;
  for(let end=path.length;end>offset;end--){
    const part=path.slice(offset,end).join(".");
    if(Object.hasOwn(object,part))return at(object[part],path,end);
  }
}
function releasePatches(changes){
  const sources=new Set();
  function scan(value,path){
    if(!record(value))return;
    for(const [field,nextValue] of Object.entries(value)){
      const next=path.concat(field.split("."));
      if(!LEDGER.every((k,i)=>i>=next.length||next[i]===k))continue;
      if(next.length>3&&!key(next[3]))continue;
      if(next.length<=4)scan(nextValue,next);
      else if(next[4]==="release"&&(next.length===5||next[5]==="phase"))sources.add(next[3]);
    }
  }
  scan(changes,[]);
  return sources;
}
function lockedTargets(entries){
  if(!Array.isArray(entries)||!entries.length)return null;
  const targets=new Map();
  for(const entry of entries){
    const {id,actorUuid}=entry??{};
    if(!key(id)||typeof actorUuid!=="string"||!actorUuid.length||actorUuid.length>256||targets.has(id))return null;
    targets.set(id,{actor:actorUuid,ordinal:targets.size+1,midiMs:null,receiptMs:null,hpWrite:null});
  }
  return targets;
}
function rolledTargets(entries,targets){
  if(!Array.isArray(entries))return null;
  const ids=new Set();
  for(const entry of entries){
    if(!targets.has(entry?.id)||ids.has(entry.id)||!Number.isFinite(entry.amount)||typeof entry.roll!=="string")return null;
    ids.add(entry.id);
  }
  return ids;
}

function cleanWindow(s){
  const a=s?.app;
  if(!WINDOW_KINDS.includes(a?.kind)||!label(a.class)||!plus(a.instance)||!plus(s.id)||!label(s.method)||
    !finite(s.fromMs)||!finite(s.toMs)||s.toMs<=s.fromMs)return null;
  return {app:{kind:a.kind,class:a.class,instance:a.instance},id:s.id,parentId:plus(s.parentId)?s.parentId:null,
    method:s.method,implementation:label(s.implementation)?s.implementation:null,
    partId:boundedText(s.partId,PART,60),fromMs:s.fromMs,toMs:s.toMs,ms:r1(s.toMs-s.fromMs)};
}

export function splitCombatWindowWork06(spans,fromMs,throughMs,finishMs=null){
  const windows=new Map();
  for(const s of spans){
    const w=cleanWindow(s);
    if(w&&overlap(fromMs,throughMs,w.fromMs,w.toMs)>0)windows.set(w.app.kind+":"+w.app.instance+":"+w.id,w);
  }
  function slice(a,b){
    const hits=[...windows.values()].map(s=>({...s,overlapMs:r1(overlap(a,b,s.fromMs,s.toMs))}))
      .filter(s=>s.overlapMs>0).sort((x,y)=>y.overlapMs-x.overlapMs||x.fromMs-y.fromMs);
    return [hits.slice(0,WINDOW_LIMIT),Math.max(0,hits.length-WINDOW_LIMIT)];
  }
  const cut=finishMs??throughMs,[before,moreBefore]=slice(fromMs,cut),[after,moreAfter]=slice(cut,throughMs);
  return {relation:"time-overlap",throughMs,before,after,moreBefore,moreAfter};
}

const validWindow=w=>exact(w,["app","id","parentId","method","implementation","partId","fromMs","toMs","ms","overlapMs"])&&
  exact(w.app,["kind","class","instance"])&&WINDOW_KINDS.includes(w.app.kind)&&label(w.app.class)&&plus(w.app.instance)&&
  plus(w.id)&&(w.parentId===null||plus(w.parentId))&&label(w.method)&&(w.implementation===null||label(w.implementation))&&
  (w.partId===null||boundedText(w.partId,PART,60)===w.partId)&&finite(w.fromMs)&&finite(w.toMs)&&w.toMs>w.fromMs&&
  finite(w.ms)&&finite(w.overlapMs)&&w.overlapMs>0&&w.overlapMs<=w.ms;
const validTarget=t=>exact(t,["ordinal","midiMs","receiptMs","hpWrite"])&&plus(t.ordinal)&&stamp(t.midiMs)&&stamp(t.receiptMs)&&
  (t.receiptMs===null?t.hpWrite===null:typeof t.hpWrite==="boolean");
const timelineKeys=["windupMs","rollsWrittenMs","firstMidiMs","firstReceiptMs","firstHpMs","lastHpMs","finishMs"];
export function validCombatCommand06(row){
  if(!exact(row,["id","kind","ordinal","at","navigationAtMs","fromMs","toMs","state","terminal","timeline","targets","windows"])||
    row.kind!=="bushi-sheathe"||typeof row.id!=="string"||!/^c06\.[a-z0-9]+\.[a-z0-9]+$/.test(row.id)||
    !plus(row.ordinal)||typeof row.at!=="string"||row.at.length!==24||!Number.isFinite(Date.parse(row.at))||
    !finite(row.navigationAtMs)||!finite(row.fromMs)||!stamp(row.toMs)||!STATES.includes(row.state)||
    (row.terminal!==null&&!ENDS.includes(row.terminal))||!exact(row.timeline,timelineKeys)||!timelineKeys.every(k=>stamp(row.timeline[k])))return false;
  const t=row.targets,w=row.windows;
  return exact(t,["locked","rolled","observed","details"])&&plus(t.locked)&&(t.rolled===null||count(t.rolled)&&t.rolled<=t.locked)&&
    count(t.observed)&&t.observed<=(t.rolled??t.locked)&&Array.isArray(t.details)&&
    t.details.length===Math.min(t.locked,TARGET_LIMIT)&&t.details.every(validTarget)&&
    exact(w,["relation","throughMs","before","after","moreBefore","moreAfter","afterState"])&&w.relation==="time-overlap"&&
    finite(w.throughMs)&&AFTER.includes(w.afterState)&&[w.before,w.after].every(a=>Array.isArray(a)&&a.length<=WINDOW_LIMIT&&a.every(validWindow))&&
    count(w.moreBefore)&&count(w.moreAfter);
}

// The accepted activity's Midi permit/sequenceId and the Combat release.id
// are independently generated. Only the target application options carry
// the same release id; never join the earlier activity by time or token.
export function watchCombatCommand06({origin=performance.timeOrigin,now=()=>performance.now(),save,spans=()=>[],
  hooks=globalThis.Hooks,hidden=()=>false,timers={set:(fn,ms)=>globalThis.setTimeout(fn,ms),clear:id=>globalThis.clearTimeout(id)}}){
  const runs=new Map(),closed=new Set(),listeners=[];
  let live=false;
  const time=()=>r1(now());
  function capture(run,t){
    const w=run.windows;
    const next=splitCombatWindowWork06([...w.before,...w.after,...spans(run.fromMs,t)],run.fromMs,t,run.finishMs);
    next.moreBefore=Math.max(w.moreBefore,next.moreBefore);
    next.moreAfter=Math.max(w.moreAfter,next.moreAfter);
    run.windows=next;
  }
  function publish(run){
    const applicable=[...run.targets.entries()].map(([id,t])=>({t,includes:run.rolled?.has(id)??true}));
    let firstMidiMs=null,firstReceiptMs=null,firstHpMs=null,lastHpMs=null,observed=0;
    const earliest=(a,b)=>a===null?b:Math.min(a,b);
    for(const {t,includes} of applicable){
      if(!includes)continue;
      if(t.midiMs!==null)firstMidiMs=earliest(firstMidiMs,t.midiMs);
      if(t.receiptMs===null)continue;
      observed++;firstReceiptMs=earliest(firstReceiptMs,t.receiptMs);
      if(t.hpWrite){firstHpMs=earliest(firstHpMs,t.receiptMs);lastHpMs=lastHpMs===null?t.receiptMs:Math.max(lastHpMs,t.receiptMs)}
    }
    const full=run.rolled?.size===run.targets.size&&observed===run.targets.size;
    const terminal=run.finishMs!==null?(full?"done":"done-partial"):run.interruption;
    const state=terminal?(terminal==="done"?"done":"incomplete"):observed?"settling":run.phase;
    const details=applicable.slice(0,TARGET_LIMIT).map(({t,includes})=>({ordinal:t.ordinal,
      midiMs:includes?t.midiMs:null,receiptMs:includes?t.receiptMs:null,hpWrite:includes?t.hpWrite:null}));
    save({id:run.id,kind:"bushi-sheathe",ordinal:run.ordinal,at:run.at,navigationAtMs:origin,fromMs:run.fromMs,
      toMs:run.finishMs??run.stoppedMs,state,terminal,
      timeline:{windupMs:run.windupMs,rollsWrittenMs:run.rollsWrittenMs,firstMidiMs,firstReceiptMs,firstHpMs,lastHpMs,finishMs:run.finishMs},
      targets:{locked:run.targets.size,rolled:run.rolled?.size??null,observed,details},windows:{...run.windows,afterState:run.afterState}});
  }
  function remember(k){
    closed.add(k);
    if(closed.size>64)closed.delete(closed.values().next().value);
  }
  function remove(run){
    if(run.timer!==null)timers.clear(run.timer);
    runs.delete(run.k);remember(run.k);
  }
  function finish(run,why,seen){
    const end=Math.min(seen,run.deadline);
    remove(run);
    if(run.finishMs===null){run.interruption=why;run.stoppedMs=end}
    else run.afterState=end>=run.deadline?"captured":"truncated";
    capture(run,end);publish(run);
  }
  function arm(run,deadline){
    if(run.timer!==null)timers.clear(run.timer);
    run.deadline=deadline;
    run.timer=timers.set(()=>{
      if(!live||runs.get(run.k)!==run||run.deadline!==deadline)return;
      const t=time();
      if(t<deadline){arm(run,deadline);return}
      finish(run,"observation-timeout",t);
    },Math.max(1,Math.ceil(deadline-now())));
  }
  function combatUpdate(combat,diff){
    if(!live||hidden()||!key(combat?.id))return;
    const changedRound=at(diff,["round"]),sources=releasePatches(diff);
    const epochChanged=at(diff,["flags",MOD,"bushiEncounter"])!==undefined;
    if(!sources.size&&changedRound!==0&&!epochChanged)return;
    const epoch=at(combat.flags,[MOD,"bushiEncounter"])??combat.id;
    if(!key(epoch))return;
    if(changedRound===0||epochChanged)for(const run of runs.values())if(run.combatId===combat.id&&(changedRound===0||run.epoch!==epoch))
      finish(run,"combat-ended",time());
    if(changedRound===0||combat.started===false)return;
    if(!sources.size)return;
    const ledger=at(combat.flags,[MOD,"bushi"]);
    for(const source of sources){
      const path=[...LEDGER,source,"release"],phase=at(diff,[...path,"phase"]),release=ledger?.[source]?.release;
      if(!PHASES.includes(phase)||phase!==release?.phase||!key(release.id))continue;
      if(phase==="windup"&&at(diff,[...path,"id"])!==release.id)continue;
      const k=JSON.stringify([combat.id,epoch,source,release.id]);
      if(closed.has(k))continue;
      const t=time();
      let run=runs.get(k);
      if(run&&(t>run.deadline||PHASES.indexOf(run.phase)>=PHASES.indexOf(phase))){
        if(t>run.deadline)finish(run,"observation-timeout",t);
        continue;
      }
      if(!run){
        const targets=lockedTargets(release.targets);if(!targets)continue;
        for(const other of runs.values())if(other.combatId===combat.id&&other.epoch===epoch&&other.source===source)
          finish(other,"release-replaced",t);
        if(runs.size>=COMBAT_COMMAND06_LIMIT)finish(runs.values().next().value,"capacity",t);
        const ordinal=++serial;
        run={k,id:"c06."+Math.round(origin).toString(36)+"."+ordinal.toString(36),ordinal,at:new Date(origin+t).toISOString(),
          fromMs:t,combatId:combat.id,epoch,source,releaseId:release.id,targets,phase,rolled:null,windupMs:phase==="windup"?t:null,
          rollsWrittenMs:null,finishMs:null,stoppedMs:null,interruption:null,afterState:"unavailable",
          windows:splitCombatWindowWork06([],t,t),timer:null,deadline:null};
        runs.set(k,run);arm(run,t+WATCH_LIMIT_MS);
      }
      run.phase=phase;
      if(phase==="rolled"||phase==="done")run.rolled=rolledTargets(release.rolls,run.targets)??run.rolled;
      if(phase==="rolled"&&run.rolled&&Array.isArray(at(diff,[...path,"rolls"])))run.rollsWrittenMs=t;
      if(phase==="done"){run.finishMs=t;run.afterState="pending";arm(run,t+AFTER_MS)}
      capture(run,t);publish(run);
    }
  }
  function matching(actor,tag,t){
    if(!tag||actor?.uuid!==tag.actor)return null;
    let result=null;
    for(const run of runs.values()){
      if(run.combatId!==tag.combat||run.releaseId!==tag.release)continue;
      const target=run.targets.get(tag.target);
      if(target?.actor!==tag.actor||!target||run.rolled&&!run.rolled.has(tag.target))continue;
      if(t>run.deadline){finish(run,"observation-timeout",t);continue}
      if(result)return null; // no unique release on this combat and target
      result={run,target};
    }
    return result;
  }
  function beforeApply(actor,_amount,_updates,options){
    const tag=options?.[PAID];
    const tokenUuid=options?.midi?.targetUuid;
    if(!live||!tag||hidden()||typeof tokenUuid!=="string"||!tokenUuid.endsWith(".Token."+tag.target))return;
    const t=time(),match=matching(actor,tag,t);
    if(match&&match.run.finishMs===null&&match.target.midiMs===null){
      match.target.midiMs=t;
      publish(match.run);
    }
  }
  function actorUpdate(actor,diff,options){
    const tag=options?.[PAID];
    if(!live||!tag||hidden())return;
    const t=time(),match=matching(actor,tag,t);
    if(!match||match.target.receiptMs!==null)return;
    const receipt=["bushiSettled",tag.combat,tag.release+tag.target];
    if(at(diff,["flags",MOD,...receipt])!==true||at(actor.flags,[MOD,...receipt])!==true)return;
    match.target.receiptMs=t;
    match.target.hpWrite=["value","temp"].some(k=>finite(at(diff,["system","attributes","hp",k])));
    publish(match.run);
  }
  function combatDelete(combat){
    if(!live)return;
    for(const run of runs.values())if(run.combatId===combat?.id)finish(run,"combat-ended",time());
  }
  function interrupt(why="page-hidden"){
    for(const run of runs.values())finish(run,why,time());
  }
  return {
    install(){
      if(live)return;
      live=true;
      for(const [name,fn] of [["updateCombat",combatUpdate],["deleteCombat",combatDelete],["updateActor",actorUpdate],["dnd5e.preApplyDamage",beforeApply]])
        listeners.push([name,hooks.on(name,fn)]);
    },
    interrupt,
    clear(){for(const run of runs.values())remove(run)},
    stop(){
      if(!live)return;
      live=false;
      for(const [name,id] of listeners.splice(0))hooks.off(name,id);
      interrupt("monitor-stopped");closed.clear();
    }
  };
}
