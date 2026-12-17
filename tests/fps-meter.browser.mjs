// Real DOM regression without a Foundry instance.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {chromium, moduleRoot} from "./browser.mjs";
import {dictionary,setLanguage} from "./localization.mjs";
const origin="http://recorder.test";
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
  const page=await browser.newPage({viewport:{width:900,height:600}});
  await page.route(origin+"/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==="/")return route.fulfill({contentType:"text/html; charset=utf-8",
      body:'<!doctype html><html lang="zh"><title>FPS 角标回归</title><link rel="stylesheet" href="/styles/recorder.css"><body></body></html>'});
    if(!/^\/(scripts\/[a-z0-9-]+\.mjs|styles\/recorder\.css)$/.test(path))return route.fulfill({status:404});
    return route.fulfill({contentType:path.endsWith(".css")?"text/css":"text/javascript",
      body:await readFile(new URL(path.slice(1),moduleRoot))});
  });
  await page.goto(origin);
  await page.evaluate(setLanguage,dictionary("cn",moduleRoot));
  const sidebar=await page.evaluate(async()=>{
    const {makeUI}=await import("/scripts/ui.mjs");
    const listeners=new Map();
    window.Hooks={
      on(name,fn){const list=listeners.get(name)??[];listeners.set(name,list);list.push(fn);},
      off(name,fn){const list=listeners.get(name);list.splice(list.indexOf(fn),1);}
    };
    const emit=(name,...args)=>listeners.get(name)?.forEach(fn=>fn(...args));
    const ui=makeUI(),bar=document.createElement("div");
    bar.id="sidebar-content";
    const meter=()=>document.getElementById("fsr-meter");
    const right=()=>innerWidth-meter().getBoundingClientRect().right;
    const toggle=expanded=>{
      bar.classList.toggle("expanded",expanded);
      emit("collapseSidebar",{},!expanded);
    };
    ui.mount();ui.mount();
    const early=right();
    bar.classList.add("expanded");document.body.append(bar);emit("renderSidebar");
    const expanded=right();
    ui.position("bottom-right");toggle(false);
    const collapsed=right();
    ui.position("top-left");const left=meter().getBoundingClientRect().left;toggle(true);
    const leftExpanded=meter().getBoundingClientRect().left;
    ui.unmount();
    const remaining=[...listeners.values()].flat().length;
    ui.position("top-right");ui.mount();
    const remounted=right();toggle(false);
    const after=right();
    ui.unmount();bar.remove();delete window.Hooks;
    const relational=[...document.styleSheets[0].cssRules].some(r=>r.selectorText?.includes(":has(")&&r.selectorText.includes("#fsr-meter"));
    return {early,expanded,collapsed,left,leftExpanded,remaining,remounted,after,relational};
  });
  assert.deepEqual(sidebar,{early:56,expanded:358,collapsed:56,left:96,leftExpanded:96,remaining:0,remounted:358,after:56,relational:false});
  const state=await page.evaluate(async ()=>{
    const {makeUI}=await import("/scripts/ui.mjs");
    window.foundry={applications:{api:{ApplicationV2:class {
      render(options){document.body.dataset.opened=String(options.force)}
    }}}};
    const ui=makeUI();ui.mount();ui.mount();
    const meter=document.getElementById("fsr-meter"),number=meter.querySelector("b"),text=number.firstChild;
    const initial={text:number.textContent,nodeType:text.nodeType,corner:meter.dataset.corner,count:document.querySelectorAll("#fsr-meter").length};
    const observer=new MutationObserver(()=>{});
    observer.observe(number,{subtree:true,childList:true,characterData:true});
    function frame(fps,source){
      ui.frames(fps,source);
      return {shown:number.textContent,sameText:number.firstChild===text,source:meter.dataset.source,title:meter.title,
        mutations:observer.takeRecords().map(r=>[r.type,r.target===text])};
    }
    const updates=[frame(144,"页面"),frame(141,"页面"),frame(141,"页面"),frame(null,"页面"),
      frame(null,"页面"),frame(141,"棋盘"),frame(141,"页面")];
    observer.disconnect();
    ui.position("bottom-left");ui.unmount();ui.frames(99,"棋盘");
    const stopped={connected:meter.isConnected,shown:number.textContent};
    ui.mount();
    const next=document.getElementById("fsr-meter"),nextNumber=next.querySelector("b"),nextText=nextNumber.firstChild;
    const remount={freshText:nextText!==text,initial:nextNumber.textContent,corner:next.dataset.corner};
    ui.frames(141,"棋盘");
    Object.assign(remount,{shown:nextNumber.textContent,sameText:nextNumber.firstChild===nextText,oldShown:number.textContent});
    return {initial,updates,stopped,remount};
  });
  const frame=(shown,source,changed)=>({shown,sameText:true,source,title:source+"实时帧率 · 点击查看最近一次卡顿",
    mutations:changed?[["characterData",true]]:[]});
  assert.deepEqual(state.initial,{text:"—",nodeType:3,corner:"top-right",count:1});
  assert.deepEqual(state.updates,[frame("144","页面",true),frame("141","页面",true),frame("141","页面",false),
    frame("—","页面",true),frame("—","页面",false),frame("141","棋盘",true),frame("141","页面",false)]);
  assert.deepEqual(state.stopped,{connected:false,shown:"141"});
  assert.deepEqual(state.remount,{freshText:true,initial:"—",corner:"bottom-left",shown:"141",sameText:true,oldShown:"141"});
  const button=page.getByRole("button",{name:"实时帧率，查看最近一次卡顿"});
  assert.match(await button.innerText(),/141\s*FPS/);
  assert.equal(await button.evaluate(el=>getComputedStyle(el).bottom),"8px");
  await button.click();
  assert.equal(await page.locator("body").getAttribute("data-opened"),"true");
  if(process.env.FSR_FPS_METER_SCREENSHOT)await page.screenshot({path:process.env.FSR_FPS_METER_SCREENSHOT});
  console.log("FPS 角标：侧栏开合、四角定位、停采解绑与重挂、原地换值、来源和点击通过。");
}finally{await browser.close()}
