# FVTT 卡顿记录器 · Stutter Recorder

选中棋子、打开角色卡或掷骰时，画面停了一下？在发生卡顿的客户端点 **FPS**，查看刚才那段时间里，输入等了多久、哪些回调在执行、哪些窗口在刷新。

**Foundry VTT 13.351** · 中文界面 · 无必装前置 · 默认关闭监测 · [English quick start](#english-quick-start)

## 安装

在 Foundry 设置页选择「附加模组 → 安装模组」，把这一行粘贴到 **Manifest URL**：

```text
https://github.com/qweasadfeng/fvtt-stutter-recorder/releases/latest/download/module.json
```

也可从 [Releases](https://github.com/qweasadfeng/fvtt-stutter-recorder/releases/latest) 下载以 `fvtt-stutter-recorder-` 开头的安装 ZIP，解压到用户数据目录的 `Data/modules/`。确认路径是 `Data/modules/fvtt-stutter-recorder/module.json`，不要多套一层。GitHub 自动生成的 Source code 压缩包不是安装包。

## 抓一次卡顿

1. GM 在世界的「管理模组」启用 **FVTT 卡顿记录器**。刚升级过的客户端请完整重载一次。
2. **谁卡谁开**：在该客户端进入「配置设定 → 模组设定 → FVTT 卡顿记录器」，勾选「本客户端实时监测」并保存。右上角出现 FPS。也可以从「查看最近卡顿」打开面板，点「开启监测」。
3. 重复刚才的操作。卡顿后点击 FPS，若显示「正在补齐」，等后续记录收齐再看。下拉框可切换最近的卡顿。
4. 点击「停止监测」即可移除角标、停止采集。历史仍可从设置里的「查看最近卡顿」打开。需要交给别人分析时，点「导出 JSON」。

监测开关保存在本客户端。新安装默认关闭，之前明确保存的选择会沿用。想排查进入世界时的卡顿，请先开启监测再重载页面。没开监测时发生的操作无法事后补录。

## 怎么读报告

例如，点掷骰后过了 180 ms 才能操作。若按下事件排队用了 160 ms，先查点击前已经在做的工作；若排队只有 1 ms、窗口同步构建用了 160 ms，先看构建阶段的调用。两种情况的手感可能相同。

| 面板信息 | 能说明什么 |
| --- | --- |
| 最近卡顿 | 发生停顿的时间段。重叠信号合并，不把同一段等待加两遍。 |
| 近期走势 | 棋盘或页面的帧率、慢帧和后台空档。隐藏页面的时间不计为掉帧。 |
| 最近操作、最近骰窗 | 在能关联到同一次输入时，区分排队、同步执行和按钮最迟可点击的时刻。未观察到的阶段保持未知。 |
| 耗时入口与证据 | 同步计时可能包含下游工作。仅时间相关的模组不一定是根因。 |

通用帧率和慢帧记录不依赖规则系统。骰窗等专项记录取决于实际窗口和调用路径，开发时使用 dnd5e 5.2.5、Midi-QOL 13.0.63。未声明支持 V14。安装包不包含独立桌面采样器；普通浏览器无需调试端口。

## 性能与隐私

实时监测本身有开销，建议只在排查期间开启。FPS 数字约每 0.75 秒原地更新一次，侧栏开合时只调整角标自己的属性，不用整页 CSS 选择器追踪侧栏。

- 记录以世界和用户区分，保存在当前浏览器。最近卡顿最多 20 条，容量到限会提前淘汰；走势、操作及加载记录另有上限。用「清空本机记录」清除当前世界和账号的记录。
- 模组不会自动上传报告，也不录制屏幕。若客户端支持「自动写入本机 JSON」，它会更新你授权的专用文件。停止文件同步不会删除已有文件。
- **分享前检查内容。** 导出可能包含时间、系统和模组版本、代码路径、函数与窗口类名。公开反馈时只贴必要且已脱敏的片段。

## English quick start

Use the manifest URL above in **Add-on Modules → Install Module**. The GM enables **FVTT 卡顿记录器 (Stutter Recorder)** in Manage Modules. The affected player then opens Configure Settings, enables **本客户端实时监测** (monitor this client) and saves. Monitoring is off by default. The UI is in Simplified Chinese.

Reproduce the pause, click **FPS**, then use **停止监测** (stop) and **导出 JSON** (export). To reopen a report, choose **查看最近卡顿** in module settings. Data stays in this browser unless you export it or opt into a local file. Review reports before sharing. A nearby module callback alone does not identify the cause.

## 反馈与开发

[报告问题](https://github.com/qweasadfeng/fvtt-stutter-recorder/issues/new)时请写明 Foundry、系统和模组版本，浏览器或桌面端、GM 或玩家、复现步骤，以及关闭监测后是否仍会出现。请勿上传世界存档、个人日志或完整配置。

- Node.js 22.6+：`npm test` 运行离线单元测试，无运行时 npm 依赖。
- 可选浏览器回归：准备 Chrome 和 Playwright（可用 `npm install --no-save --package-lock=false playwright`），运行 `npm run test:browser`。使用合成客户端，不接入游戏世界。
- Python 3.9+：`python tools/package.py` 生成 `dist/module.json` 和版本化 ZIP。要测解压后的版本，可将 `FSR_MODULE_PATH` 指向含 `module.json` 的目录再运行浏览器回归。

[MIT](LICENSE) 许可适用于本仓库代码。此独立模组需配合已授权的 Foundry Virtual Tabletop 使用，不含 Foundry 本体、规则系统或游戏素材。
