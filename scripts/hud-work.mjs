import {r1} from "./contract.mjs";
import {eventTime} from "./input-timing.mjs";
import {observeMethod,safe} from "./app-work.mjs";

const PALETTE='button[data-action="togglePalette"][data-palette="effects"]';
const RETRY_MS=[90,150,240,360],PROBE_LIMIT_MS=1250;
function after(value,success,failure){
  if(value instanceof Promise)void value.then(v=>safe(()=>success(v)),()=>safe(failure));
  else safe(()=>success(value));
}

// Exact board callback -> exact native bind -> same generation of the TokenHUD.
// HUD DOM is reused across tokens; no "most recent input" joins are allowed.
export function watchHudWork({operations,currentBoard,env=globalThis,now=()=>performance.now(),later=setTimeout,cancel=clearTimeout}){
  let hud=null,active=null,live=true;
  const off=[];
  const same=a=>live&&active===a&&operations.has(a.row)&&hud?.object===a.token;
  function dropProbe(a){
    a?.io?.disconnect();
    if(a){a.io=null;cancel(a.deadline);cancel(a.retry);a.deadline=a.retry=null}
  }
  function finish(a,state){
    if(!a)return;
    dropProbe(a);operations.finish(a.row,state);
  }
  function hit(a,at,source){
    if(!same(a))return;
    dropProbe(a);
    a.row.hittableByMs??=r1(at);
    a.row.hitEvidence??=source;
    if(a.row.toMs!=null){if(a.row.terminal!=="status-control-hittable")a.row.laterHit=true;operations.keep(a.row)}
    else finish(a,"status-control-hittable");
  }
  function probe(a){
    if(!same(a))return finish(a,"bind-superseded");
    if(typeof env.IntersectionObserver!=="function")return finish(a,"hit-test-unavailable");
    let tries=0;
    const exhausted=()=>finish(a,a.row.lastNotHittableMs!=null?"status-control-blocked-or-unobserved":"hit-check-timeout");
    const again=()=>{
      if(tries>RETRY_MS.length)return exhausted();
      a.retry=later(check,RETRY_MS[tries-1]);
    };
    const check=()=>{
      a.retry=null;
      if(!same(a)||a.row.hittableByMs!=null)return;
      tries++;
      const button=hud.element?.querySelector(PALETTE);
      if(!button?.isConnected)return again();
      // A few post-layout checks on just this generation. No layout reads in
      // the input callback; explicit cap, no global observer or animation loop.
      const o=new env.IntersectionObserver(list=>{
        o.disconnect();if(a.io!==o)return;
        a.io=null;if(!same(a))return finish(a,"bind-superseded");
        const t=now(),r=list[0]?.intersectionRect;
        let matches=false;
        if(r?.width>0&&r.height>0&&button.isConnected&&!button.matches(":disabled")&&
          !button.closest("[inert],[hidden],[aria-disabled=true]")){
          const top=env.document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          matches=!!top&&button.contains(top);
        }
        const end=now();
        a.row.probeChecks=(a.row.probeChecks??0)+1;a.row.probeMs=r1((a.row.probeMs??0)+end-t);
        if(matches)return hit(a,end,"post-layout-hit-test");
        if(r&&button.isConnected)a.row.lastNotHittableMs=r1(end);
        again();
      });
      a.io=o;o.observe(button);
    };
    a.deadline=later(exhausted,PROBE_LIMIT_MS);check();
  }
  function actionOwner(key){
    const actions=hud?.options?.actions;
    if(!actions||actions===hud.constructor.DEFAULT_OPTIONS?.actions)return null;
    return typeof actions[key]==="function"?{obj:actions,name:key}:
      actions[key]&&actions[key]!==hud.constructor.DEFAULT_OPTIONS?.actions?.[key]?{obj:actions[key],name:"handler"}:null;
  }
  function install(){
    if(!live)return;
    const next=env.canvas?.hud?.token;
    if(hud===next||!next)return;
    detach("canvas-changed");
    hud=next;
    const bind=safe(()=>observeMethod(hud,"bind",function(original,args){
      if(!live||env.document.hidden)return Reflect.apply(original,this,args);
      const token=args[0],ctx=currentBoard(),t=now();
      const exact=ctx?.object===token&&ctx.target==="token"&&ctx.action.startsWith("clickRight")&&ctx.operation;
      if(active)finish(active,"bind-superseded");
      active=null;
      if(!exact)return Reflect.apply(original,this,args);
      const row=ctx.operation,a={row,token,confirmed:false,io:null,deadline:null,epoch:t};
      active=a;ctx.bound=true;row.hudBindMs=r1(t);
      let value,threw=true;
      try{value=Reflect.apply(original,this,args);threw=false;return value}
      finally{
        const end=now();
        safe(()=>{
          operations.stage(row,{app:{kind:"token-hud",class:"TokenHUD",instance:0},method:"bind",implementation:"BasePlaceableHUD",
            partId:null,fromMs:r1(t),toMs:r1(end),ms:r1(end-t),relation:"same-input",return:threw?"threw":"promise"});
          if(threw){finish(a,"bind-threw");return}
          a.deadline=later(()=>finish(a,"bind-timeout"),3200);
          after(value,()=>{
            cancel(a.deadline);if(!same(a))return finish(a,"bind-superseded");
            a.confirmed=!!hud.element?.isConnected;
            if(!a.confirmed)return finish(a,"hud-not-mounted");
            row.mountedByMs=r1(now());probe(a);
          },()=>finish(a,"bind-rejected"));
        });
      }
    }));
    if(bind)off.push(bind);
    const palette=actionOwner("togglePalette"),effect=actionOwner("effect");
    const tapPalette=palette&&safe(()=>observeMethod(palette.obj,palette.name,function(original,args){
      safe(()=>{
        if(active?.confirmed&&same(active)&&args[0]?.isTrusted&&args[1]?.matches?.(PALETTE)&&hud.element.contains(args[1]))
          hit(active,now(),"trusted-status-button");
      });
      return Reflect.apply(original,this,args);
    }));
    if(tapPalette)off.push(tapPalette);
    const tapEffect=effect&&safe(()=>observeMethod(effect.obj,effect.name,function(original,args){
      const a=active,[event,node]=args;
      const actor=live&&a?.confirmed&&same(a)&&event?.isTrusted&&node?.dataset?.action==="effect"&&
        hud.element.contains(node)&&hud.activePalette==="effects"&&hud.actor===a.token.actor
        ?hud.actor:null;
      const status=actor&&node.dataset.statusId,at=now();
      if(!status||typeof actor.toggleStatusEffect!=="function")return Reflect.apply(original,this,args);
      const cmd=safe(()=>operations.command(a.row,event.timeStamp,at));
      if(!cmd)return Reflect.apply(original,this,args);
      const remove=safe(()=>observeMethod(actor,"toggleStatusEffect",function(toggle,params){
        if(this!==actor||params[0]!==status||cmd.submitMs!=null)return Reflect.apply(toggle,this,params);
        const start=now();cmd.submitMs=r1(start);cmd.activeBefore=!!actor.statuses?.has(status);cmd.result="submitted";
        let ret,threw=true;
        try{ret=Reflect.apply(toggle,this,params);threw=false;return ret}
        finally{
          cmd.syncMs=r1(now()-start);
          if(threw){cmd.result="threw";cmd.resultMs=r1(now());operations.keep(a.row)}
          else after(ret,value=>{
            if(!live||!operations.active()||!operations.has(a.row))return;
            cmd.resultMs=r1(now());cmd.activeAfter=!!actor.statuses?.has(status);
            // V13.351: false is the awaited deletion path; a created
            // ActiveEffect is returned for the same Actor. true/undefined
            // are native no-change outcomes, not a persisted toggle.
            cmd.result=value?.parent===actor&&value.statuses?.has(status)&&actor.effects?.get(value.id)===value?"created":
              value===false?"deleted":value===true||value===undefined?"unchanged":"unverified-result";
            operations.keep(a.row);
            if(cmd.result==="created"||cmd.result==="deleted")operations.interacted("hud-command-applied",cmd.clickMs,cmd.resultMs);
          },()=>{if(live&&operations.active()){cmd.resultMs=r1(now());cmd.result="rejected";operations.keep(a.row)}});
        }
      }));
      try{return Reflect.apply(original,this,args)}
      finally{safe(()=>remove?.());if(cmd.submitMs==null)operations.keep(a.row)}
    }));
    if(tapEffect)off.push(tapEffect);
    if(typeof hud.addEventListener==="function"){
      const owner=hud,closed=()=>{
        const a=active;
        // The reusable native HUD drains an older close before rendering a
        // newer bind. That event cannot close a generation not yet mounted.
        if(!a?.confirmed||owner.object===a.token&&owner.element?.isConnected)return;
        finish(a,"hud-closed");active=null;
      };
      owner.addEventListener("close",closed);off.push(()=>owner.removeEventListener("close",closed));
    }
  }
  function detach(state){
    finish(active,state);active=null;hud=null;
    for(const undo of off.splice(0).reverse())safe(undo);
  }
  function begin(ctx){
    if(!live||ctx.target!=="token"||!ctx.action.startsWith("clickRight"))return;
    const input={...eventTime(ctx.gesture.pointerdown),n:ctx.gesture.n};
    ctx.operation=operations.begin("token-hud",{from:input.startMs,request:ctx.at,association:"same-input",
      subject:operations.target(ctx.object),input});
  }
  function end(ctx,row){
    const r=ctx.operation;
    if(r){
      if(row.result==="returned")operations.interacted("board-pointer-handled",r.fromMs,row.toMs);
      r.inputBoundary=row;
      if(!ctx.bound)operations.finish(r,"no-exact-hud-bind",row.toMs);
      return;
    }
    if(ctx.target==="token"&&row.control===true&&row.result==="returned"){
      const input={...eventTime(ctx.gesture.pointerdown),n:ctx.gesture.n};
      const selected=operations.begin("token-select",{from:input.startMs,request:ctx.at,association:"same-input",
        subject:operations.target(ctx.object),input});
      if(selected){selected.inputBoundary=row;operations.finish(selected,"selected",row.toMs);
        operations.interacted("board-selected",input.startMs,row.toMs)}
    }
  }
  return {install,begin,end,interrupt(){finish(active,"page-hidden");active=null},stop(){live=false;detach("monitor-stopped")}};
}
