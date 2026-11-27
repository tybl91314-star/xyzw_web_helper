// 协议依据：游戏客户端 NightmareModule / NightmareRoomData。
// NightMareBook: id 1..5，stage 10/20/30/40/50；NightmareEveryFiveGetOne = 5。
// 所有写请求均与客户端一致传 {}，不购买次数、不挑战十殿。
// 2026-11-10 抓包补充：寻宝次数来自「铃铛（入梦铃）周奖励」nightmare_claimweekreward，
// 未领取该奖励时 weekAward.turntableLeftCnt 恒为 0，罗盘无法寻宝。
export const NIGHTMARE_BOOK_STAGES = Object.freeze([10, 20, 30, 40, 50]);

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value, field) => {
  // GDRoleNightMare / GDNightmareWeek 的数值字段默认值为 0，BON 会省略零值。
  if (value === undefined) return 0;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`十殿罗盘状态字段 ${field} 无效`);
  }
  return value;
};

/** 把 reward 列表按道具汇总成「物品ID×数量」，只用于日志展示 */
const summarizeReward = (reward) => {
  if (!Array.isArray(reward) || !reward.length) return "";
  const totals = new Map();
  for (const entry of reward) {
    const itemId = Number(entry?.itemId);
    const value = Number(entry?.value ?? 1);
    if (!Number.isSafeInteger(itemId) || itemId <= 0) continue;
    totals.set(itemId, (totals.get(itemId) || 0) + (Number.isFinite(value) ? value : 0));
  }
  return [...totals.entries()].map(([itemId, value]) => `物品${itemId}×${value}`).join("、");
};

/** 本周铃铛（入梦铃）奖励：maxLevel 为已通关档数，levelReward 已领档位带领取时间 */
const readWeeklyBell = (weekAward) => {
  const maxLevel = integer(weekAward.maxLevel, "weekAward.maxLevel");
  const levelReward = isRecord(weekAward.levelReward) ? weekAward.levelReward : {};
  const claimedLevels = Object.keys(levelReward).filter((key) => {
    const level = Number(key);
    if (!Number.isSafeInteger(level) || level < 1 || level > maxLevel) return false;
    const time = Number(levelReward[key]);
    return Number.isFinite(time) && time > 0;
  }).length;
  return { maxLevel, claimedLevels, pending: Math.max(0, maxLevel - claimedLevels) };
};

export function readNightmareCompassState(response) {
  const data = response?.nightMareData ? response : response?.body;
  if (!isRecord(data?.nightMareData) || !isRecord(data?.weekAward)) {
    throw new Error("十殿罗盘状态缺少 nightMareData 或 weekAward，停止操作");
  }
  const role = data.nightMareData;
  const bell = readWeeklyBell(data.weekAward);
  const state = {
    left: integer(data.weekAward.turntableLeftCnt, "turntableLeftCnt"),
    score: integer(role.bookScore, "bookScore"),
    returnedScore: integer(role.turnRewardTime, "turnRewardTime"),
    claimedBook: integer(role.bookRewardConfId, "bookRewardConfId"),
    period: integer(role.bookFlushTime, "bookFlushTime"),
    nextPeriod: integer(data.nextBookFlushTime, "nextBookFlushTime"),
    bellMaxLevel: bell.maxLevel,
    bellClaimedLevels: bell.claimedLevels,
    bellPending: bell.pending,
  };
  if (state.returnedScore > state.score || state.claimedBook > NIGHTMARE_BOOK_STAGES.length) {
    throw new Error("十殿罗盘状态与当前规则不一致，停止操作");
  }
  state.extraProgress = state.score - state.returnedScore;
  state.eligibleBook = NIGHTMARE_BOOK_STAGES.filter((stage) => state.score >= stage).length;
  if (state.claimedBook > state.eligibleBook) {
    throw new Error("十殿罗盘累计奖励状态不一致，停止操作");
  }
  return state;
}

export async function runNightmareCompass({
  send, roleId, shouldStop = () => false, log = () => {},
}) {
  if (!roleId) throw new Error("缺少角色 ID，无法读取十殿罗盘状态");
  const checkStop = () => {
    if (shouldStop()) throw new Error("任务已停止");
  };
  const read = async () => {
    checkStop();
    return readNightmareCompassState(await send("nightmare_getroleinfo", { roleId }));
  };
  let state = await read();
  const result = { draws: 0, extraTimes: 0, bookRewards: 0, bellClaims: 0, bellTimes: 0 };

  // 第一步：领取铃铛（入梦铃）周奖励。寻宝次数由该奖励发放，
  // 不先领的话 turntableLeftCnt 永远是 0，罗盘会直接判定“无次数”而不抽奖。
  if (state.bellPending > 0) {
    const before = state;
    log(`铃铛领取：本周阎罗 ${before.bellMaxLevel} 档奖励中还有 ${before.bellPending} 档未领，先领取（发放入梦铃与寻宝次数）`);
    let claimResponse = null;
    let lastError = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        claimResponse = await send("nightmare_claimweekreward", {});
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        // 超时/断连时请求可能其实已经成功：先读真实状态，避免重复领取
        let probe = null;
        try {
          probe = await read();
        } catch {
          probe = null;
        }
        if (probe && (probe.bellPending < before.bellPending || probe.left > before.left)) {
          state = probe;
          lastError = null;
          break;
        }
        if (attempt < 2) {
          log(`铃铛领取失败：${error.message}，3 秒后重试一次`, "warning");
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      }
    }
    if (lastError) {
      log(`铃铛领取失败：${lastError.message}（继续尝试寻宝）`, "warning");
    } else {
      // 响应里已带最新 weekAward，但统一再读一次，保证后续循环用的是服务器真实状态
      const after = state === before ? await read() : state;
      const gainedLevels = Math.max(0, after.bellClaimedLevels - before.bellClaimedLevels);
      const gainedTimes = Math.max(0, after.left - before.left);
      const items = summarizeReward(claimResponse?.reward);
      result.bellClaims = gainedLevels || before.bellPending;
      result.bellTimes = gainedTimes;
      if (gainedLevels > 0 || gainedTimes > 0) {
        log(
          `铃铛领取完成：${gainedLevels} 档奖励${items ? `（${items}）` : ""}，寻宝次数 +${gainedTimes}，当前剩余 ${after.left} 次`,
          "success",
        );
      } else {
        log(
          `铃铛领取后未检测到进度变化（已领 ${after.bellClaimedLevels}/${after.bellMaxLevel} 档，剩余 ${after.left} 次）`,
          "warning",
        );
      }
      state = after;
    }
  } else if (state.bellMaxLevel > 0) {
    log(`铃铛：本周 ${state.bellMaxLevel} 档阎罗奖励已全部领取`);
  }

  log(`十殿罗盘：剩余 ${state.left} 次，返还进度 ${state.extraProgress}/5，当期累计 ${state.score}/50`);

  for (let actions = 0; ; actions++) {
    checkStop();
    let command;
    let label;
    if (state.eligibleBook > state.claimedBook) {
      command = "nightmare_claimbook";
      label = "领取当期累计寻宝奖励";
    } else if (state.extraProgress >= 5) {
      command = "nightmare_claimturnrewardtimes";
      label = "领取每5次寻宝返还的次数";
    } else if (state.left > 0) {
      command = "nightmare_clickturntable";
      label = "寻宝觅珍";
    } else {
      log(`十殿罗盘完成：铃铛领取 ${result.bellClaims} 档（寻宝次数 +${result.bellTimes}），寻宝 ${result.draws} 次，领取返还 ${result.extraTimes} 次，领取累计奖励 ${result.bookRewards} 档；无剩余次数或可领取奖励`, "success");
      return result;
    }
    if (actions >= 1000) throw new Error("十殿罗盘操作次数异常，已安全停止，请检查服务器状态");
    log(label);
    // 超时或服务器错误直接中止，不盲目重试消耗请求；下次执行重新读服务器。
    await send(command, {});
    const next = await read();
    if (next.period !== state.period || next.nextPeriod !== state.nextPeriod) {
      throw new Error("十殿罗盘已跨期，已停止；请再次执行以读取新一期状态");
    }
    let progressed = false;
    if (command === "nightmare_claimbook") {
      progressed = next.claimedBook > state.claimedBook;
      if (progressed) result.bookRewards += next.claimedBook - state.claimedBook;
    } else if (command === "nightmare_claimturnrewardtimes") {
      progressed = next.returnedScore > state.returnedScore && next.left > state.left;
      if (progressed) result.extraTimes += next.left - state.left;
    } else {
      progressed = next.score > state.score && next.left < state.left;
      if (progressed) result.draws += next.score - state.score;
    }
    if (!progressed) throw new Error(`${label}后未确认服务器状态推进，已停止，避免重复操作`);
    state = next;
  }
}
