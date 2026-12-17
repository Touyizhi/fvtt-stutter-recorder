import {t,label} from "./i18n.mjs";

const stageKinds=new Set([
  "core-module-bootstrap","service-configuration","service-listen","world-package-discovery","world-core-migrate",
  "world-db-connect","world-db-migrate","world-metadata","world-types","world-pack-connect","world-pack-migrate",
  "world-system-migrate","world-hot-reload","vend-world-documents","vend-pack-wait","vend-pack-indexes","vend-final-await",
  "game-connect","game-data","game-create","game-initialize","game-setup","game-packs","game-documents","game-trees",
  "game-ui","game-canvas","game-socket-listeners"
]);
const depthKinds=new Set(["before-module","module-to-ready","ready-to-frame","navigation-to-ready"]);
const add=(tag,text,cls)=>Object.assign(document.createElement(tag),{textContent:text,...(cls?{className:cls}:{})});
const time=ms=>Number.isFinite(ms)?(ms>=1000?t("Startup.seconds",{seconds:(ms/1000).toFixed(2)}):ms.toFixed(1)+" ms"):t("Startup.unknown");
const at=ms=>Number.isFinite(ms)?t("Startup.at",{time:time(ms)}):t("Startup.unknown");
function list(parent,items){
  if(!items.length)return;
  const ul=add("ul","");for(const line of items)ul.append(add("li",line));parent.append(ul);
}
function heading(panel,title){panel.append(add("h3",title,"fsr-row"))}
function description(panel,text){panel.append(add("p",text,"fsr-detail"))}
const step=s=>(stageKinds.has(s.kind)?t("Startup.stage."+s.kind):s.kind)+" · "+(s.state==="skipped"?t("Startup.skipped"):
  time(s.toMs-s.fromMs)+(s.state==="error"?t("Startup.error"):""));

export function startup06Panel(r){
  const panel=add("details","","fsr-detail fsr-startup06");
  const isReload=r.browserKind==="reload",viaJoin=r.fromRoute==="join"&&!isReload;
  const native=r.native,world=native?.world,p=r.page,m=p.marks,b=p.timing,j=r.join;
  const ready=m["ready-dispatch-returned"]??r.local?.throughMs;
  const frame=m["first-visible-raf-after-ready"];
  const route=isReload?t("Startup.reload"):viaJoin?t("Startup.join"):t("Startup.game");
  panel.append(add("summary",t("Startup.title",{route})+(Number.isFinite(ready)?" · "+t("Startup.ready",{time:time(ready)}):"")));
  description(panel,t("Startup.milestones",{load:time(b.loadEventEnd),canvas:time(m.canvasReady),frame:time(frame)}));
  description(panel,r.interaction?t("Startup.interacted",{at:at(r.interaction.toMs),input:t("Startup.input."+r.interaction.kind)}):
    m["board-pointer-delivered"]!=null?t("Startup.pressed",{at:at(m["board-pointer-delivered"])}):t("Startup.noInput"));
  if(world){
    heading(panel,t("Startup.local"));
    description(panel,t("Startup.spans",{listen:time(native.stages.find(x=>x.kind==="service-listen")?.toMs-native.fromMs),
      world:time(world.toMs-world.fromMs)}));
    list(panel,world.stages.map(step));
    for(const [key,name] of [["database-open","Startup.databases"],["pack-migrate-detail","Startup.migrations"]]){
      const g=world.details?.[key];if(!g?.calls)continue;
      const items=g.slowest.slice(0,3).map(x=>(x.item??t("Startup.itemUnknown"))+" "+time(x.toMs-x.fromMs));
      description(panel,t("Startup.calls",{name:t(name),count:g.calls,shown:items.length,items:items.join(t("Startup.listSeparator"))}));
    }
  }else{
    heading(panel,t("Startup.activation"));
    description(panel,r.source==="client-only"?t("Startup.standalone"):t("Startup.unmatched"));
  }
  heading(panel,viaJoin?t("Startup.toGame"):t("Startup.navigation"));
  if(viaJoin){
    const auth=native?.auths?.filter(x=>x.state==="ok"&&x.toMs<=r.hostNavigationAtMs);
    const sent=j?.submitsAtMs??[];
    if(Number.isFinite(j?.hittableAtMs)||sent.length){
      const parts=[];
      if(sent.length===1){
        if(sent[0]>=j.hittableAtMs&&j.hittableAtMs!=null)parts.push(t("Startup.clickable",{time:time(sent[0]-j.hittableAtMs)}));
        else parts.push(t("Startup.noClick"));
        if(r.hostNavigationAtMs>=sent[0])parts.push(t("Startup.submitted",{time:time(r.hostNavigationAtMs-sent[0])}));
      }else if(sent.length)parts.push(t("Startup.many",{count:sent.length}));
      else parts.push(t("Startup.noSubmit"));
      description(panel,t("Startup.caution",{events:parts.join(t("Startup.separator"))}));
    }
    const match=r.association?.auth==="unique-in-join-interval"&&auth?.length===1;
    description(panel,t("Startup.joinTime",{time:time(r.hostNavigationAtMs-r.joinAtMs),
      auth:match?t("Startup.unique",{time:time(auth[0].toMs-auth[0].fromMs)}):t("Startup.uncertain")}));
  }else if(isReload)description(panel,t("Startup.reloadNote"));
  const vend=r.association?.vend==="unique-in-client-data-interval"?
    native?.vends?.find(s=>p.stages.some(x=>x.kind==="game-data"&&s.fromMs>=r.navigationAtMs+x.fromMs&&s.toMs<=r.navigationAtMs+x.toMs)):null;
  if(vend){
    description(panel,t("Startup.vend",{time:time(vend.toMs-vend.fromMs)}));
    list(panel,[...(vend.stages??[])].sort((a,b)=>a.fromMs-b.fromMs).map(step));
  }
  heading(panel,t("Startup.activity"));
  description(panel,t("Startup.probes",{probe:at(p.preloadMs),response:at(b.responseStart),module:at(m["module-attached"]??r.local?.attachedMs)}));
  list(panel,p.stages.filter(x=>!["game-create","game-setup","game-initialize"].includes(x.kind))
    .sort((a,b)=>a.fromMs-b.fromMs).map(s=>t("Startup.stepAt",{step:step(s),at:at(s.fromMs)})));
  const hooks=(r.local?.stages??[]).filter(s=>s?.source==="hook-sync").slice(0,3);
  if(hooks.length)list(panel,hooks.map(s=>t("Startup.hook",{hook:s.hook,location:(s.owner?.file??s.fn??t("Startup.location"))+
    (s.owner?.line!=null?":"+s.owner.line:""),time:time(s.syncMs)})));
  const frames=p.frames.filter(x=>x.scripts.length).slice(0,3);
  if(frames.length){
    heading(panel,t("Startup.frames"));
    list(panel,frames.map(f=>t("Startup.frame",{at:at(f.fromMs),time:time(f.durationMs),scripts:f.scripts.slice(0,2).map(v=>
      v.file+(v.fn?" → "+v.fn:"")+" "+time(v.durationMs)+(v.forcedLayoutMs>0?t("Startup.layout",{time:time(v.forcedLayoutMs)}):""))
      .join(t("Startup.separator"))})));
  }
  if(r.deep){
    heading(panel,t("Startup.engine"));
    if(Number.isFinite(r.deep.acceptedAtMs))description(panel,t("Startup.accepted",{at:at(r.deep.acceptedAtMs-r.navigationAtMs)}));
    else description(panel,r.deep.state==="conflict"?t("Startup.conflict"):t("Startup.noStart"));
    list(panel,r.deep.intervals.map(x=>{
      const site=x.sites[0],phase=x.phases[0],name=depthKinds.has(x.id)?t("Startup.depth."+x.id):x.id;
      return t("Startup.coverage",{name,count:x.sampleCount??0,time:time(x.coverage?.cpuCoveredMs)})+
        (site?t("Startup.leaf",{site:site.site.file??site.site.functionName??site.site.fn??site.site.kind,count:site.leafSamples}):"")+
        (phase?t("Startup.separator")+label(phase.phase)+" "+time(phase.overlapUnionMs):"");
    }));
  }
  return panel;
}
