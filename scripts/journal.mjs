import {ID,VERSION} from "./contract.mjs";
import {ObservationHistory,withDesktop} from "./observation.mjs";
import {validWorldLoad,WORLD_LOAD_BYTES} from "./world-load.mjs";
import {OPERATION_LIMIT,OPERATION_BYTES,validOperation,operationBytes} from "./operation-trace.mjs";
import {validStartup06,STARTUP06_BYTES} from "./startup06.mjs";
import {validCombatCommand06,COMBAT_COMMAND06_LIMIT} from "./combat-flow06.mjs";
export const LIMIT=20,MAX_BYTES=192*1024;
const COMBAT_BYTES=48*1024;
const weight=s=>new TextEncoder().encode(s).byteLength;
export class Journal {
  constructor(){this.list=[];this.rolls=[];this.operations=[];this.combatCommands=[];this.worldLoad=null;this.startup=null;this.startupText=null;this.key=null;this.store=null;this.timer=0;this.dirty=false;this.evicted=0;this.mode="等待世界身份";this.cache=new WeakMap();this.observation=new ObservationHistory()}
  bind(world,user,store){
    if(!world||!user||this.key)return;
    this.key=ID+".v1."+encodeURIComponent(world)+"."+encodeURIComponent(user);
    try{
      this.store=store??window.localStorage;
      const raw=this.store.getItem(this.key);
      if(raw){const v=JSON.parse(raw);
        if(v.schema===1&&Array.isArray(v.incidents)){
          this.evicted+=Number.isSafeInteger(v.evicted)?v.evicted:0;
          const saved=v.incidents.filter(x=>x&&typeof x.id==="string"&&typeof x.summary==="string"&&x.coverage&&Array.isArray(x.callbacks)).slice(0,LIMIT);
          this.list=this.list.concat(saved);this.trim();
          for(const r of [...(Array.isArray(v.rollWindows)?v.rollWindows:[])].slice(0,8).reverse())
            if(typeof r?.id==="string"&&r.opening&&r.input&&r.evidence)this.keepRoll(r);
          for(const r of (Array.isArray(v.operations)?v.operations:[]).slice(0,OPERATION_LIMIT).reverse())
            if(!this.operations.some(p=>p.id===r?.id))this.keepOperation(r);
          for(const r of (Array.isArray(v.combatCommands)?v.combatCommands:[]).slice(0,COMBAT_COMMAND06_LIMIT).reverse())
            if(!this.combatCommands.some(p=>p.id===r?.id))this.keepCombatCommand06(r);
          if(validWorldLoad(v.worldLoad)&&(!this.worldLoad||this.worldLoad.navigationAtMs<v.worldLoad.navigationAtMs)&&
            weight(JSON.stringify(v.worldLoad))<=WORLD_LOAD_BYTES)this.worldLoad=v.worldLoad;
          if(v.startup&&(!this.startup||v.startup.navigationAtMs>this.startup.navigationAtMs))this.keepStartup(v.startup);
        }}
      this.mode="本机浏览器";
    }catch{this.mode="仅当前页面（本机存储不可用）"}
    if(this.store)this.observation.bind(this.key,this.store);
    if(this.dirty)this.schedule();
  }
  trim(){
    this.list.sort((a,b)=>b.at.localeCompare(a.at));let bytes=128;
    this.list=this.list.filter((e,i)=>{
      let size=this.cache.get(e);if(!size){size=weight(JSON.stringify(e))+1;this.cache.set(e,size)}
      bytes+=size;const keep=i<LIMIT&&bytes<=MAX_BYTES;if(!keep)this.evicted++;return keep;
    });
  }
  add(rows){if(!rows.length)return;this.list=[...rows,...this.list];this.trim();this.dirty=true;this.schedule()}
  reviseDesktop(rows,samples){
    this.revise(rows,r=>withDesktop(r,samples));
  }
  revise(rows,transform){
    const ids=new Set(rows.map(r=>r.id));let changed=false;
    this.list=this.list.map(r=>{
      const next=ids.has(r.id)?transform(r):r;changed||=r!==next;return next;
    });
    if(changed){this.trim();this.dirty=true;this.flush()}
  }
  keepRoll(row){let bytes=0;this.rolls=[row,...this.rolls.filter(r=>r.id!==row.id)].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,8).filter(r=>{
    let size=this.cache.get(r);if(!size){size=weight(JSON.stringify(r))+1;this.cache.set(r,size)}
    bytes+=size;return bytes<=40*1024;
  })}
  addRoll(row){this.keepRoll(row);this.dirty=true;this.schedule()}
  keepOperation(row){
    if(!validOperation(row))return;
    const bytes=operationBytes(row);if(bytes>OPERATION_BYTES)return;
    this.cache.set(row,bytes);
    let total=0;
    this.operations=[row,...this.operations.filter(x=>x.id!==row.id)].sort((a,b)=>b.at.localeCompare(a.at))
      .slice(0,OPERATION_LIMIT).filter(r=>{total+=this.cache.get(r)??operationBytes(r);return total<=OPERATION_BYTES});
    this.dirty=true;this.schedule();
  }
  keepWorldLoad(row){
    if(!validWorldLoad(row)||this.worldLoad?.navigationAtMs>row.navigationAtMs||weight(JSON.stringify(row))>WORLD_LOAD_BYTES)return;
    this.worldLoad=row;this.dirty=true;this.schedule();
  }
  keepCombatCommand06(row){
    if(!validCombatCommand06(row))return false;
    const bytes=weight(JSON.stringify(row));if(bytes>COMBAT_BYTES)return false;
    this.cache.set(row,bytes);
    let totals=0;
    this.combatCommands=[row,...this.combatCommands.filter(x=>x.id!==row.id)].sort((a,b)=>b.at.localeCompare(a.at))
      .slice(0,COMBAT_COMMAND06_LIMIT).filter(x=>{totals+=this.cache.get(x)??weight(JSON.stringify(x));return totals<=COMBAT_BYTES});
    this.dirty=true;this.schedule();return true;
  }
  keepStartup(row){
    if(!validStartup06(row)||this.startup?.navigationAtMs>row.navigationAtMs)return false;
    const txt=JSON.stringify(row);
    if(txt===this.startupText||weight(txt)>STARTUP06_BYTES)return false;
    this.startup=row;this.startupText=txt;this.dirty=true;this.schedule();return true;
  }
  schedule(){if(this.timer||!this.key||!this.store)return;this.timer=setTimeout(()=>this.flush(),1200)}
  flush(){clearTimeout(this.timer);this.timer=0;if(!this.dirty||!this.store||!this.key)return;
    try{this.store.setItem(this.key,JSON.stringify({schema:1,version:VERSION,evicted:this.evicted,incidents:this.list,rollWindows:this.rolls,operations:this.operations,
      combatCommands:this.combatCommands,
      ...(this.worldLoad?{worldLoad:this.worldLoad}:{}),...(this.startup?{startup:this.startup}:{})}));this.dirty=false;this.mode="本机浏览器"}
    catch{this.mode="仅当前页面（写入失败）"}}
  clear(at=Date.now()){this.list=[];this.rolls=[];this.operations=[];this.combatCommands=[];this.worldLoad=null;this.startup=null;this.startupText=null;this.evicted=0;this.dirty=true;this.observation.clear(at);this.flush()}
}
