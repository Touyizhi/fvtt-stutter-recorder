import {ID,VERSION,locationOf} from "./contract.mjs";

const LOCAL="https://local.invalid";
const sourceType=new Set(["await","promise-then","promise-catch","promise-finally","async-function","timer","post-message","microtask","engine-async-parent"]);
const pathFact=new Set(["strong-path","no-confirmed-path","scope-limited"]);
const graphFact=new Set(["indexed","budget-limited"]);
const treeFact=new Set(["available","budget-limited"]);
const holderType=new Set(["object","closure"]);
const stoppedReason=new Set(["snapshot-budget","transport-budget","graph-budget","worker-budget","worker-unavailable",
  "snapshot-unavailable","memory-preflight","timeout","cancelled","parse-failed","unsupported-format","isolate-changed","unavailable"]);
const count=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;
const coord=n=>Number.isSafeInteger(n)&&n>=1&&n<=100_000_000?n:null;
const pick=(v,values)=>values.has(v)?v:null;
const rows=(x,max)=>Array.isArray(x)?x.slice(0,max):[];

function script(s){
  if(typeof s?.file!=="string"||s.file.length>310)return null;
  // Reclassify a relative script path. Do not trust a supplied owner label,
  // display name, URL, source text or inferred function name.
  const loc=locationOf(LOCAL+"/"+s.file,LOCAL,"");
  if(loc?.file!==s.file)return null;
  return {kind:loc.packageId===ID?"recorder":loc.kind,packageId:loc.packageId,file:loc.file,
    line:coord(s.line),column:coord(s.column)};
}

function retained(result){
  const b=result.baseline??result;
  const compare=result.state==="compared"&&!!result.baseline;
  const stage=compare?"compared":result.baseline?"capture-only":"captured";
  const groups=rows(b.groups,6).map((g,i)=>{
    const h=g?.holder,holder=script(h?.site),objectCount=count(g?.objects);
    let comparison=null;
    if(compare){
      const same=rows(result.groups,6).find(x=>x?.cohort===g?.cohort);
      const checked=count(same?.checked,2048),present=count(same?.present,2048);
      if(objectCount!=null&&checked!=null&&present!=null&&present<=checked&&checked<=objectCount)
        comparison={checked,present,absentAfterGc:checked-present};
    }
    return {group:i+1,objectCount,shallowBytes:count(g?.shallowBytes),
      allocationSite:script(g?.allocatedAt),objectDefinition:script(g?.definedAt),
      retainingSite:holder?{definition:holder,type:pick(h.type,holderType)}:null,
      pathEvidence:pick(g?.fate,pathFact),comparison};
  });
  return {treatment:"js-retention",stage,
    ...(stage==="capture-only"?{comparisonStoppedBecause:pick(result.state,stoppedReason)}:{}),
    firstGraph:{nodes:count(b.graph?.nodes),edges:count(b.graph?.edges),snapshotBytes:count(b.snapshotBytes),
      paths:pick(b.graph?.paths,graphFact),allocationTree:pick(b.graph?.allocationTree,treeFact),
      trackedObjects:count(b.trackedObjects),locatedAllocations:count(b.locatedObjects),
      newObjectsWithoutAllocation:count(b.newWithoutAllocation),omittedGroups:count(b.groupsOmitted),clipped:b.groupsClipped===true},
    ...(compare?{comparisonGraph:{snapshotBytes:count(result.snapshotBytes),scope:"selected-object-counts-after-gc"}}:{}),
    groups,limits:["对象定义不是分配位置，持有路径上的定义不是写入引用的语句。",
      "记录的是一条已观察到的引用路径，不判定唯一持有者。两图比较只涵盖列出组里实际核对的对象。",
      "浅层大小不是释放量；这项诊断会主动回收，不用于衡量游戏操作耗时。"]};
}

export function canShareDepth06(r){
  return r?.mode==="async-probe"&&r.state==="async-hit"||
    r?.mode==="retention-compare"&&
      (r.state==="allocation-only"||r.state==="captured"||r.state==="compared"||r.baseline?.state==="captured");
}

// Generate only an allowlisted conclusion. No general serialization of
// renderer fields, DOM text, snapshots, identity tokens, filenames supplied
// by forms, raw property names or absolute URLs.
export function depth06Conclusion(r){
  if(!canShareDepth06(r))return null;
  const base={schema:"fvtt-stutter-isolated-conclusion/1",recorderVersion:VERSION};
  if(r.mode==="async-probe")return {...base,treatment:"v8-async-parent",stage:"breakpoint-hit-and-resumed",
    hit:script(r.hit),parentAvailable:r.parentAvailable===true,remainingParentNotInline:r.parentNotInline===true,
    parents:rows(r.parents,5).map(p=>({kind:pick(p?.kind,sourceType),top:script(p?.top),
      related:rows(p?.related,4).map(script).filter(Boolean),remainingParentNotInline:p?.parentNotInline===true})),
    limits:["父栈只来自本次 V8 断点；未取到时不从时间接近倒推。",
      "断点暂停和恢复不用于衡量游戏操作耗时。"]};
  if(r.state==="allocation-only"){
    const a=r.sampling;
    return {...base,treatment:"v8-allocation-sample",stage:"allocation-only",
      sampleCount:count(a?.sampleCount),sampledSizesSumBytes:count(a?.sampledSizesSumBytes),
      unknownSources:count(a?.unknownSourceCount),samplingIntervalBytes:count(a?.samplingIntervalBytes),
      sources:rows(a?.sites,8).flatMap(x=>{
        const location=script(x?.site);
        return location?[{location,sampleCount:count(x?.sampleCount),sampledSizesSumBytes:count(x?.sampledSizesSumBytes)}]:[];
      }),limits:["保留图未启动；只列 V8 分配抽样，不定位当前持有者、不衡量泄漏或完整分配量。"]};
  }
  return {...base,...retained(r)};
}

export function downloadDepth06Conclusion(result){
  const payload=depth06Conclusion(result);
  if(!payload)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)+"\n"],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url;link.download="fvtt-stutter-"+payload.treatment+"-conclusion.json";link.click();
  setTimeout(()=>URL.revokeObjectURL(url),3500);
}
