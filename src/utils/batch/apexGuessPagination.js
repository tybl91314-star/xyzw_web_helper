// 客户端 ApexGuessData.sendGetGuessList：idx 为累计读取场数，不是页码。
// ApexGuessDialog：guessMap.get(scheduleId) 为该赛程已猜队伍ID数组。
export function getGuessedApexTeams(guessMap, scheduleId) {
  const entries = guessMap instanceof Map
    ? guessMap.get(scheduleId) ?? guessMap.get(String(scheduleId))
    : guessMap?.[scheduleId];
  if (entries === undefined) return new Set();
  if (!Array.isArray(entries)) throw new Error(`赛程${scheduleId}已竞猜记录格式异常`);
  return new Set(entries.map(String));
}

export async function* iterateApexGuessPages({ send, scheduleId, shouldStop = () => false }) {
  let offset = 0;
  const seen = new Set();
  while (true) {
    if (shouldStop()) throw new Error("任务已停止");
    const response = await send("apex_getguesslist", { scheduleId, idx: offset });
    const data = response?.apexGuessList !== undefined ? response : response?.body ?? response;
    // BON 可以省略 false。只在明确到末页（true/1）时提前结束。
    if (![undefined, false, true, 0, 1].includes(data?.last)) {
      throw new Error(`赛程${scheduleId}分页 last 字段无效`);
    }
    const last = data?.last === true || data?.last === 1;
    const matches = data?.apexGuessList;
    if (last && matches === undefined) return;
    if (!Array.isArray(matches)) throw new Error(`赛程${scheduleId}竞猜列表缺失`);
    if (matches.length === 0) return;

    const fresh = [];
    for (const pair of matches) {
      if (!Array.isArray(pair) || pair.length !== 2 || !pair[0]?.teamId || !pair[1]?.teamId) {
        throw new Error(`赛程${scheduleId}竞猜对阵数据不完整`);
      }
      const key = JSON.stringify(pair.map((team) => String(team.teamId)).sort());
      if (!seen.has(key)) { seen.add(key); fresh.push(pair); }
    }
    if (!fresh.length) throw new Error(`赛程${scheduleId}分页重复、未推进，已停止避免重复竞猜`);
    yield fresh;
    offset += matches.length;
    if (last) return;
  }
}
