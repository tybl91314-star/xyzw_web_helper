// ApexGuessRedDotData 使用 guessClaimMap[赛程][队伍]：false 未领，true 已领。
// 只遍历服务器实际返回的奖励记录；不能把不存在的键推断为可领。
function entries(value, label) {
  if (value instanceof Map) return [...value.entries()];
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.entries(value);
  throw new Error(`${label}格式异常`);
}

export function getClaimableApexGuessRewards(guessClaimMap) {
  // BON 可省略空 Map。
  if (guessClaimMap === undefined) return [];
  const rewards = [];
  const seen = new Set();
  for (const [rawScheduleId, teams] of entries(guessClaimMap, "竞猜奖励记录")) {
    if (String(rawScheduleId).startsWith("_")) continue;
    const scheduleId = Number(rawScheduleId);
    if (!Number.isSafeInteger(scheduleId) || scheduleId <= 0) throw new Error("竞猜奖励赛程ID无效");
    for (const [rawTeamId, claimed] of entries(teams, `赛程${scheduleId}奖励记录`)) {
      const teamId = String(rawTeamId);
      if (teamId.startsWith("_")) continue;
      if (!teamId.trim() || ![false, true, 0, 1].includes(claimed)) {
        throw new Error(`赛程${scheduleId}奖励领取状态无效`);
      }
      const key = JSON.stringify([scheduleId, teamId]);
      if ((claimed === false || claimed === 0) && !seen.has(key)) {
        seen.add(key);
        rewards.push({ scheduleId, teamId });
      }
    }
  }
  return rewards;
}
