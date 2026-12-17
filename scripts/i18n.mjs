import {displayOwner as recordedOwner,KINDS} from "./contract.mjs";

// init registers keys; V13 loads the client's dictionary and English fallback later.
export const key = name => "FVTTStutter."+name;
export const translationsReady = () => !!globalThis.game?.i18n?.has(key("Panel.title"));
export const t = (name,data) => data===undefined
  ? game.i18n.localize(key(name)) : game.i18n.format(key(name),data);
export const locale = () => ["cn","zh","zh-cn"].includes(game.i18n.lang.toLowerCase()) ? "zh-CN" : "en-US";

// These strings are part of existing v1 recordings, not input from a user.
// Look up only an exact known label. Never translate an identifier, path or stack frame.
export function label(value){
  if(!value || locale()==="zh-CN")return value;
  if(value.startsWith("引擎"))return t("Summary.engine",{phase:label(value.slice(2))});
  const id=tokens.get(value);
  return id?t("Label."+id):value;
}
export function displayOwner(site){
  if(!site)return label(recordedOwner(site));
  const name=label(KINDS[site.kind]??KINDS.unknown);
  return site.kind==="module"||site.kind==="system"?name+" "+site.packageId:name;
}

const tokens=new Map([
  ["页面","page"],["棋盘","canvas"],["游戏中","playing"],["载入世界脚本","loading"],["模组接入前","before"],
  ["世界初始化","init"],["准备世界","setup"],["世界就绪","ready"],["棋盘初始化","canvasInit"],["棋盘就绪","canvasReady"],
  ["离开棋盘","canvasExit"],["镜头移动","pan"],["选棋","select"],["指定目标","target"],["棋子 HUD","hud"],
  ["更新棋子","tokenUpdate"],["更新角色","actorUpdate"],["更新战斗","combatUpdate"],["重绘战斗追踪器","tracker"],
  ["发起动作／施法","activity"],["动作使用完成","afterActivity"],["伤害掷骰","damageRoll"],["开始应用伤害","preDamage"],
  ["应用伤害","damage"],["构建掷骰配置","rollConfig"],["完成掷骰配置","afterRollConfig"],
  ["主线程长任务","longTask"],["连续慢帧","slowFrames"],["恢复后首帧等待","returnWait"],["棋盘慢帧","canvasFrame"],
  ["页面慢帧","pageFrame"],["浏览器长动画帧","longFrame"],["切回窗口后首帧","firstFrame"],["切回窗口附近","nearFocus"],
  ["诊断面板","panel"],["指针按下","press"],["右键菜单","contextMenu"],["右键","rightClick"],["右键输入附近","nearRight"],
  ["棋盘右键","canvasRight"],["打开人物卡","sheetOpen"],["同一慢段内多项操作","multiple"],["操作未知","unknownAction"],
  ["直接证据","direct"],["仅时间相关","related"],["未知","unknown"],["单次定时任务","timer"],
  ["布局","layout"],["样式计算","style"],["绘制前准备","prepaint"],["绘制记录","paint"],["合成提交","composite"],
  ["次要 GC","minorGC"],["主要 GC","majorGC"],
  ["世界文档初始化","documents"],["初始化界面","ui"],["构建文档集合","collection"],["棋盘感知刷新","perception"],
  ["重算视野","vision"],["准备战斗追踪器","combatTracker"],["画布渲染提交","canvasRender"],
  ["模组","module"],["游戏系统","system"],["Foundry 本体","core"],["运行库","library"],["记录器自身","recorder"],
  ["浏览器","browser"],["来源未知","unknownSource"],["归属未知","unknownOwner"],
  ["本机","local"],["等待世界身份","waiting"],["本机浏览器","browserStore"],["仅当前页面（本机存储不可用）","noStore"],
  ["仅当前页面（写入失败）","writeFailed"]
]);
