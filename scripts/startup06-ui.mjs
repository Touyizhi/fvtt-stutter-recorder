const labels={
  "core-module-bootstrap":"加载本体服务入口","service-configuration":"配置路径、锁、服务与许可状态",
  "service-listen":"绑定端口并初始化地址","world-package-discovery":"发现系统与模组、准备数据模型",
  "world-core-migrate":"迁移本体数据","world-db-connect":"连接世界文档库","world-db-migrate":"检查／迁移世界文档",
  "world-metadata":"准备世界权限、资料包配置和用户记录","world-types":"准备已启用的数据类型",
  "world-pack-connect":"连接资料包、整理资料包目录","world-pack-migrate":"检查／迁移资料包",
  "world-system-migrate":"迁移游戏系统数据","world-hot-reload":"安装本地文件监视",
  "vend-world-documents":"并行读取世界文档","vend-pack-wait":"等待正在更新的资料包","vend-pack-indexes":"读取资料包索引／目录",
  "vend-final-await":"汇总异步文档与更新检查","game-connect":"Game.connect · 建立游戏 Socket 会话",
  "game-data":"Game.getData · 等世界数据回执","game-create":"Game.create · 建立客户端 Game",
  "game-initialize":"Game.initialize · 初始化客户端","game-setup":"Game.setupGame · 装载棋盘和桌面",
  "game-packs":"Game.initializePacks · 初始化资料包","game-documents":"Game.initializeDocuments · 初始化世界文档",
  "game-trees":"Game.initializeTrees · 初始化目录树","game-ui":"Game.initializeUI · 初始化界面",
  "game-canvas":"Game.initializeCanvas · 初始化／绘制画布","game-socket-listeners":"Game.activateSocketListeners · 注册监听并应用缓冲消息"
};
const inputLabels={"board-selected":"同一次按下确实选中棋子","board-pointer-handled":"原生棋盘处理并返回",
  "hud-command-applied":"HUD 命令确实应用"};
const depthLabels={"before-module":"记录器脚本接入前","module-to-ready":"脚本接入 → ready 返回",
  "ready-to-frame":"ready → 可见帧回调","navigation-to-ready":"导航 → ready 返回"};
const add=(tag,text,cls)=>Object.assign(document.createElement(tag),{textContent:text,...(cls?{className:cls}:{})});
const time=ms=>Number.isFinite(ms)?(ms>=1000?(ms/1000).toFixed(2)+" 秒":ms.toFixed(1)+" ms"):"未观察到";
const at=ms=>Number.isFinite(ms)?"导航后 "+time(ms):"未观察到";
function list(parent,items){
  if(!items.length)return;
  const ul=add("ul","");for(const line of items)ul.append(add("li",line));parent.append(ul);
}
function heading(panel,title){panel.append(add("h3",title,"fsr-row"))}
function description(panel,text){panel.append(add("p",text,"fsr-detail"))}
const step=s=>(labels[s.kind]??s.kind)+" · "+(s.state==="skipped"?"未触发":
  time(s.toMs-s.fromMs)+(s.state==="error"?"（报错）":""));

export function startup06Panel(r){
  const panel=add("details","","fsr-detail fsr-startup06");
  const isReload=r.browserKind==="reload",viaJoin=r.fromRoute==="join"&&!isReload;
  const native=r.native,world=native?.world,p=r.page,m=p.marks,b=p.timing,j=r.join;
  const ready=m["ready-dispatch-returned"]??r.local?.throughMs;
  const frame=m["first-visible-raf-after-ready"];
  panel.append(add("summary","启动全程 · "+(isReload?"重载页面":viaJoin?"从加入页进入":"进世界")+
    (Number.isFinite(ready)?" · 导航至 ready "+time(ready):"")));
  description(panel,"相对导航：网页 load "+time(b.loadEventEnd)+" · 画布 ready "+time(m.canvasReady)+" · 首个就绪后可见帧回调 "+time(frame)+"。");
  description(panel,r.interaction?at(r.interaction.toMs)+"："+inputLabels[r.interaction.kind]+"。等待第一次操作的空档不算加载。":
    m["board-pointer-delivered"]!=null?at(m["board-pointer-delivered"])+"：页面收到真实棋盘按下，未验证操作结果。":
    "未确认第一次棋盘操作；帧回调不表示画面已经呈现。");
  if(world){
    heading(panel,"本机服务 · 同一次世界激活");
    description(panel,"服务进程接入至端口就绪："+time(native.stages.find(x=>x.kind==="service-listen")?.toMs-native.fromMs)+
      "；世界激活："+time(world.toMs-world.fromMs)+"。两项是各自测到的区间，不相加。");
    list(panel,world.stages.map(step));
    for(const [key,label] of [["database-open","实际打开的数据库"],["pack-migrate-detail","已进入的资料包迁移调用"]]){
      const g=world.details?.[key];if(!g?.calls)continue;
      description(panel,label+" "+g.calls+" 次，列出最长 "+Math.min(3,g.slowest.length)+" 次："+g.slowest.slice(0,3)
        .map(x=>(x.item??"未标识")+" "+time(x.toMs-x.fromMs)).join("、")+"。");
    }
  }else{
    heading(panel,"服务激活");
    description(panel,r.source==="client-only"?"当前入口是独立客户端；原服务进程未采样。可把获准读取的原生 debug 日志按时间对照。":"这次导航没有对上同进程的世界激活。");
  }
  heading(panel,viaJoin?"加入页到 /game":"这次页面导航");
  if(viaJoin){
    const auth=native?.auths?.filter(x=>x.state==="ok"&&x.toMs<=r.hostNavigationAtMs);
    const sent=j?.submitsAtMs??[];
    if(Number.isFinite(j?.hittableAtMs)||sent.length){
      const parts=[];
      if(sent.length===1){
        if(sent[0]>=j.hittableAtMs&&j.hittableAtMs!=null)parts.push("按钮首次确认可点 → 提交事件 "+time(sent[0]-j.hittableAtMs));
        else parts.push("未确认按钮首次可点，已见提交事件");
        if(r.hostNavigationAtMs>=sent[0])parts.push("提交事件 → 进游戏页 "+time(r.hostNavigationAtMs-sent[0]));
      }else if(sent.length)parts.push("见到 "+sent.length+" 次提交，不指定哪一次通过认证");
      else parts.push("已确认按钮可点，未见原生提交事件");
      description(panel,parts.join("；")+"。可点未核对账号或密钥，提交未必发到服务。");
    }
    description(panel,"加入页加载后到游戏页开始："+time(r.hostNavigationAtMs-r.joinAtMs)+"。"+
      (r.association?.auth==="unique-in-join-interval"&&auth?.length===1
        ? "区间内服务仅见一次成功认证，例程用时 "+time(auth[0].toMs-auth[0].fromMs)+"（按时间候选，不是逐请求绑定）。"
        :"这段间隔的原因未确证，不计作人工等待或卡顿。"));
  }else if(isReload)description(panel,"重载只更换页面。本次没有重新激活世界，也不继承上一次的加入等待。");
  const vend=r.association?.vend==="unique-in-client-data-interval"?
    native?.vends?.find(s=>p.stages.some(x=>x.kind==="game-data"&&s.fromMs>=r.navigationAtMs+x.fromMs&&s.toMs<=r.navigationAtMs+x.toMs)):null;
  if(vend){
    description(panel,"服务准备世界数据 "+time(vend.toMs-vend.fromMs)+"：是落在客户端等回执区间的唯一服务事件，按时间候选对照。");
    list(panel,[...(vend.stages??[])].sort((a,b)=>a.fromMs-b.fromMs).map(step));
  }
  heading(panel,"页面在做什么");
  description(panel,"首个页面探针："+at(p.preloadMs)+"；网页开始交付："+at(b.responseStart)+"；记录器模块："+at(m["module-attached"]??r.local?.attachedMs)+"。");
  list(panel,p.stages.filter(x=>!["game-create","game-setup","game-initialize"].includes(x.kind))
    .sort((a,b)=>a.fromMs-b.fromMs).map(s=>step(s)+"（"+at(s.fromMs)+"）"));
  const hooks=(r.local?.stages??[]).filter(s=>s?.source==="hook-sync").slice(0,3);
  if(hooks.length)list(panel,hooks.map(s=>s.hook+" 回调 · "+(s.owner?.file??s.fn??"未知位置")+
    (s.owner?.line!=null?":"+s.owner.line:"")+" · "+time(s.syncMs)+" 同步（含下游）"));
  const frames=p.frames.filter(x=>x.scripts.length).slice(0,3);
  if(frames.length){
    heading(panel,"浏览器交付的长帧与执行来源");
    list(panel,frames.map(f=>at(f.fromMs)+" · 长帧 "+time(f.durationMs)+"；"+f.scripts.slice(0,2).map(v=>
      v.file+(v.fn?" → "+v.fn:"")+" "+time(v.durationMs)+(v.forcedLayoutMs>0?"（含强制布局 "+time(v.forcedLayoutMs)+"）":"")).join("；")));
  }
  if(r.deep){
    heading(panel,"引擎 · 主线程栈与阶段");
    if(Number.isFinite(r.deep.acceptedAtMs))description(panel,"CDP 实际接受记录："+at(r.deep.acceptedAtMs-r.navigationAtMs)+"。接入之前和段内缺口不填 0。");
    else description(panel,r.deep.state==="conflict"?"已有调试会话，深度入口未接管。":"没拿到已确认的引擎采样开始时间。");
    list(panel,r.deep.intervals.map(x=>{
      const site=x.sites[0],phase=x.phases[0];
      return (depthLabels[x.id]??x.id)+"："+(x.sampleCount??0)+" 个栈样本，已确认栈覆盖 "+time(x.coverage?.cpuCoveredMs)+
        (site?"；实际栈顶 "+(site.site.file??site.site.functionName??site.site.fn??site.site.kind)+" "+site.leafSamples+" 次":"")+
        (phase?"；"+phase.phase+" "+time(phase.overlapUnionMs):"");
    }));
  }
  return panel;
}
