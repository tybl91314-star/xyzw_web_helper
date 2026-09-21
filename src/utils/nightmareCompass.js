// 协议依据：游戏客户端 NightmareModule / NightmareRoomData。
// NightMareBook: id 1..5，stage 10/20/30/40/50；NightmareEveryFiveGetOne = 5。
// 所有写请求均与客户端一致传 {}，不购买次数、不挑战十殿。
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

export function readNightmareCompassState(response) {
  const data = response?.nightMareData ? response : response?.body;
  if (!isRecord(data?.nightMareData) || !isRecord(data?.weekAward)) {
    throw new Error("十殿罗盘状态缺少 nightMareData 或 weekAward，停止操作");
  }
  const role = data.nightMareData;
  const state = {
    left: integer(data.weekAward.turntableLeftCnt, "turntableLeftCnt"),
    score: integer(role.bookScore, "bookScore"),
    returnedScore: integer(role.turnRewardTime, "turnRewardTime"),
    claimedBook: integer(role.bookRewardConfId, "bookRewardConfId"),
    period: integer(role.bookFlushTime, "bookFlushTime"),
    nextPeriod: integer(data.nextBookFlushTime, "nextBookFlushTime"),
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
  const result = { draws: 0, extraTimes: 0, bookRewards: 0 };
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
      log(`十殿罗盘完成：寻宝 ${result.draws} 次，领取返还 ${result.extraTimes} 次，领取累计奖励 ${result.bookRewards} 档；无剩余次数或可领取奖励`, "success");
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
