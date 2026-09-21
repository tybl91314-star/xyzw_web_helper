# 逐鹿盐山竞猜分页核对（2026-08-31）

依据 AI之王当前缓存游戏源码的 `ApexGuessData` 和 `ApexGuessDialog`。
源码来自 `ai-king-manager/IndexedDB/aiking_c_0.indexeddb.blob/1/00/5f`，
读取 Blink/Snappy 缓存中的 jsCode；未调用真实账号接口。

- `ApexGuessData.sendGetGuessList(scheduleId)` 使用已累计的 `apexGuessList.length`
  作为 `apex_getguesslist` 的 `idx` 参数。不是从0逐页+1。
- 响应 `apexGuessList` 是对阵数组，每场两个队伍；客户端追加整页，并读取 `last`。
- 客户端只在 `last` 为真时停止，否则继续请求。旧代码 `last === false`
  在 BON 省略 false 时提前退出；每页约5场会表现为只竞猜5场。
- `ApexGuessDialog._renderVsItem` 使用 `apexRoleInfo.guessMap.get(scheduleId)`，
  其值为已经选择的队伍ID数组；不是以队伍ID作为 guessMap 的键。
- 每场选择现有策略不变：比较 `cheerCnt`，较大者优先，相同则左侧。

回归测试覆盖32场、16场及其他数量，省略last、短页、分页偏移、重复页、
真实失败、停止以及客户端已经竞猜的赛程记录。不将32作为程序上限。

## 竞猜开放窗口修正

`ApexGuessDialog._initTabs` 只展示 `ApexStage` 4..10 的淘汰赛。
`ApexScheduleData.getScheduleStatus`：本日零点之前为None；上一条赛程同日时，
在上一条的endTime之前也为None；本场fightTime起为Fighting。
`ApexGuessDialog` 禁止None/Fighting/Completed，允许Unlocked/Locked。
因此lockTime是阵容锁定，不应当作竞猜截止。

配置核对来源：AI之王 HTTP 缓存 `Cache/Cache_Data/f_00000a`（gzip解码JSON），
其中 `ApexScheduleConf` 312条，`ApexStageConf` 10个阶段。已将生成的全部84个淘汰赛
竞猜窗口逐条与原配置的日期、前一场endTime、本场fightTime比对，全部一致。

示例：72号赛程（64强）2026-08-31零点至19:00可竞猜；73号（32强）须等待
72号19:45结束后才开放，21:30开战时关闭。74/75次日开放；87..90不是淘汰赛。
每轮相隔21天，共12轮；超过已知配置时提示更新，不继续推算未知赛程。
执行中开战则停止本赛程后续读取和竞猜，不将通用服务器错误200020忽略为成功。

## 竞猜奖励领取（1.10.4）

同一缓存 `ApexGuessRedDotData._judgeGuessTabRewardRed` 遍历
`apexRoleInfo.guessClaimMap[赛程ID][队伍ID]`：忽略下划线开头键，值为false时亮奖励红点，true为已领。
只使用服务器实际返回的奖励条目，不能用guessMap或缺失键推测是否可领。
`ApexGuessData.sendGuessClaim` 调用 `ApexService.guessClaim({scheduleId, teamId})`。
extras缓存5e的生成协议确认命令 `apex_guessclaim`、响应 `apex_guessclaimresp`。

任务先处理当前可竞猜比赛，再刷新角色状态并领取全部明确未领奖励；没有开放竞猜也执行领奖。
不按竞猜时间过滤奖励，不枚举未来赛程，不吞领取/读取错误。重复运行重新查询服务器。
测试采用上述客户端字段构造模拟服务；未连接真实账号执行竞猜或领取。
