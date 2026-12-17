import {r1} from "./contract.mjs";
import {t,locale} from "./i18n.mjs";
import {validCombatCommand06} from "./combat-flow06.mjs";

const node=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text!=null)el.textContent=text;
  return el;
};
const note=text=>node("p",text,"fsr-note");
const when=stamp=>new Date(stamp).toLocaleTimeString(locale(),{hour12:false});
const since=(row,ms)=>"+"+r1(ms-row.fromMs)+" ms";
function status(row){
  const state=row.state==="rolled"&&row.timeline.rollsWrittenMs===null?"list":row.state;
  return t("Combat.status",{state:t("Combat.state."+state),observed:row.targets.observed,locked:row.targets.locked});
}

function windowGroup(label,items,more){
  const block=node("div",null,"fsr-row");
  block.append(node("b",label));
  if(!items.length)block.append(node("div",t("Combat.noWindow"),"fsr-location"));
  for(const s of items){
    const measure=s.overlapMs===s.ms?t("Combat.sync",{ms:s.ms}):t("Combat.overlap",{overlap:s.overlapMs,ms:s.ms});
    block.append(node("div",
      s.app.class+" #"+s.app.instance+" · "+s.method+(s.partId?" · "+s.partId:"")+" · "+measure,"fsr-location"));
  }
  if(more)block.append(node("div",t("Combat.more",{count:more}),"fsr-location"));
  return block;
}

function windows(row){
  const {windows:w,timeline}=row;
  const root=node("div",null,"fsr-combat-window-work");
  root.append(windowGroup(timeline.finishMs===null?t("Combat.activity"):t("Combat.before"),w.before,w.moreBefore));
  if(timeline.finishMs!==null){
    if(w.afterState==="pending"&&!w.after.length)root.append(note(t("Combat.collecting")));
    else root.append(windowGroup(t("Combat.after"),w.after,w.moreAfter));
    if(w.afterState==="truncated")root.append(note(t("Combat.truncated",{time:since(row,w.throughMs)})));
  }
  root.append(note(t("Combat.timing")));
  return root;
}

function evidence(row){
  const content=node("div",null,"fsr-combat-command-content"),timeline=row.timeline,k=row.targets;
  const events=[["windup",timeline.windupMs],["written",timeline.rollsWrittenMs],["midi",timeline.firstMidiMs],
    [timeline.firstReceiptMs===timeline.firstHpMs?"withHp":"receipt",timeline.firstReceiptMs],
    ["firstHp",timeline.firstHpMs===timeline.firstReceiptMs?null:timeline.firstHpMs],
    ["lastHp",timeline.lastHpMs===timeline.firstHpMs?null:timeline.lastHpMs],["finish",timeline.finishMs]]
    .filter(([,ms])=>ms!==null).sort((a,b)=>a[1]-b[1]);
  if(events.length)content.append(node("p",events.map(([name,ms])=>t("Combat.event."+name)+" "+since(row,ms)).join(" · "),"fsr-summary"));
  const coverage=[t("Combat.locked",{count:k.locked}),k.rolled===null?t("Combat.missingRolls"):t("Combat.rolled",{count:k.rolled}),
    t("Combat.observed",{count:k.observed})];
  content.append(note(coverage.join(" · ")));
  content.append(note(timeline.windupMs===null?t("Combat.noWindup"):t("Combat.origin")));
  if(timeline.rollsWrittenMs===null&&k.rolled!==null)content.append(note(t("Combat.noRollTime")));
  if(row.terminal&&row.terminal!=="done")content.append(note(t("Combat.end."+row.terminal)));
  else if(!row.terminal)content.append(note(t("Combat.awaiting")));
  if(timeline.finishMs!==null&&k.details.some(x=>x.receiptMs>timeline.finishMs))
    content.append(note(t("Combat.late")));
  content.append(windows(row));
  const targets=node("details",null,"fsr-detail fsr-combat-targets");
  targets.append(node("summary",t("Combat.targets",{observed:k.observed,locked:k.locked})));
  for(const x of k.details){
    const result=x.receiptMs===null?t("Combat.missing"):t("Combat.confirmation",{time:since(row,x.receiptMs)})+
      (x.hpWrite?t("Combat.hpChange"):t("Combat.noHpChange"));
    const midi=x.midiMs===null?"":t("Combat.midi",{time:since(row,x.midiMs)})+" · ";
    targets.append(node("div",t("Combat.target",{number:x.ordinal})+" · "+midi+result,"fsr-location"));
  }
  if(k.locked>k.details.length)targets.append(note(t("Combat.limit")));
  content.append(targets);
  return content;
}

export function combatCommand06Panel(rows){
  const list=(Array.isArray(rows)?rows:[rows]).filter(validCombatCommand06);
  if(!list.length)return null;
  const [latest,...older]=list,root=node("details",null,"fsr-detail fsr-combat-command06");
  const title=t("Combat.title");
  root.dataset.combatCommand=latest.id;
  root.append(node("summary",t("Combat.latest")+" · "+title+" · "+status(latest)),
    note(when(latest.at)+" · "+t("Combat.ordinal",{number:latest.ordinal})),evidence(latest));
  for(const row of older){
    const old=node("details",null,"fsr-detail fsr-combat-command-history");
    old.dataset.combatCommand=row.id;
    old.append(node("summary",when(row.at)+" · "+title+" #"+row.ordinal+" · "+status(row)),evidence(row));
    root.append(old);
  }
  return root;
}
