# 十殿混沌罗盘协议依据

核对来源：本机 AI之王 2.9.2-wx 内的游戏客户端 `assets/game/index.53367.js`，
以及配置 `assets/config/import/26/26a3f138-2ad4-4bf6-a00a-fee2d2544281.f42c3.json`。
未连接真实账号执行消耗操作；测试使用依照客户端字段构造的服务器模拟。

- `NightmareRoomData.sendGetRoleInfo`：`nightmare_getroleinfo` 请求 `{roleId}`；
  完整状态返回 `nightMareData`、`weekAward`、`nextBookFlushTime`。
- `NightmareModule.getWeekGachaTimes`：`weekAward.turntableLeftCnt` 为剩余次数。
- `getOutRangeGachaedTimes`：`nightMareData.bookScore - turnRewardTime` 为返还进度，
  并非累计寻宝次数除5后再与已领取次数相减；`turnRewardTime` 是已兑换的进度值。
- `send_Gacha`：`nightmare_clickturntable {}`；响应 `nightMare`、`weekAward`、
  `confIdList`、`reward`。客户端逐个播放 `confIdList`，不假设一次响应只有一次寻宝。
- `send_ClaimGachaTimes`：`nightmare_claimturnrewardtimes {}`；响应更新 `nightMare` 和 `weekAward`。
- `send_ClaimBook`：`nightmare_claimbook {}`；响应更新 `nightMare`。
  已领累计档位为 `bookRewardConfId`，不是 `turnRewardTime`。
- `NightMareBook`：档位ID 1、2、3、4、5，门槛分别10、20、30、40、50。
- `ConstantConf.NightmareEveryFiveGetOne = 5`。
- `GDRoleNightMare` 和 `GDNightmareWeek` 的上述数值默认0；仅在完整响应包含
  `nightMareData`、`weekAward` 对象时允许对省略的字段使用零值。
- `bookFlushTime` 与 `nextBookFlushTime` 来自服务器，不按本地自然月判断是否领过。

执行范围仅涵盖用户指定的寻宝、五次返还、左上角累计奖励。
不调用翻转页的 `nightmare_claimweekreward`，不打十殿、不购买道具或次数。
每次写请求后重新读完整状态确认进度；请求失败、超时、跨期或无进展均停止，
再次执行时从服务器读取，不保存本地“已领取”标记。
