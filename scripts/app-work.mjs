import {functionName,r1,sites} from "./contract.mjs";
import {eventTime} from "./input-timing.mjs";

const METHODS=["_configureRenderOptions","_prepareContext","_renderFrame","_renderHTML","_createComponent",
  "_insertElement","_replaceHTML","_syncPartState","_updatePosition","_onRender"];
const OPTION_ARG={_configureRenderOptions:0,_prepareContext:0,_renderFrame:0,_renderHTML:1,_replaceHTML:2,_onRender:1};
const TIDY=/^(?:Tidy5eCharacterSheet(?:Quadrone)?|Tidy5eNpcSheet(?:Quadrone)?|Tidy5eActorSheet(?:Quadrone)?)$/;
const TIDY_IMPL=/^(?:Tidy5eActorSheet(?:Quadrone|ClassicV2)Base2?|TidyDocumentSheet|SvelteApplication)$/;
const PART=/^[a-zA-Z][a-zA-Z0-9_.-]{0,59}$/;
export const safe=fn=>{try{return fn()}catch{ /* The application's original behavior takes priority. */ }};

// Preserve the method on the receiver and compose with later inherited
// wrappers. An existing accessor or non-writable method is not replaced.
export function observeMethod(obj,key,tap){
  if(!obj)return null;
  const old=Object.getOwnPropertyDescriptor(obj,key);
  if(old&&(!old.writable||typeof old.value!=="function")||typeof obj[key]!=="function"||
    !old&&!Object.isExtensible(obj))return null;
  function observed(...args){
    const original=old?.value??Reflect.get(Object.getPrototypeOf(obj),key,this);
    return tap.call(this,original,args);
  }
  Object.defineProperty(obj,key,old?{...old,value:observed}:{configurable:true,writable:true,value:observed});
  return ()=>{if(Object.getOwnPropertyDescriptor(obj,key)?.value===observed){
    if(old)Object.defineProperty(obj,key,old);else delete obj[key];
  }};
}
function definingClass(app,key){
  for(let o=Object.getPrototypeOf(app),i=0;o&&i++<16;o=Object.getPrototypeOf(o))
    if(typeof Object.getOwnPropertyDescriptor(o,key)?.value==="function")return functionName(o.constructor?.name);
  return null;
}
function runtimeApp(app,env){
  const ct=env.ui?.combat, chat=env.ui?.chat, hud=env.canvas?.hud?.token;
  if(app===hud)return "token-hud";
  if(app===ct||ct&&app instanceof ct.constructor)return "combat-tracker";
  if(app===chat||chat&&app instanceof chat.constructor)return "chat";
  if(app.document?.documentName==="Actor")return "actor-sheet";
  return null;
}
function payloadOptions(args){
  const o=typeof args[0]==="boolean"?args[1]:args[0];
  return o&&typeof o==="object"?o:null;
}
function settled(p,yes,no){
  if(p instanceof Promise)void p.then(v=>safe(()=>yes(v)),e=>safe(()=>no(e)));
  else safe(()=>yes(p));
}

export function watchAppWork({operations,currentBoard,env=globalThis,now=()=>performance.now(),hidden=()=>document.hidden}){
  const observed=new Map(),instances=new WeakMap();
  let live=true,rootUndo=null,serial=0;
  function entry(app){
    if(observed.has(app))return observed.get(app);
    const kind=runtimeApp(app,env);if(!kind)return null;
    if(observed.size>=32)drop(observed.keys().next().value);
    let instance=instances.get(app);
    if(!instance){instance=++serial;instances.set(app,instance)}
    const cls=functionName(app.constructor?.name)??"ApplicationV2";
    const tidy=kind==="actor-sheet"&&TIDY.test(cls)&&!!env.game?.modules?.get("tidy5e-sheet")?.active;
    const s={kind,app:{kind,class:cls,instance,...(tidy?{packageId:"tidy5e-sheet"}:{})},pending:[],bound:null,stack:[],undos:[],serial:0};
    observed.set(app,s);
    for(const method of METHODS){
      const impl=definingClass(app,method);
      const code=tidy&&(TIDY.test(impl??"")||TIDY_IMPL.test(impl??""))?{packageId:"tidy5e-sheet",file:"modules/tidy5e-sheet/tidy5e-sheet.js"}:null;
      const undo=safe(()=>observeMethod(app,method,function(original,args){
        if(!live||hidden())return Reflect.apply(original,this,args);
        // V13.351's native dispatcher passes the same options through the
        // render. Two pending requests using the same object are not unique.
        if(method==="_configureRenderOptions"){
          const waiting=s.pending.filter(p=>p.options===args[0]&&!p.configured);
          s.bound=waiting.length===1?waiting[0]:null;
          if(s.bound){s.bound.configured=true;s.bound.row.stageAssociation="same-render-options"}
          else if(s.pending.length===1&&s.pending[0].options==null&&!s.pending[0].configured){
            s.bound=s.pending[0];s.bound.options=args[0];s.bound.configured=true;
            s.bound.row.stageAssociation="single-instance-render";
          }else if(waiting.length>1){
            for(const p of waiting)p.row.stageAssociation="ambiguous-render-options";
          }
        }
        const parent=s.stack.at(-1),optionIndex=OPTION_ARG[method];
        const scope=parent?.scope??(optionIndex!=null&&s.bound?.options===args[optionIndex]?s.bound:null);
        const row=scope?.row??null, at=now(),nest={scope,id:++s.serial};
        const partId=method==="_syncPartState"&&typeof args[0]==="string"&&PART.test(args[0])?args[0]:null;
        let value,threw=true;
        s.stack.push(nest);
        try{value=Reflect.apply(original,this,args);threw=false;return value}
        finally{
          s.stack.pop();
          const end=now();
          safe(()=>{
            const stage={app:s.app,method,implementation:impl,...(code?{code}:{}),partId,id:nest.id,parentId:parent?.id??null,
              fromMs:r1(at),toMs:r1(end),ms:r1(end-at),relation:parent?"synchronous-child":row?"render-options":"instance-only",
              return:threw?"threw":value instanceof Promise?"promise":"sync"};
            if(row&&method==="_insertElement"&&this.element?.isConnected)row.mountedByMs=r1(end);
            operations.stage(row,stage);
            if(row&&value instanceof Promise){
              // Waiting includes any continuations, queued and lower-layer work;
              // it must never be added to the synchronous measure above.
              settled(value,()=>{stage.settledByMs=r1(now());if(row.toMs!=null)operations.keep(row)},
                ()=>{stage.settledByMs=r1(now());stage.return="rejected";if(row.toMs!=null)operations.keep(row)});
            }
          });
        }
      }));
      if(undo)s.undos.push(undo);
    }
    if(typeof app.addEventListener==="function"){
      const closed=()=>drop(app);
      app.addEventListener("close",closed,{once:true});s.undos.push(()=>app.removeEventListener("close",closed));
    }
    return s;
  }
  function drop(app){
    const s=observed.get(app);if(!s)return;
    observed.delete(app);
    for(const pending of s.pending)operations.finish(pending.row,"render-tracking-ended");
    for(const undo of s.undos.reverse())safe(undo);
  }
  function install(){
    if(!live||rootUndo)return;
    const proto=env.foundry?.applications?.api?.ApplicationV2?.prototype;
    rootUndo=observeMethod(proto,"render",function(original,args){
      if(!live||hidden())return Reflect.apply(original,this,args);
      const s=safe(()=>entry(this));
      let req=null;
      if(s?.kind==="actor-sheet"&&!this.rendered){
        safe(()=>{
          const ctx=currentBoard(),explicit=ctx?.action==="clickLeft2"&&ctx.object?.actor===this.document;
          const stamp=now(),g=explicit?ctx.gesture:null;
          const row=operations.begin("sheet-open",{from:g?.pointerdown?.start??stamp,request:stamp,
            association:explicit?"same-input":"application-request",subject:explicit?operations.target(ctx.object):null,
            app:s.app,caller:sites(new Error().stack).slice(0,4),input:g?{...eventTime(g.pointerdown),n:g.n}:null});
          if(row){
            if(s.pending.length>=6)operations.finish(s.pending.shift().row,"render-capacity");
            req={row,options:payloadOptions(args),configured:false};s.pending.push(req);
            row.stageAssociation="unmatched-render-options";
          }
        });
      }
      const finish=(result,failed)=>safe(()=>{
        if(!req)return;
        s.pending=s.pending.filter(x=>x!==req);if(s.bound===req)s.bound=null;
        if(!live)return;
        const nowAt=now(),mounted=!failed&&result===this&&!!this.element?.isConnected;
        req.row.renderResolvedMs=r1(nowAt);
        if(mounted&&req.configured)req.row.mountedByMs??=r1(nowAt);
        operations.finish(req.row,failed?"render-rejected":!req.configured?"render-unpaired":mounted?"mounted":"not-mounted",nowAt);
      });
      try{
        const value=Reflect.apply(original,this,args);
        if(req)settled(value,x=>finish(x,false),()=>finish(null,true));
        return value;
      }catch(e){finish(null,true);throw e}
    });
    // Already-rendered relevant applications still call the same methods.
    for(const app of [env.ui?.combat,env.ui?.chat])if(app?.rendered)safe(()=>entry(app));
    for(const app of env.foundry?.applications?.instances?.values?.()??[])if(app?.rendered)safe(()=>entry(app));
  }
  return {install,get attached(){return !!rootUndo},stop(){live=false;rootUndo?.();for(const app of observed.keys())drop(app)}};
}
