// Exercise the shipped entry point in Chrome with a synthetic V13 host. No world or server.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {chromium,moduleRoot} from "./browser.mjs";
import {dictionary,setLanguage} from "./localization.mjs";

const manifest=JSON.parse(await readFile(new URL("module.json",moduleRoot),"utf8"));
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
  const page=await browser.newPage({viewport:{width:1000,height:850}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=="http://recorder.test")return route.abort();
    if(url.pathname==="/game")return route.fulfill({contentType:"text/html; charset=utf-8",body:
      '<!doctype html><html lang="zh"><title>Stutter Recorder · synthetic client</title>'+
      '<link rel="stylesheet" href="/'+manifest.styles[0]+'">'+
      '<style>body{background:#394343;color:#27211e}main{margin:36px auto;width:736px;height:min(742px,calc(100vh - 72px));background:#f6f3ec}button,select{font:inherit;color:inherit}</style>'+
      '<body><main id="fsr-report"></main></body></html>'});
    if(!/^\/(scripts\/[a-z0-9-]+\.mjs|styles\/recorder\.css)$/.test(url.pathname))return route.abort();
    await route.fulfill({contentType:url.pathname.endsWith(".css")?"text/css":"text/javascript",
      body:await readFile(new URL(url.pathname.slice(1),moduleRoot))});
  });
  async function load(lang="cn"){
    await page.goto("http://recorder.test/game");
    const early=await page.evaluate(async ({id,version,esmodules})=>{
      const events={},settings=new Map(),ticks=new Set();
      let serial=0,menu;
      const Hooks=window.Hooks={
        events,
        on(hook,fn,once=false){const id=++serial;(events[hook]??=[]).push({id,hook,fn,once});return id},
        once(hook,fn){return Hooks.on(hook,fn,true)},
        off(hook,id){events[hook]=(events[hook]??[]).filter(e=>e.id!==id&&e.fn!==id)},
        emit(hook){for(const e of [...(events[hook]??[])]){if(e.once)Hooks.off(hook,e.id);e.fn()}}
      };
      const original=Hooks.on;
      window.canvas={ready:true,app:{ticker:{maxFPS:60,add:fn=>ticks.add(fn),remove:fn=>ticks.delete(fn)}}};
      window.foundry={applications:{api:{ApplicationV2:class {
        element=document.querySelector("main");
        async render(){this.rendered=true;this._replaceHTML(await this._renderHTML(),this.element)}
      }}}};
      const module={version};
      // Stub the picker so the optional button is also measured. Never access a real file.
      window.showSaveFilePicker=async()=>{throw new DOMException("Cancelled","AbortError")};
      window.game={ready:false,version:"13.351",world:{id:"fixtureWorld"},user:{id:"fixtureUser",isGM:false},
        modules:new Map([[id,module]]),settings:{
          register(ns,key,data){settings.set(key,data)},
          registerMenu(ns,key,data){menu=data},
          get(ns,key){const raw=localStorage.getItem(ns+"."+key);return raw==null?settings.get(key).default:JSON.parse(raw)},
          async set(ns,key,v){localStorage.setItem(ns+"."+key,JSON.stringify(v));settings.get(key).onChange(v)}
        }};
      const state=()=>[ticks.size,document.querySelectorAll("#fsr-meter").length,Hooks.on!==original];
      await import("/"+esmodules[0]);
      const early=state();
      Hooks.emit("init");
      const api=module.api;
      window.fixture={api,state,settings,menu,tick:()=>ticks.forEach(fn=>fn()),open:()=>new menu.type().render(),
        set:v=>game.settings.set(id,"enabled",v)};
      const enabled=settings.get("enabled");
      const meter=document.querySelector("#fsr-meter");
      meter?.click();
      api.open();
      return {early,locked:meter?.disabled??null,version:api.version,scope:enabled.scope,default:enabled.default,restricted:menu.restricted};
    },manifest);
    assert.equal(await page.locator("main").textContent(),"");
    await page.evaluate(setLanguage,dictionary(lang,moduleRoot));
    const {ready,labels}=await page.evaluate(()=>{
      Hooks.emit("i18nInit");game.ready=true;Hooks.emit("ready");
      const {settings,menu}=fixture,enabled=settings.get("enabled"),corner=settings.get("corner");
      const labels=[enabled.name,enabled.hint,corner.name,...Object.values(corner.choices),menu.name,menu.label,
        menu.type.DEFAULT_OPTIONS.window.title].map(k=>game.i18n.localize(k));
      if(document.querySelector("#fsr-meter")?.disabled)throw Error("Meter stayed disabled after i18nInit");
      return {ready:fixture.state(),labels};
    });
    assert.equal(labels.length,10);
    assert.doesNotMatch(labels.join(" "),/FVTTStutter\.|undefined/);
    assert.equal(labels[0],["cn","zh-CN"].includes(lang)?"本客户端实时监测":"Monitor this client");
    if(lang==="en")assert.deepEqual(labels.slice(3,7),["Top right","Top left","Bottom right","Bottom left"]);
    return {...early,ready};
  }
  const off=[0,0,false],on=[1,1,true];
  const expected=state=>({early:state,locked:state===on?true:null,ready:state,scope:"client",default:false,version:manifest.version,restricted:false});
  assert.deepEqual(await load(),expected(off));
  assert.deepEqual(await page.evaluate(()=>{
    window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));return fixture.state();
  }),off);
  await page.evaluate(()=>fixture.open());
  await page.getByRole("button",{name:"开启监测"}).click();
  assert.deepEqual(await page.evaluate(()=>fixture.state()),on);
  assert.deepEqual(await load("en"),expected(on));
  assert.match(await page.locator("#fsr-meter").getAttribute("aria-label"),/Live FPS/);
  // Deliberately delay one synthetic ticker callback. No busy loop and no private input.
  await page.evaluate(async()=>{
    const play=async duration=>{
      const end=performance.now()+duration;
      while(performance.now()<end){await new Promise(requestAnimationFrame);fixture.tick()}
    };
    await play(1100);
    await new Promise(resolve=>setTimeout(resolve,145));
    await play(2100);
  });
  await page.waitForFunction(()=>fixture.api.report().incidents.some(x=>!x.provisional&&x.durationMs>=100));
  assert.match(await page.locator("#fsr-meter b").textContent(),/^\d+$/);
  await page.locator("#fsr-meter").click();
  await page.waitForSelector(".fsr-duration");
  assert.equal(await page.locator('[data-trend="cpu"]').count(),0);
  if(process.env.FSR_MONITOR_SCREENSHOT)await page.screenshot({path:process.env.FSR_MONITOR_SCREENSHOT});
  const checkEnglish=async()=>{
    const text=await page.locator("main").evaluate(el=>[
      el.textContent,...[...el.querySelectorAll("[title],[aria-label]")].flatMap(n=>[n.title,n.getAttribute("aria-label")])
    ].join(" "));
    assert.doesNotMatch(text,/\p{Script=Han}|FVTTStutter\.|\{[a-zA-Z]+\}|undefined/u);
    assert.equal(await page.locator(".fsr-scroll").evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  };
  await page.locator(".fsr-evidence > summary").click();
  await page.locator(".fsr-evidence details > summary").click();
  await page.waitForSelector(".fsr-evidence pre");
  await checkEnglish();
  await page.setViewportSize({width:455,height:720});
  await checkEnglish();
  assert.ok(await page.locator(".fsr-scroll > .fsr-select-label select").evaluate(el=>el.clientWidth>el.parentElement.clientWidth-8));
  await page.locator(".fsr-evidence > summary").click();
  await page.locator(".fsr-scroll").evaluate(el=>{el.scrollTop=0});
  assert.ok(await page.locator(".fsr-foot button").evaluateAll(buttons=>buttons.every(b=>b.getBoundingClientRect().bottom<=innerHeight)));
  if(process.env.FSR_NARROW_SCREENSHOT)await page.screenshot({path:process.env.FSR_NARROW_SCREENSHOT});
  await page.setViewportSize({width:1000,height:850});
  await page.getByRole("button",{name:"Stop monitoring"}).click();
  assert.deepEqual(await page.evaluate(()=>fixture.state()),off);
  const [download]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Export JSON"}).click()]);
  const json=await readFile(await download.path(),"utf8");
  const report=JSON.parse(json);
  assert.equal(report.schema,"fvtt-stutter/v1");
  assert.equal(report.status.running,false);
  assert.equal(report.version,manifest.version);
  assert.ok(report.incidents.some(x=>x.durationMs>=100));
  assert.ok(report.observation.frames.some(x=>x.maxFrameMs>=100));
  assert.doesNotMatch(json,/fixtureWorld|fixtureUser/);
  assert.deepEqual(await load("zh-CN"),expected(off));
  assert.ok(await page.evaluate(()=>fixture.api.report().incidents.length>0));
  await page.evaluate(()=>fixture.open());
  assert.match(await page.locator(".fsr-summary").first().textContent(),/\p{Script=Han}/u);
  if(process.env.FSR_CHINESE_SCREENSHOT)await page.screenshot({path:process.env.FSR_CHINESE_SCREENSHOT});
  assert.deepEqual(await load("de"),expected(off));
  await page.evaluate(()=>fixture.open());
  await checkEnglish();
  page.once("dialog",dialog=>dialog.dismiss());
  await page.getByRole("button",{name:"Clear local history"}).click();
  assert.ok(await page.locator(".fsr-duration").count());
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"Clear local history"}).click();
  await page.getByText("No stutters recorded yet").waitFor();
  await checkEnglish();
  // A failed launch leaves the saved preference on. Follow the recovery copy.
  await page.evaluate(()=>{
    const ticker=canvas.app.ticker;
    const add=ticker.add;
    ticker.add=()=>{ticker.add=add;throw Error("Synthetic ticker failure")};
  });
  await page.getByRole("button",{name:"Start monitoring"}).click();
  await page.getByText("Click Disable monitoring, then Start monitoring to try again.").waitFor();
  assert.deepEqual(await page.evaluate(()=>fixture.state()),off);
  await page.getByRole("button",{name:"Disable monitoring"}).click();
  await page.getByRole("button",{name:"Start monitoring"}).click();
  assert.deepEqual(await page.evaluate(()=>fixture.state()),on);
  await page.getByRole("button",{name:"Stop monitoring"}).click();
  await page.evaluate(()=>fixture.set(true));
  assert.deepEqual(await page.evaluate(()=>fixture.state()),on);
  await page.evaluate(()=>fixture.set(false));
  assert.deepEqual(await page.evaluate(()=>fixture.state()),off);
  assert.deepEqual(errors,[]);
  console.log("Pass: opt-in, pre-init meter, EN/CN settings and history, fallback, simulated stall, evidence, export and cleanup.");
}finally{await browser.close()}
