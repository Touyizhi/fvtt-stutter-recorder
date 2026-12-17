import {ID,VERSION,CORNERS} from "./contract.mjs";
import {key,t,translationsReady} from "./i18n.mjs";
import {launch,recorder,makeReport} from "./monitor.mjs";
import {makeUI} from "./ui.mjs";
import {fileMirror} from "./mirror.mjs";
import {selectionChannel} from "./selection-trace.mjs";
import {desktopBridge} from "./desktop-link.mjs";
import {withDesktop} from "./observation.mjs";
import {withWindowFocus} from "./focus-observation.mjs";
const host=desktopBridge();
let current=null,failed=false,generation=0,desktop={state:host?"stopped":"unavailable",periodMs:null,
  deep:host?.deep?{mode:"deep",state:"stopped"}:{mode:host?"light":"unavailable",state:host?"light":"unavailable"}};
function desktopStatus(){
  const t=performance.timeOrigin+performance.now();
  return {...desktop,sampleStale:desktop.state==="sampling"&&(desktop.lastSampleAtMs==null||t-desktop.lastSampleAtMs>3500)};
}
const mirror=fileMirror(()=>recorder.key,()=>api.report());
function changed(){ui.changed();mirror.schedule()}
recorder.observation.onCheckpoint=mirror.schedule;
function incidents(){return current?.recent()??recorder.list}
function observation(){return recorder.observation.report(desktopStatus(),current?.openGap())}
function enrich(rows,obs=observation()){return rows.map(r=>withWindowFocus(withDesktop(r,obs.desktop.samples),obs.events))}
const api=Object.freeze({
  version:VERSION, selectionTrace:selectionChannel(),
  operationStatus:id=>recorder.operations.find(row=>row.id===id)?.depthState,
  status:()=>({...current?.status(),running:!!current,failed,storage:recorder.mode,evicted:recorder.evicted,fileLog:mirror.status()}),
  latest:()=>structuredClone(enrich(incidents().slice(0,1))[0]??null),
  report(limit=20){
    const obs=observation();
    return structuredClone(makeReport(api.status(),enrich(incidents().slice(0,Math.max(1,Math.min(20,Number(limit)||20))),obs),
      (current?.rollWindows()??recorder.rolls).slice(0,Math.max(1,Math.min(8,Number(limit)||8))),obs,recorder.worldLoad,
      recorder.operations.slice(0,Math.max(1,Math.min(14,Number(limit)||14))),recorder.startup,
      recorder.combatCommands.slice(0,Math.max(1,Math.min(8,Number(limit)||8)))));
  },
  open:()=>ui.open(),sampleAllocations:()=>current?.allocation()??Promise.resolve({state:"unavailable"}),
  depthDiagnostic:(mode,location)=>current?.diagnostic(mode,location)??Promise.resolve({state:"unavailable",mode}),
  clear:()=>{if(current)current.clear();else{recorder.clear();changed()}}
});
const ui=makeUI(api,mirror,desktopStatus);
function enabled(v,options={}){
  if(!v&&failed){failed=false;changed()}
  if(v&&!current){
    const gen=++generation;
    try{
      current=launch({frameDisplay:ui.frames,changed,navigation:options.navigation===true,onPageHide:()=>enabled(false),
        desktopState:next=>{if(gen===generation){const moved=desktop.state!==next.state||desktop.deep?.state!==next.deep?.state;
          desktop=next;if(moved)changed()}}});
      failed=false;ui.mount();changed();
    }catch{failed=true;changed();console.warn(ID+" | "+(translationsReady()?t("Settings.startFailed"):"Monitoring failed to start. Game callbacks were released."))}
  }
  if(!v&&current){const old=current;current=null;old.stop();ui.unmount();changed()}
}
const DEFAULT_ENABLED=false;
function readEarly(key,def){try{return JSON.parse(localStorage.getItem(ID+"."+key)??JSON.stringify(def))}catch{return def}}
// Opt in before init only when this browser already saved the checkbox.
function monitoringRequested(){return readEarly("enabled",DEFAULT_ENABLED)===true}
if(globalThis.Hooks && /\/game\/?$/.test(location.pathname)){
  ui.position(readEarly("corner","top-right"));enabled(monitoringRequested(),{navigation:true});
  Hooks.once("init",()=>{
    const s=game.settings;
    // V13 resolves setting names, choices and menu labels after init.
    const corners=Object.fromEntries(Object.keys(CORNERS).map(v=>[v,key("Settings."+v)]));
    s.register(ID,"enabled",{name:key("Settings.enabled"),hint:key("Settings.hint"),scope:"client",config:true,type:Boolean,default:DEFAULT_ENABLED,onChange:enabled});
    s.register(ID,"corner",{name:key("Settings.corner"),scope:"client",config:true,type:String,choices:corners,default:"top-right",onChange:ui.position});
    s.registerMenu(ID,"history",{name:key("Settings.history"),label:key("Settings.open"),icon:"fas fa-wave-square",type:ui.initClass(),restricted:false});
    game.modules.get(ID).api=api;ui.position(s.get(ID,"corner"));enabled(s.get(ID,"enabled"));
  });
  Hooks.once("i18nInit",ui.localizeMeter);
  Hooks.once("ready",()=>{try{recorder.bind(game.world.id,game.user.id);void mirror.resume().then(ui.fileStateChanged)}catch{}});
  window.addEventListener("pageshow",e=>{if(e.persisted)enabled(monitoringRequested())});
}
