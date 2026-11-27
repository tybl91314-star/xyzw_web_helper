# 项目长期记忆

## AI之王管理器（C:\App\ai-king-manager）
- Electron 应用，脚本目录：`D:\咸鱼之王\JS\app可用`（settings.json 的 scriptFolderPath），勾选后注入游戏页面执行。
- 游戏脚本 = UserScript 格式，通过 `window.ws.sendAsync({ack:0, body:g_utils.bon.encode(params), cmd, seq, time})` 发协议；`resp.code===0` 成功；body 可能需 `g_utils.bon.decode`。
- AI之王 与咸鱼之王（hortorgames）同协议。消耗活动 task 1~5 = 招募/宝箱/捕获/盐罐/金砖；关键命令：activity_get、role_getroleinfo、hero_recruit{recruitType:1}、artifact_lottery{type:2}、item_openbox{itemId:2001~2004}、system_buygold{buyNum:1}。
- 物品ID：1001招募令、1011普通鱼竿、1012黄金鱼竿、2001~2005宝箱（木/铜/金/铂/钻）、5261/5262活动普通/黄金道具；金砖 = role.gold。
- 咸鱼之王 web helper 连接：`wss://xxz-xyzw.hortorgames.com/agent?p=<token>&e=x&lang=chinese`，连接成功后先发 role_getroleinfo。
- **服务器错误码语义**：400340=请求过于频繁（限流，全局 serverError.js 已收录）；400010=物品数量不足（升星=英雄碎片不足，属正常业务拒绝）；20002=未知错误（常见于满星/特殊状态）。hero_heroupgradestar 的 heroId = role.heroes 实例ID（非图鉴字典ID）。
- **升星配置（2026-09-26 AI之王导出）**：升星碎片消耗与 color 无关，按当前 star 分段 0~4→8 / 5~9→40 / 10~14→80 / 15~19→200 / 20+→400；英雄专属碎片 itemId = 英雄图鉴ID（heroFragmentId === heroId，101~314）。导出脚本：`D:\咸鱼之王\JS\app可用\升星配置导出v1.0.js`。
- **英雄命名坑**：同名英雄可能是红/橙不同将（如张角/张辽各有两版），图鉴ID不同、碎片独立；同图鉴ID的多个实例（重复卡）才共享碎片池。升星逻辑必须按 fragmentId(=typeId) 分池。**图鉴ID分段=品质：1xx红/2xx橙/3xx紫**，重名显示用品质标注。**heroId 122=张辽(红)**（新红将，HERO_DICT 原缺失，2026-09-26 用户确认补录）；英雄实例数据无 name 字段，名字只能靠 HERO_DICT。满星/不可升（20002）不做持久化（用户要求），每次运行本地判断：星级 < HERO_MAX_STAR(=30，tasksItem.js 常量) 且碎片够升下一星才发请求。
- **限流处理（2026-09-27 用户约定）**：限流/网络异常统一等 5 秒重试 1 次（starUpgrade.js RETRY_DELAY=5000、maxRetries=1），不做多轮指数退避；重试仍失败才停该账号。
- **图鉴一键点亮**：协议 = `book_batchupgrade {club, isArtifact, isSkin}`（2026-09-27 游戏内抓包）：英雄按阵营 club=1~4、鱼灵 {club:0,isArtifact:true}、皮肤 {club:0,isSkin:true}；**每次调用只点亮一部分，须循环发到服务器拒绝为止**（batchBookUpgrade 已实现）。旧逐项协议 book_upgrade/book_upgradeartifact 不再用于图鉴升星。
- **图鉴预检（2026-09-27 抓包验证）**：图鉴数据 = `role.heroes[heroId].bookStar`（role_getroleinforesp 内）；**可点亮条件 = bookStar < star**（张辽红 13/8 有红点，司马懿 21/21 无）。batchBookUpgrade 按 HERO_DICT.type（魏国/蜀国/吴国/群雄→club1~4）预检各阵营可点亮数，为 0 跳过不发；预检失败=-1 照常试探。鱼灵/皮肤结构未解析仍试探。600012=无可能点亮（业务拒绝）。
- **道具投放协议（2026-09-27 抓包确认）**：`autumn_useitem {"itemNum":N}`，不含 itemId，服务器按当前活动道具结算；每期消耗活动只改 ACT_INVEST.cmd。背包结构 = `role.items`（map：`items[id].quantity`）。**活动道具 ID 每期连续一段**（用户发现）：本期 5286=投放道具(autumn_useitem 用的)、5287=普通道具、5288=黄金道具；上期为 5261/5262。每期只需用批量日志「背包道具清单」dump 定位其中一个 ID，其余 ±1 推出，改 ACT_INVEST.itemId。UI（批量-资源使用）：数量输入（1~3000，默认2）+「最大」按钮（设3000）+「消耗道具投放」按钮；实际投放 = min(输入, 背包持有量, 3000)，一次发出。

- **营地攻打·镜像营地（2026-10-13 抓包确认）**：`club_getinfo` 的 oppoMap.defenders 里镜像条目与真实条目**共用同一 roleId**，靠每条 defender 的 `mirror` 字段区分（实测节点29/30 是节点1/5 的镜像）；镜像营地的挑战记录是独立一份，必须用 `club_getdefenserecord {targetId:<roleId>, targetIsMirror:true}` 才能取到，真实营地**不带**该参数。统计/难度必须按 `roleId|mirror` 分键，否则镜像营地的攻打次数会漏（TY_3/XG_2 案例）。抓包脚本：`D:\咸鱼之王\JS\app可用\营地记录抓包v1.2.js`（源码 js/club-record-capture.entry.js + js/club-capture-banner.js，esbuild 打包）。
- **抓包脚本铁律**：`g_utils.parse` / bonProtocol 的解密是**原地 XOR 改写 buffer**，hook WebSocket 收发时**必须先把 buffer 拷贝**（`data.slice(0)` / `data.buffer.slice(offset, offset+length)`）再解析，否则改坏游戏自己的收发包 → 登录失败「网络不稳定 -5 canceled」、游戏中频繁弹框。
- **游戏内协议抓包法**：patch `WebSocket.prototype.send`（真实 socket 一发包即暴露）+ 自带 bon/lz4 解码 → 面板显示 cmd 与参数；游戏里点哪个按钮，就能抓到该操作的真实协议与参数（比猜参数名可靠）。`club_getdefenserecord` 的 resp.records 每条含 roleId(进攻方)/isWin(false=攻方胜)/created/recordName/nodeId(进攻方自己格位)。

## 消耗助手脚本开发流程（用户约定）
- 唯一源码：`js/AI之王一键消耗助手.js`（工作空间 js/ 文件夹），以后修改只改这个文件。
- 构建命令（工作空间根目录）：`NODE_PATH=C:/Users/ZYY/.workbuddy/binaries/node/workspace/node_modules C:/Users/ZYY/.workbuddy/binaries/node/versions/22.22.2-3/node.exe js/build.cjs`
- build.cjs 用 javascript-obfuscator（已装在托管 Node workspace）混淆后输出到 `D:\咸鱼之王\JS\app可用\AI之王一键消耗助手v1.0.js`；UserScript 头部原样保留（管理器靠它解析名称/版本）。每次修改记得升 @version。
- 注意：项目 package.json 是 ESM，Node 脚本必须用 .cjs 扩展名。

## 协作约定（硬性）
- **禁止主动打包 APK**（2026-11-17 用户明确要求）：改完代码 + 构建 JS/dist 即可交付，必须等用户实机测试确认功能通过、**用户明确说「打包」**之后才执行 gradle assembleRelease。不要在功能开发收尾时顺手打包。

## 环境注意
- Windows 机器 PATH 上 java 是 Java 8，构建 Android 需用 `C:\Users\ZYY\.jdks\openjdk-24.0.2+12-54`；APK 每次修改需同时升 versionCode 和 versionName。
- **dist 清理规则（2026-09-26 用户已批准）**：`--emptyOutDir false` 曾导致旧 hash chunk 无限堆积（dist 膨胀到 86MB、APK 28MB）。现在标准流程=构建前删 dist（vite build 默认清空）、assets/public 同步前也清空重建；dist 100% 可由 vite build 重建（含 public/ 复制与 _worker.js 插件）。trash 服务对 assets/public 大目录会失败，用 `cmd //c "rmdir /s /q public"` 删。

## APK 命名规则（天涯咸鱼）
- 格式：`天涯咸鱼-v{上游版本}.{日期序号}.{当日构建号}-release.apk`，versionName 同此三段号（versionCode 单独递增）。
- 第1段：基于的上游项目版本，上游不变就不变（当前=1）。
- 第2段：随日期变化，同一天不变、换天+1（历史：9/2-3=11，9/5=12，9/25=13）。
- 第3段：当天每次构建 +1，新的一天从 1 重新开始。
- build.gradle 的 outputFileName 已改为 `天涯咸鱼-v${versionName}-${buildType.name}.apk`；APK 产物复制到 `artifacts/`。
- **artifacts/ 里的历史 APK 一律保留，禁止删除**（用户明确要求，2026-09-26）。新版本只往里追加。

## 打包流程（重要教训）
- **cap sync android 在本机不可用**：其内部 fs.remove 清理步骤会失败，导致静默不同步（曾造成 1.13.1 APK 打的是 9/5 旧前端，消耗活动组件丢失）。
- 正确做法：vite build 后手动 `cp -r dist/* android/app/src/main/assets/public/`（覆盖不删除），再 gradle assembleRelease。
- 打包后必须验证：`grep -l "消耗活动助手" android/app/src/main/assets/public/assets/*.js` 或解包 APK 确认新组件在内。

## towers 闯关协议（2026-10-16 抓包）
- 换皮闯关/周年烧烤同用 towers_getinfo/start/fight {actId,towerType}；actId=周期周五日期YYMMDD+序号（旧换皮…1、周年烧烤…3），**不要按日期猜死，探测序号1~6动态发现**。新结构 resp.towerData={actId,season,towerData:{type:{actTowerLv,fighting,pass,winCnt,maxWinCnt,...}},levelRewardMap:null}；start 一次后连续 fight，胜=actTowerLv+1，败=fighting变false；curHP=battleData.result.accept.ext.curHP（accept=防守方）。旧结构走 levelRewardMap + 周几开放。抓包脚本：闯关活动抓包v1.0（js/tower-record-capture.entry.js）。

## 逐鹿盐山任务/助威协议（2026-11-09 抓包）
- `apex_getroleinfo {}` → apexRoleInfo{voteMap（**key=round，只记已投过的轮次**，当前轮次=max key+1）, voteItemCnt（助威票数）, taskClaimedMap, taskProgress}。
- `apex_taskclaim {confId}`：4=周活跃度50→16001×5（助威票）、5=活跃度100→16001×10、**7=本周助威1次→16002×10（必须投完票后再领一轮才拿得到）**。
- `apex_getvotelist {groupId:0,idx:0,round}` → apexVoteList[{teamId,name,cheerCnt,power,isOut,isWin}]；`apex_vote {teamId,round,voteCnt}` → resp{apexRoleInfo.voteItemCnt 归零, newVoteCnt}，**voteCnt 可一次投完全部（实测 170 一次成功）**。
- 顺序铁律：先领任务（会发助威票，165→170）→ 读 voteItemCnt → 助威票数最多的队伍 → 再领一次任务。实现在 `src/utils/batch/apexVote.js` + `tasksApexVote.js`，按钮在 批量-副本「逐鹿盐山任务助威」。
