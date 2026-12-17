export const ID = "fvtt-stutter-recorder", VERSION = "0.7.0";
export const LABELS = Object.freeze({
  init: "世界初始化", setup: "准备世界", ready: "世界就绪", canvasInit: "棋盘初始化", canvasReady: "棋盘就绪",
  canvasTearDown: "离开棋盘", canvasPan: "镜头移动", controlToken: "选棋", targetToken: "指定目标", renderTokenHUD: "棋子 HUD",
  updateToken: "更新棋子", updateActor: "更新角色", updateCombat: "更新战斗", renderCombatTracker: "重绘战斗追踪器",
  "dnd5e.preUseActivity": "发起动作／施法", "dnd5e.postUseActivity": "动作使用完成", "dnd5e.rollDamageV2": "伤害掷骰",
  "dnd5e.preApplyDamage": "开始应用伤害", "dnd5e.applyDamage": "应用伤害",
  "dnd5e.buildRollConfig":"构建掷骰配置", "dnd5e.postBuildRollConfig":"完成掷骰配置"
});
export const CORNERS = {"top-right":"右上","top-left":"左上","bottom-right":"右下","bottom-left":"左下"};
export const r1 = n => Math.round(n * 10) / 10;
export const overlap = (a,b,c,d) => Math.max(0,Math.min(b,d)-Math.max(a,c));
export const boundedText = (v, re, n) => typeof v === "string" && v.length <= n && re.test(v) ? v : null;
export const functionName = v => boundedText(v,/^(?:(?:async|bound|new|get|set) )*[\p{L}\p{N}_$#.<>:\-]+(?: \[as [\w$]+\])?$/u,110);
const fileRe = /^(?:(?:modules|systems)\/([a-z0-9][a-z0-9_-]{0,95})\/|(?:scripts|common|client|libraries|lib|vendor|v12)\/)[\p{L}\p{N}_.@+ /-]{1,210}\.(?:[cm]?js|wasm)$/u;
export function locationOf(raw, origin=globalThis.location?.origin, prefix=globalThis.ROUTE_PREFIX??"") {
  if (!raw || !origin) return null;
  let url; try {url=new URL(raw,origin)} catch {return null}
  if (url.origin !== origin || !/^https?:$/.test(url.protocol)) return null;
  // Never retain an origin, query, hash, world path, resource name or an arbitrary URL.
  const base=String(prefix).replace(/^\/+|\/+$/g,"");
  if(base&&!url.pathname.startsWith("/"+base+"/"))return null;
  const file=url.pathname.slice(base?base.length+2:1), m=fileRe.exec(file);
  if (!m || file.includes("..")) return null;
  const kind = m[1] ? (file.startsWith("modules/")?"module":"system")
    : /^(?:client|common)\/|^scripts\/foundry(?:\.min)?\.[cm]?js$/.test(file)?"core":"library";
  return {kind, packageId:m[1]??(kind==="core"?"foundry":"browser-library"),file};
}
export function sites(stack,origin) {
  const out=[];
  for(const line of String(stack??"").split("\n").slice(1,20)){
    const m=line.trim().match(/^at\s+(?:(.*?)\s+\()?((?:https?:\/\/)[^\s()]+?):(\d+):(\d+)\)?$/);
    if(!m)continue;
    const loc=locationOf(m[2],origin);
    if(!loc || loc.packageId===ID)continue;
    out.push({...loc,fn:functionName(m[1])??null,line:+m[3],column:+m[4]});
  }
  return out;
}
export function registrationSite(frames) {
  // Skip ONLY Foundry's registration trampoline; never search outwards for a preferred mod.
  return frames.find(s => !(s.kind==="core" && /(?:^|\.)(?:on|once)$/.test(s.fn??""))) ?? null;
}
export class Ring {
  constructor(cap) {this.cap=cap;this.data=new Array(cap);this.reset()}
  reset(){this.i=0;this.n=0;this.lost=0;this.lostThrough=-Infinity;this.data.fill(undefined)}
  push(v){if(this.n===this.cap){this.lost++; const old=this.data[this.i];this.lostThrough=Math.max(this.lostThrough,old.end??old.t??0)}else this.n++;
    this.data[this.i]=v;this.i=(this.i+1)%this.cap}
  values(){const a=[];for(let j=0;j<this.n;j++)a.push(this.data[(this.i-this.n+j+this.cap)%this.cap]);return a}
}
export const KINDS={module:"模组",system:"游戏系统",core:"Foundry 本体",library:"运行库",recorder:"记录器自身",browser:"浏览器",unknown:"来源未知"};
export function displayOwner(loc){return loc?loc.kind==="module"||loc.kind==="system"?KINDS[loc.kind]+" "+loc.packageId:KINDS[loc.kind]:"归属未知"}
