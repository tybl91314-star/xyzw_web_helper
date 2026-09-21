# 咸鱼神杯全明星投票协议核对（2026-09-02）

依据 AI之王当前缓存游戏源码中的 `SummerVoteActData`、
`ActivitySummer26RecommendDialog` 和 `ActivitySummerMemberInfoDialog26`。
源码来自 `ai-king-manager/IndexedDB/aiking_c_0.indexeddb.blob/1/00/5f`，
只读取本机缓存，未对真实账号执行投票。

- 打开全明星选拔页先调用 `ActivitySummerService.getVoteInfo({})`。
- 全服候选列表调用 `ActivitySummerService.getVoteShowUserList`
  (`searchType: allServer`, `randomNum: 3`)，响应字段为
  `roleActVoteInfoList`，目标标识为 `roleId`。
- 正式投票调用 `ActivitySummerService.useVoteItem({ useNum, targetId })`；
  投票券不足的客户端专用错误码为 `11900051`。
- 游戏界面从当前投票活动对应的 `ActFestivalConf.itemId` 读取背包数量。
  助手不硬编码活动道具ID：先投1票，再比较 `role_getroleinfo` 投票前后的
  背包，唯一减少1个的道具即本期投票券。其余票按每次最多100张循环投出，
  最后重新读取服务器背包确认余票为0。
- `useVoteItem` 的请求链会先返回道具/角色同步响应，客户端据此更新背包；
  助手接受该真实同步响应，再用 `role_getroleinfo` 复查实际扣除数量。不能把
  此接口强制限定为一个猜测的 `activitysummer_usevoteitemresp` 名称，否则服务端
  已处理投票后，助手仍会等待并最终超时。
