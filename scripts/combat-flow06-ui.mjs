import {r1} from "./contract.mjs";
import {validCombatCommand06} from "./combat-flow06.mjs";

const TITLE="武臣：收刀";
const node=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text!=null)el.textContent=text;
  return el;
};
const note=text=>node("p",text,"fsr-note");
const when=t=>new Date(t).toLocaleTimeString("zh-CN",{hour12:false});
const since=(row,t)=>"+"+r1(t-row.fromMs)+" ms";
const state={windup:"起手中",rolled:"骰值已写入",settling:"结算中",done:"已结算",incomplete:"未确认完整结算"};
const endings={
  "done-partial":"已见账本结算标记，但没有确认所有锁定目标的投骰和回执。",
  "monitor-stopped":"停采前未见结算标记。","page-hidden":"页面转入后台前未见结算标记。",
  "combat-ended":"战斗结束或重置前未见结算标记。","release-replaced":"账本换为另一笔释放前未见结算标记。",
  "observation-timeout":"30 秒观测窗内未见结算标记。","capacity":"并行的战斗观测超过容量，未见本次结算标记。"
};

const status=row=>(row.state==="rolled"&&row.timeline.rollsWrittenMs===null?"已见投骰名单":state[row.state])+
  " · "+row.targets.observed+"/"+row.targets.locked+" 已回执";

function windowGroup(label,items,more){
  const block=node("div",null,"fsr-row");
  block.append(node("b",label));
  if(!items.length)block.append(node("div","未留存该段的窗口同步边界。","fsr-location"));
  for(const s of items){
    const measure=s.overlapMs===s.ms?s.ms+" ms 同步":s.overlapMs+" ms 相交 / 整段 "+s.ms+" ms 同步";
    block.append(node("div",
      s.app.class+" #"+s.app.instance+" · "+s.method+(s.partId?" · "+s.partId:"")+" · "+measure,"fsr-location"));
  }
  if(more)block.append(node("div","另有至少 "+more+" 项同段边界未列出。","fsr-location"));
  return block;
}

function windows(row){
  const {windows:w,timeline:t}=row;
  const root=node("div",null,"fsr-combat-window-work");
  root.append(windowGroup(t.finishMs===null?"截至当前观测的窗口工作":"结算完成前 · 窗口工作",w.before,w.moreBefore));
  if(t.finishMs!==null){
    if(w.afterState==="pending"&&!w.after.length)root.append(note("仍在收集结算完成后的窗口工作。"));
    else root.append(windowGroup("结算完成后 · 窗口工作",w.after,w.moreAfter));
    if(w.afterState==="truncated")root.append(note("完成后的窗口观测在 "+since(row,w.throughMs)+" 截止。"));
  }
  root.append(note("窗口工作只按时间对照，不归给这笔收刀。外层与部件的同步边界可能重叠，不能相加。"));
  return root;
}

function evidence(row){
  const content=node("div",null,"fsr-combat-command-content"),t=row.timeline,k=row.targets;
  const events=[["账本起手",t.windupMs],["骰值写入",t.rollsWrittenMs],["Midi 开始应用目标伤害",t.firstMidiMs],
    [t.firstReceiptMs===t.firstHpMs?"首个回执含 HP 更新":"首个目标回执",t.firstReceiptMs],
    ["首次 HP 更新",t.firstHpMs===t.firstReceiptMs?null:t.firstHpMs],
    ["最后一次 HP 更新",t.lastHpMs===t.firstHpMs?null:t.lastHpMs],["账本结算标记",t.finishMs]]
    .filter(([,ms])=>ms!==null).sort((a,b)=>a[1]-b[1]);
  if(events.length)content.append(node("p",events.map(([name,ms])=>name+" "+since(row,ms)).join(" · "),"fsr-summary"));
  const coverage=["锁定 "+k.locked+" 个目标",k.rolled===null?"投骰名单未观测":"投骰 "+k.rolled+" 个目标","收到 "+k.observed+" 个目标的同次回执"];
  content.append(note(coverage.join(" · ")));
  if(t.windupMs===null)content.append(note("未观测到起手；时间从本页第一个账本信号算起。"));
  else content.append(note("计时从锁定账本开始，不包含确认按钮和此前的动作工作流。"));
  if(t.rollsWrittenMs===null&&k.rolled!==null)content.append(note("可见投骰名单，未观测到骰值写入时刻。"));
  if(row.terminal&&endings[row.terminal])content.append(note(endings[row.terminal]));
  else if(!row.terminal)content.append(note("尚未观察到结算标记。"));
  if(t.finishMs!==null&&k.details.some(x=>x.receiptMs>t.finishMs))
    content.append(note("本页在结算标记之后才收到部分回执；时间保留观察顺序。"));
  content.append(windows(row));
  const targets=node("details",null,"fsr-detail fsr-combat-targets");
  targets.append(node("summary","逐目标回执 · "+k.observed+"/"+k.locked));
  for(const x of k.details){
    const result=x.receiptMs===null?"未观察到回执":"回执 "+since(row,x.receiptMs)+(x.hpWrite?"（含 HP／临时 HP 更新）":"（未见 HP 字段变化）");
    targets.append(node("div","目标 #"+x.ordinal+" · "+(x.midiMs===null?"":"Midi 应用 "+since(row,x.midiMs)+" · ")+result,"fsr-location"));
  }
  if(k.locked>k.details.length)targets.append(note("目标超过逐项显示容量；上方计数包含所有已观测目标。"));
  content.append(targets);
  return content;
}

export function combatCommand06Panel(rows){
  const list=(Array.isArray(rows)?rows:[rows]).filter(validCombatCommand06);
  if(!list.length)return null;
  const [latest,...older]=list,root=node("details",null,"fsr-detail fsr-combat-command06");
  root.dataset.combatCommand=latest.id;
  root.append(node("summary","最近战斗操作 · "+TITLE+" · "+status(latest)),
    note(when(latest.at)+" · 本页第 "+latest.ordinal+" 笔"),evidence(latest));
  for(const row of older){
    const old=node("details",null,"fsr-detail fsr-combat-command-history");
    old.dataset.combatCommand=row.id;
    old.append(node("summary",when(row.at)+" · "+TITLE+" #"+row.ordinal+" · "+status(row)),evidence(row));
    root.append(old);
  }
  return root;
}
