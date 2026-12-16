// Optional single-file mirror. Only an explicit user gesture can choose the file or request access.
const PREFIX="fvtt-stutter-log.";
function stored(key,op,value){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open("fvtt-stutter-local-files",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("handles");
    req.onerror=()=>reject(req.error);req.onsuccess=()=>{
      const db=req.result,tx=db.transaction("handles",op==="get"?"readonly":"readwrite"),s=tx.objectStore("handles");
      const r=op==="get"?s.get(key):op==="put"?s.put(value,key):s.delete(key);
      tx.oncomplete=()=>{db.close();resolve(r.result)};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error)};
    };
  });
}
export function fileMirror(getKey,getReport){
  let handle=null,state="未连接",timer=0,pending=false,writing=null,generation=0;
  const supported=typeof globalThis.showSaveFilePicker==="function";
  function hint(set){try{if(set)localStorage.setItem(PREFIX+getKey(),"1");else localStorage.removeItem(PREFIX+getKey())}catch{}}
  async function resume(){
    const key=getKey(),g=generation;if(!key||!supported)return;
    try{if(!localStorage.getItem(PREFIX+key))return;const f=await stored(key,"get");
      if(!f||g!==generation)return;const p=await f.queryPermission({mode:"readwrite"});if(g!==generation)return;
      handle=f;state=p==="granted"?"自动写入":"需重新授权";if(p==="granted")schedule();
    }catch{if(g===generation)state="无法恢复文件连接"}
  }
  async function attach(){
    if(!supported||!getKey())throw Error("当前客户端不能选择本机文件，请使用导出 JSON。");
    const f=state==="需重新授权"&&handle?handle:await globalThis.showSaveFilePicker({id:"fvtt-stutter-log",
      suggestedName:"fvtt-stutter-log.json",types:[{description:"卡顿日志 JSON",accept:{"application/json":[".json"]}}]});
    if(await f.queryPermission({mode:"readwrite"})!=="granted"&&await f.requestPermission({mode:"readwrite"})!=="granted")
      throw Error("未获写入权限，已有本机记录不受影响。");
    const file=await f.getFile();
    if(file.size&&!/^\s*\{\s*"schema"\s*:\s*"fvtt-stutter\/v1"/.test(await file.slice(0,240).text()))throw Error("这个文件不是卡顿日志，请新建一个空的 JSON 文件。");
    generation++;handle=f;state="自动写入";
    try{await stored(getKey(),"put",f);hint(true)}catch{state="仅此次写入"}
    await flush();
    if(state==="写入失败")throw Error("文件未写入；浏览器内仍保留记录。");
  }
  function schedule(){if(!handle||!["自动写入","仅此次写入"].includes(state))return;pending=true;
    if(!timer&&!writing)timer=setTimeout(()=>{void flush()},1500)}
  async function flush(){
    clearTimeout(timer);timer=0;
    if(writing){pending=true;return writing}
    if(!handle||!["自动写入","仅此次写入"].includes(state))return;
    const f=handle,g=generation;pending=false;
    writing=(async()=>{let w;
      try{const text=JSON.stringify(getReport());w=await f.createWritable();
        if(g!==generation){await w.abort();return}await w.write(text);if(g===generation)await w.close();else await w.abort();
      }catch{try{await w?.abort()}catch{}if(g===generation)state="写入失败"}
    })();
    try{await writing}finally{writing=null;if(pending)schedule()}
  }
  async function detach(){generation++;handle=null;state="未连接";pending=false;clearTimeout(timer);timer=0;hint(false);if(getKey())try{await stored(getKey(),"delete")}catch{};await writing}
  return {status:()=>({supported,state}),resume,attach,detach,schedule};
}
