// No listeners until requested. Self-contained for already-open older clients.
export async function armSelectionStack(world, key, mode = "instrumented") {
  if (game.world.id !== world || !game.ready || !canvas.ready) throw Error("目标世界或画布不符");
  if (!["instrumented","native-marker"].includes(mode)) throw Error("未知录制模式");
  const slot = Symbol.for(key), previous = globalThis[slot];
  if (previous && !["expired", "cancelled"].includes(previous.state)) {
    if (previous.mode !== mode) throw Error("已有另一种采样在进行或待收取");
    return previous.brief();
  }
  const board = canvas.app.view, events = canvas.app.renderer.events;
  const {sites, locationOf, functionName, r1} = await import(foundry.utils.getRoute("modules/fvtt-stutter-recorder/scripts/contract.mjs"));
  const session = crypto.randomUUID(), now = () => performance.now();
  const mark = "fvtt.selection." + session;
  const live = {state:"armed", mode, session, result:null, attempts:0, brief() {
    return {session, mode, state:this.state, attempts:this.attempts, chars:this.result?.length ?? 0};
  }};
  let expire, afterEvent, delivery, purge, active, hook;
  const observers = [], undo = [];
  const listen = (obj, name, fn, capture) => obj.addEventListener(name, fn, {capture, passive:true});
  function restore() {
    for (const undoOne of undo.splice(0).reverse()) undoOne();
    window.removeEventListener("pointerdown", bubble, false);
    clearTimeout(afterEvent);
  }
  function detach() {
    restore();
    if (hook != null) { Hooks.off("controlToken", hook); hook = null; }
    window.removeEventListener("pointerdown", start, true);
    window.removeEventListener("pagehide", stop);
    for (const o of observers.splice(0)) o.disconnect();
    clearTimeout(expire); clearTimeout(delivery);
    performance.clearMarks(mark);
  }
  function retain() { clearTimeout(purge); purge = setTimeout(() => {
    if (globalThis[slot] === live) delete globalThis[slot];
  }, 600000); }
  function stop() {
    detach(); active = null; live.state = "cancelled"; retain(); return live.brief();
  }
  live.cancel = stop;
  function patch(obj, key, kind, label, getter = false, accept = null) {
    if (!obj) return;
    let owner = obj, d;
    while (owner && !(d = Object.getOwnPropertyDescriptor(owner, key))) owner = Object.getPrototypeOf(owner);
    const part = getter === "set" ? "set" : getter ? "get" : "value", original = d?.[part];
    if (typeof original !== "function" || !d.configurable) return;
    function measured(...args) {
      const a = active;
      if (!a || !a.ev.eventPhase || (accept && !accept(args))) return Reflect.apply(original, this, args);
      const t = now(); a.calls++;
      const previousPosition = a.position;
      if (kind === "app-position") a.position = {app:functionName(this.constructor?.name),pending:null};
      if (kind === "position-parent" && a.position?.pending?.el === this) {
        const p=a.position.pending; a.position.pending=null;
        if (a.styleIntervals.length<16) {
          try {
            const err={}; Error.captureStackTrace(err,measured);
            a.styleIntervals.push({app:a.position.app,from:r1(p.t),to:r1(t),ms:r1(t-p.t),
              next:sites(err.stack,location.origin).slice(0,5).map(s=>[s.fn,s.file,s.line,s.column])});
          } catch { /* Only record a bounded interval with real call sites. */ }
          a.stackCost+=now()-t;
        }
      }
      try { return Reflect.apply(original, this, args); }
      finally {
        const end = now();
        if (kind === "pixi" && a.boundaries.length < 24) a.boundaries.push([label,r1(t),r1(end)]);
        // Reading a property from the returned CSS declaration can flush styles later.
        // Save such callers as leads, never as the cost of the unobserved property read.
        if (label === "Window.getComputedStyle" && end-t < 4 && a.styleQueries.length < 12) {
          try {
            const err={}; Error.captureStackTrace(err,measured);
            a.styleQueries.push({at:r1(end),callers:sites(err.stack,location.origin).slice(0,4)
              .map(s=>[s.fn,s.file,s.line,s.column])});
          } catch { /* No usable stack in this browser. */ }
          a.stackCost += now()-end;
        }
        if (end - t >= 4 && a.spans.length < 64) {
          try {
            let err;
            if (Error.captureStackTrace) { err = {}; Error.captureStackTrace(err, measured); }
            else err = new Error();
            const callers = sites(err.stack, location.origin).slice(0, 10)
              .map(s => [s.fn, s.file, s.line, s.column]);
            a.spans.push({kind:["pixi","app-position"].includes(kind) ? "boundary" : kind, op:label, target:this === board || args[0] === board ? "#board" : null,
              start:r1(t), end:r1(end), ms:r1(end - t), callers});
          } catch { a.dropped++; } // A diagnostic failure must never replace the caller's return or exception.
          a.stackCost += now() - end;
        } else if (end - t >= 4) a.dropped++;
        if(kind==="app-position") {
          if(a.positions.length<16)a.positions.push({app:a.position.app,start:r1(t),end:r1(end),ms:r1(end-t)});
          a.position=previousPosition;
        }
        if(label==="Window.getComputedStyle"&&a.position)a.position.pending={el:args[0],t:now()};
      }
    }
    Object.defineProperty(owner, key, {...d, [part]:measured});
    undo.push(() => {
      const current=Object.getOwnPropertyDescriptor(owner,key);
      if (current?.[part] === measured) Object.defineProperty(owner, key, {...current,[part]:original});
    });
  }
  function install() {
    for (const [obj, keys] of [[Element.prototype,["getBoundingClientRect","getClientRects","checkVisibility"]],
      [Range.prototype,["getBoundingClientRect","getClientRects"]],
      [Document.prototype,["elementFromPoint","elementsFromPoint"]],[ShadowRoot.prototype,["elementFromPoint","elementsFromPoint"]],
      [window,["getComputedStyle","matchMedia"]],[CSSStyleDeclaration.prototype,["getPropertyValue"]],
      [globalThis.StylePropertyMapReadOnly?.prototype,["get","getAll"]],
      [globalThis.SVGGraphicsElement?.prototype,["getBBox","getScreenCTM"]],
      [Element.prototype,["computedStyleMap","getAnimations"]],[Document.prototype,["getAnimations"]]]) {
      if (!obj) continue;
      for (const k of keys) patch(obj,k,"read",(obj === window ? "Window" : obj.constructor.name) + "." + k);
    }
    for (const [obj, keys] of [[HTMLElement.prototype,["offsetWidth","offsetHeight","offsetLeft","offsetTop","offsetParent","innerText"]],
      [Element.prototype,["clientWidth","clientHeight","clientTop","clientLeft","scrollWidth","scrollHeight","scrollLeft","scrollTop"]],
      [CSSStyleDeclaration.prototype,["cursor","display","width","height","visibility","position","pointerEvents"]],
      [window,["innerWidth","innerHeight","scrollX","scrollY"]],[globalThis.VisualViewport?.prototype,["width","height","offsetLeft","offsetTop"]],
      [MouseEvent.prototype,["offsetX","offsetY","layerX","layerY"]]]) {
      if (!obj) continue;
      for (const k of keys) patch(obj,k,"read",(obj===window?"Window":obj.constructor.name) + "." + k,true);
    }
    for (const k of ["bootstrapEvent","mapPositionToPoint","setCursor"]) patch(events,k,"pixi","PIXI.EventSystem." + k);
    patch(events.rootBoundary,"mapEvent","pixi","PIXI.EventBoundary.mapEvent");
    for (const [obj,keys] of [[HTMLElement.prototype,["focus","blur","showPopover","hidePopover"]],
      [Element.prototype,["animate","scrollIntoView","scroll","scrollTo","scrollBy","replaceChildren","append","remove","setAttribute","removeAttribute"]],
      [window,["scroll","scrollTo","scrollBy"]],
      [globalThis.Animation?.prototype,["play","finish","cancel","commitStyles"]],
      [Node.prototype,["appendChild","insertBefore","removeChild","replaceChild"]],
      [DOMTokenList.prototype,["add","remove","toggle","replace"]],
      [CSSStyleDeclaration.prototype,["setProperty","removeProperty"]]]) {
      if (obj) for (const k of keys) patch(obj,k,"boundary",obj.constructor.name+"."+k);
    }
    for (const k of ["css","style"]) patch(globalThis.jQuery,k,"boundary","jQuery."+k);
    patch(foundry.applications?.api?.ApplicationV2?.prototype,"_updatePosition","app-position","ApplicationV2._updatePosition");
    patch(Node.prototype,"parentElement","position-parent","Node.parentElement",true);
    for (const [obj,keys] of [[Node.prototype,["textContent"]],[Element.prototype,["scrollTop","scrollLeft","innerHTML","className"]],
      [HTMLElement.prototype,["innerText","hidden"]],[CSSStyleDeclaration.prototype,["cssText"]]]) {
      for (const k of keys) patch(obj,k,"boundary",obj.constructor.name+"."+k+" (set)","set");
    }
    patch(globalThis.jQuery?.fn,"css","boundary","jQuery.css (read)",false,
      args => args.length === 1 && (typeof args[0] === "string" || Array.isArray(args[0])));
  }
  function observe(type, callback, options = {}) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return false;
    const o = new PerformanceObserver(list => callback(list.getEntries()));
    o.observe({type,...options}); observers.push(o); return true;
  }
  function nativeEvents(entries) {
    const a = active;
    if (!a) return;
    for (const e of entries) if (e.name === "pointerdown" && Math.abs(e.startTime - a.eventTime) < 2)
      a.nativeEvent = {start:e.startTime, processingStart:e.processingStart, processingEnd:e.processingEnd, duration:e.duration};
  }
  function nativeFrames(entries) {
    const a = active;
    if (!a) return;
    for (const e of entries) if (e.startTime <= (a.exit ?? now()) && e.startTime + e.duration >= a.entry) {
      a.frames.push({start:e.startTime,ms:e.duration,renderStart:e.renderStart,styleAndLayoutStart:e.styleAndLayoutStart,
        scripts:e.scripts.flatMap(s => {
          const loc = locationOf(s.sourceURL);
          return loc ? [{fn:functionName(s.sourceFunctionName),file:loc.file,position:s.sourceCharPosition,
            start:s.startTime,ms:s.duration,layout:s.forcedStyleAndLayoutDuration}] : [];
        }).slice(0,48)});
    }
  }
  function finish(a) {
    if (active !== a) return;
    // Also pick up native entries posted just before the collection timer.
    for (const o of observers) {
      const entries = o.takeRecords(); nativeEvents(entries.filter(e => e.entryType === "event"));
      nativeFrames(entries.filter(e => e.entryType === "long-animation-frame"));
    }
    detach();
    const {ev, ...fields} = a;
    live.result = JSON.stringify({schema:"fvtt-selection-stack/v1", mode, session, world, navigation:performance.timeOrigin,
      isGM:game.user.isGM, measuredAt:new Date(performance.timeOrigin + a.entry).toISOString(),
      ...fields, spans:a.spans.sort((x,y) => x.start - y.start || y.end - x.end), stackCost:r1(a.stackCost)});
    live.state = "done"; active = null; retain();
  }
  function end(a, via) {
    if (!a || a !== active || a.exit != null) return;
    const t = now(); a.exit = t; a.endedBy = via; restore(); a.restoreCost = r1(now() - t);
    if (!a.changes.some(c => c.selected)) { active = null; live.state = "armed"; return; }
    window.removeEventListener("pointerdown", start, true);
    live.state = "collecting"; delivery = setTimeout(() => finish(a), 1500);
  }
  function bubble(e) { if (e === active?.ev) end(active, "window-bubble"); }
  function start(ev) {
    if (active || document.hidden || !ev.isTrusted || ev.target !== board || ev.button !== 0 || ev.isPrimary === false) return;
    const entry = now();
    const a = active = {ev, entry, eventTime:ev.timeStamp, changes:[], spans:[], boundaries:[], styleQueries:[], positions:[],styleIntervals:[],frames:[], nativeEvent:null,
      coverage, calls:0, dropped:0, stackCost:0, selectedBefore:canvas.tokens.controlled.length};
    live.state = "dispatch"; live.attempts++;
    try {
      if (mode === "instrumented") install();
      a.wrapped = undo.length; a.installCost = r1(now() - entry);
      listen(window,"pointerdown",bubble,false); afterEvent = setTimeout(() => end(a,"after-dispatch task"), 0);
    } catch (e) { stop(); throw e; }
  }
  const coverage = {};
  try {
    coverage.event = observe("event",nativeEvents,{durationThreshold:16});
    coverage.longFrame = observe("long-animation-frame",nativeFrames);
    hook = Hooks.on("controlToken",(_token,selected) => {
      if (active?.ev.eventPhase && typeof selected === "boolean") {
        if (selected && !active.changes.some(c=>c.selected)) performance.mark(mark);
        active.changes.push({at:r1(now()),selected});
      }
    });
    listen(window,"pointerdown",start,true);
    listen(window,"pagehide",stop,false);
    expire = setTimeout(() => { stop(); live.state = "expired"; }, 300000);
    globalThis[slot] = live;
  } catch (e) { detach(); throw e; }
  return live.brief();
}

export const SELECTION_KEY = "fvtt-stutter-recorder.selection-stack";
export function selectionChannel() {
  const slot = Symbol.for(SELECTION_KEY);
  const get = id => {
    const t=globalThis[slot];
    if (!t || t.session!==id) throw Error("不是当前录制");
    return t;
  };
  return Object.freeze({
    arm:(mode="instrumented")=>armSelectionStack(game.world.id,SELECTION_KEY,mode),
    status:()=>globalThis[slot]?.brief() ?? null,
    result:id=>{const t=get(id);return t.state==="done"?JSON.parse(t.result):null;},
    cancel:id=>{const t=get(id);return t.state==="done"?t.brief():t.cancel();},
    release:id=>{const t=get(id);if(!["done","cancelled","expired"].includes(t.state))throw Error("尚在录制");delete globalThis[slot];return true;}
  });
}
