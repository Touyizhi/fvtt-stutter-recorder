// Optional real-Window regression: no Foundry client, documents, or live damage.
import assert from "node:assert/strict";
import http from "node:http";
import {readFile} from "node:fs/promises";
import {chromium,moduleRoot} from "./browser.mjs";
import {dictionary,setLanguage} from "./localization.mjs";
const files=new Map(["combat-flow06","combat-flow06-ui","contract","i18n"].map(x=>["/"+x+".mjs",["text/javascript",new URL("scripts/"+x+".mjs",moduleRoot)]]));
files.set("/recorder.css",["text/css",new URL("styles/recorder.css",moduleRoot)]);
const server=http.createServer(async (req,res)=>{
  if(req.url==="/"){
    res.setHeader("Content-Type","text/html; charset=utf-8");return res.end(
      '<!doctype html><html lang="zh"><title>收刀复盘 · Chrome 夹具</title><link rel="stylesheet" href="/recorder.css">'+
      '<style>body{margin:32px;background:#f5f2ea;color:#202221;font:15px system-ui}main{padding:22px;background:#fff;max-width:720px;margin:auto}</style>'+
      '<main id="fsr-report" class="fsr-report"><h1>FVTT 卡顿记录器</h1><p>独立浏览器回归 · 模拟 Hook 输入</p></main>');
  }
  const f=files.get(req.url);
  if(!f){res.writeHead(404);return res.end()}
  res.setHeader("Content-Type",f[0]);res.end(await readFile(f[1]));
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try{
  browser=await chromium.launch({channel:"chrome",headless:true});
  const page=await browser.newPage({viewport:{width:824,height:720}});
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.evaluate(setLanguage,dictionary("cn",moduleRoot));
  const result=await page.evaluate(async ()=>{
    const {watchCombatCommand06,validCombatCommand06}=await import("/combat-flow06.mjs");
    const {combatCommand06Panel}=await import("/combat-flow06-ui.mjs");
    const callbacks=new Map(),work=[],rows=[];
    const hook={on(name,fn){callbacks.set(name,fn);return fn},off(name){callbacks.delete(name)}};
    const watch=watchCombatCommand06({hooks:hook,save:row=>rows.push(row),spans:()=>work});
    watch.install();
    const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),read=()=>rows.at(-1);
    const mod="low-level-special-arts",target={id:"target",actorUuid:"Actor.target"};
    const release={id:"release",targets:[target],phase:"windup"};
    const combat={id:"combat",started:true,flags:{[mod]:{bushiEncounter:"encounter",bushi:{source:{release}}}}};
    const updateCombat=patch=>callbacks.get("updateCombat")(combat,{flags:{[mod]:{bushi:{source:{release:patch}}}}});
    updateCombat(release);await wait(55);
    const roll={id:target.id,amount:4,roll:"fixture"};
    Object.assign(release,{phase:"rolled",rolls:[roll]});
    updateCombat({phase:release.phase,rolls:release.rolls});
    const windowAt=performance.now();await wait(65);
    work.push({app:{kind:"actor-sheet",class:"NPCActorSheet",instance:1},method:"_replaceHTML",id:1,fromMs:windowAt,toMs:performance.now()});
    const paid={bushiSettled:{combat:{releasetarget:true}}};
    callbacks.get("updateActor")({uuid:target.actorUuid,flags:{[mod]:paid}},
      {flags:{[mod]:paid},system:{attributes:{hp:{value:1}}}},
      {lowLevelBushiRelease:{combat:combat.id,release:release.id,target:target.id,actor:target.actorUuid}});
    Object.assign(release,{phase:"done"});updateCombat({phase:release.phase});
    const atDone=read().windows.afterState,afterStart=performance.now();await wait(50);
    work.push({app:{kind:"combat-tracker",class:"CombatTracker5e",instance:2},method:"_replaceHTML",id:1,fromMs:afterStart,toMs:performance.now()});
    // Wait for the real timer, even if Chrome rounds up this task's deadline.
    for(let i=0;read().windows.afterState==="pending"&&i<50;i++)await wait(50);
    const done=read();
    window.drawCombat=()=>combatCommand06Panel([done]);
    document.querySelector("main").append(combatCommand06Panel([done]));
    const second={id:"second",phase:"windup",targets:[target]};
    combat.flags[mod].bushi.source.release=second;updateCombat(second);
    watch.stop();
    return {atDone,valid:validCombatCommand06(done),done:done.state,afterState:done.windows.afterState,
      windupWasPublished:rows[0]?.state==="windup",before:done.windows.before[0]?.app.class,
      after:done.windows.after[0]?.app.class,stopped:read().terminal,listeners:callbacks.size};
  });
  assert.deepEqual(result,{atDone:"pending",valid:true,done:"done",afterState:"captured",windupWasPublished:true,
    before:"NPCActorSheet",after:"CombatTracker5e",stopped:"monitor-stopped",listeners:0});
  await page.locator(".fsr-combat-command06 > summary").click();
  assert.match(await page.locator(".fsr-combat-command06[open]").innerText(),/结算完成前[\s\S]+NPCActorSheet[\s\S]+结算完成后[\s\S]+CombatTracker5e/);
  if(process.env.FSR_COMBAT06_SCREENSHOT)await page.screenshot({path:process.env.FSR_COMBAT06_SCREENSHOT});
  await page.evaluate(setLanguage,dictionary("en",moduleRoot));
  const english=await page.evaluate(()=>window.drawCombat().textContent);
  assert.match(english,/NPCActorSheet[\s\S]+CombatTracker5e/);
  assert.doesNotMatch(english,/\p{Script=Han}|FVTTStutter\.|\{[\w-]+\}|undefined/u);
  console.log(JSON.stringify(result));
}finally{
  await browser?.close();
  await new Promise(r=>server.close(r));
}
