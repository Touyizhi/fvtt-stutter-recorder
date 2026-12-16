import {r1} from "./contract.mjs";

// Stock V13.351 invokes this boundary inside the PIXI pointerdown dispatch and
// passes its original DOM event. No polling of the currently selected token/HUD.
export function watchBoardInputs(ns,inputs,{now=()=>performance.now(),begin=()=>{},end:finished=()=>{}}={}){
  const proto=ns?.canvas?.interaction?.MouseInteractionManager?.prototype;
  const d=proto&&Object.getOwnPropertyDescriptor(proto,"callback");
  const Token=ns?.canvas?.placeables?.Token;
  let active=null,live=true;
  if(!d?.writable||typeof d.value!=="function")return {attached:false,context:()=>null,control(){},stop(){}};
  function timed(action,event){
    if(!live||(action!=="clickRight"&&action!=="clickRight2"&&action!=="clickLeft"&&action!=="clickLeft2"))return Reflect.apply(d.value,this,arguments);
    let gesture,object,at,target;
    try{
      gesture=inputs.exactBoard(event);
      if(gesture&&typeof this.callbacks?.[action]==="function"&&(gesture.button===2)===action.startsWith("clickRight")){
        object=this.object;target=Token&&object instanceof Token?"token":"canvas";at=now();
      }
    }catch{ /* preserve game callback */ }
    if(at==null)return Reflect.apply(d.value,this,arguments);
    const prior=active,a={object,target,gesture,action,at,control:null,operation:null};active=a;
    try{begin(a)}catch{ /* Never affect the real dispatch. */ }
    let result="threw";
    try{
      const value=Reflect.apply(d.value,this,arguments);
      result=value===false?"refused":"returned";return value;
    }finally{
      active=prior;
      try{
        const end=now();
        if(live){const row={action,target,fromMs:r1(at),toMs:r1(end),syncMs:r1(end-at),result,control:a.control};
          inputs.boundary(gesture,row);finished(a,row)}
      }catch{ /* preserve receiver, return value and exception */ }
    }
  }
  Object.defineProperty(proto,"callback",{...d,value:timed});
  return {attached:true,context:()=>active,
    control(object,selected){if(active?.target==="token"&&object===active.object&&typeof selected==="boolean")active.control=selected},
    stop(){live=false;if(Object.getOwnPropertyDescriptor(proto,"callback")?.value===timed)Object.defineProperty(proto,"callback",d)}};
}
