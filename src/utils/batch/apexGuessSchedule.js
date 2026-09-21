// 来源：客户端 ApexScheduleConf / ApexStageConf（312条赛程，12轮）。
// 仅淘汰赛4..10提供竞猜；同日下一轮等上一轮endTime，跨日从当天零点开放。
// ApexGuessDialog允许Unlocked和Locked，Fighting起禁止竞猜；lockTime锁的是阵容。
const FIRST_ROUND_DAY = Date.parse("2026-06-19T00:00:00+08:00");
const DAY_MS = 86400000;
const ELIMINATION_SCHEDULES = [
  // 轮内ID、日期偏移、开放秒数、开战秒数、阶段名
  [20, 31, 0, 68400, "64强"],
  [21, 31, 71100, 77400, "32强"],
  [22, 32, 0, 68400, "16强"],
  [23, 32, 71100, 77400, "8强"],
  [24, 38, 0, 68400, "4强"],
  [25, 38, 71100, 77400, "季军赛"],
  [26, 39, 0, 72000, "决赛"],
];

export const APEX_GUESS_SCHEDULES = Object.freeze(Array.from({ length: 12 }, (_, roundIndex) =>
  ELIMINATION_SCHEDULES.map(([id, day, openSeconds, fightSeconds, stage]) => {
    const date = FIRST_ROUND_DAY + (roundIndex * 21 + day) * DAY_MS;
    return Object.freeze({
      scheduleId: roundIndex * 26 + id,
      round: roundIndex + 1,
      stage,
      openAt: date + openSeconds * 1000,
      fightAt: date + fightSeconds * 1000,
    });
  }),
).flat());

export function isApexGuessOpen(schedule, now = new Date()) {
  const time = Number(now);
  return schedule.openAt <= time && time < schedule.fightAt;
}

export function getOpenApexGuessSchedules(now = new Date()) {
  const time = Number(now);
  if (!Number.isFinite(time)) throw new Error("无法确定当前竞猜时间");
  if (time >= APEX_GUESS_SCHEDULES.at(-1).fightAt) {
    throw new Error("当前日期超出内置逐鹿盐山竞猜赛程，请更新赛程配置");
  }
  return APEX_GUESS_SCHEDULES.filter((schedule) => isApexGuessOpen(schedule, time));
}

export class ApexGuessWindowClosed extends Error {
  constructor() { super("竞猜窗口已结束，停止该赛程剩余操作"); }
}
