const DAILY_ATTACK_LIMIT = 10;
const DAILY_SUCCESS_LIMIT = 3;
const CAMP_TALENT_ITEM_ID = 41003;
const CAMP_BONFIRE_ITEM_ID = 41004;
const CAMP_BONFIRE_DRAW_COST = 10;

const CAMP_TALENT_LEVEL_COSTS = [
  ...Array(9).fill(1000),
  ...Array(20).fill(2000),
  1000,
];

export const CAMP_TASKS = Object.freeze([
  { id: 1, type: 4, required: 3, label: "本场挑战3次" },
  { id: 2, type: 1, required: 1, label: "本场区域1全通关" },
  { id: 3, type: 2, required: 1, label: "本场区域2全通关" },
  { id: 4, type: 3, required: 1, label: "本场区域3全通关" },
]);

export const CAMP_DIFFICULTY_OPTIONS = [
  { label: "普通", value: 1 },
  { label: "困难", value: 2 },
  { label: "炼狱", value: 3 },
];

// 区域 = 营地格位 1~10 / 11~20 / 21~30
export const CAMP_REGION_OPTIONS = [
  { label: "区域1", value: 1 },
  { label: "区域2", value: 2 },
  { label: "区域3", value: 3 },
];

// 身份 = 每个区域内的格位身份，与 identityForNode / 营地战报一致：1统帅 / 2骁将 / 3先锋
export const CAMP_IDENTITY_OPTIONS = [
  { label: "统帅", value: 1 },
  { label: "骁将", value: 2 },
  { label: "先锋", value: 3 },
];

// 排序维度本身的先后顺序（例如“先看区域”还是“先看身份”）。
// 敌方战力固定排在最后且不可移除，作为同一优先级内的最终比较项。
export const CAMP_DIMENSION_OPTIONS = [
  { label: "区域", value: "region" },
  { label: "身份", value: "identity" },
  { label: "难度", value: "difficulty" },
  { label: "敌方战力", value: "power", pinned: true },
];

export const CAMP_DIMENSION_KEYS = CAMP_DIMENSION_OPTIONS.map((option) => option.value);

export const CAMP_DIMENSION_LABELS = Object.fromEntries(
  CAMP_DIMENSION_OPTIONS.map((option) => [option.value, option.label]),
);

export const CAMP_PINNED_DIMENSION = "power";

/**
 * 归一化维度顺序：
 * 1) 只保留合法且不重复的筛选维度，可缺省（缺省 = 该维度不参与排序）；
 * 2) 「敌方战力」始终补在最后，不允许被移除或提前。
 */
export const normalizeDimensionOrder = (value) => {
  const result = [];
  for (const item of Array.isArray(value) ? value : []) {
    const key = String(item);
    if (CAMP_DIMENSION_KEYS.includes(key) &&
      key !== CAMP_PINNED_DIMENSION &&
      !result.includes(key)) {
      result.push(key);
    }
  }
  result.push(CAMP_PINNED_DIMENSION);
  return result;
};

export const DEFAULT_CAMP_ATTACK_SETTINGS = Object.freeze({
  regionPriority: [2],
  identityPriority: [3, 2, 1],
  difficultyPriority: [1, 2, 3],
  // 默认只让「区域 > 敌方战力」参与排序；身份/难度默认只用于筛选范围，
  // 需要按身份或难度排序时，在界面点「+ 身份」「+ 难度」加进维度顺序即可。
  dimensionOrder: ["region", "power"],
  consecutiveFailLimit: 3,
});

const numberOr = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

export const mapEntries = (value) => {
  if (!value) return [];
  if (value instanceof Map) return [...value.entries()];
  if (Array.isArray(value)) return value.map((item, index) => [index, item]);
  if (typeof value === "object") return Object.entries(value);
  return [];
};

/**
 * 敌方战力缓存。
 * club_getinfo 的 oppoMap.defenders 只下发 roleId / defeated / challengeCnt / failCnt
 * 等战斗字段（客户端渲染营地格位也只用这些），**不含战力**，所以战力必须另取：
 * club_gettargetteam { targetId } → roleBattleTeam.battleTeam 每个上阵槽位的 power 之和。
 * 同一俱乐部的多个账号面对的是同一批敌方格位，因此用进程内缓存（30 分钟）共用，
 * 避免每个账号都重复查询一次。
 */
const CAMP_POWER_CACHE_TTL = 30 * 60 * 1000;
const campPowerCache = new Map();

export const getCachedCampPower = (roleId) => {
  const id = numberOr(roleId);
  if (!id) return 0;
  const hit = campPowerCache.get(id);
  if (!hit) return 0;
  if (Date.now() - hit.at > CAMP_POWER_CACHE_TTL) {
    campPowerCache.delete(id);
    return 0;
  }
  return hit.power;
};

export const setCachedCampPower = (roleId, power) => {
  const id = numberOr(roleId);
  const value = numberOr(power);
  if (!id || value <= 0) return;
  campPowerCache.set(id, { power: value, at: Date.now() });
};

export const clearCampPowerCache = () => campPowerCache.clear();

const unwrapRespBody = (response) => {
  const body = response?.body ?? response ?? {};
  if (body && typeof body === "object") {
    const keys = Object.keys(body);
    // 少数协议层会把结果再包一层 xxxresp
    if (keys.length === 1 && /resp$/i.test(keys[0])) return body[keys[0]] ?? {};
  }
  return body;
};

const pickSlotPower = (slot) =>
  numberOr(
    slot?.power ?? slot?.powerValue ?? slot?.s_power ?? slot?.custom?.s_power,
  );

/** 从 club_gettargetteamresp 中取敌方总战力（上阵槽位 power 之和，兜底 totalPower） */
export const extractTargetTeamPower = (response) => {
  const body = unwrapRespBody(response);
  const team =
    body?.roleBattleTeam ?? body?.roleTeam ?? body?.targetTeam ?? body?.team ?? body;
  const slots = team?.battleTeam ?? team?.team ?? team?.slots ?? body?.battleTeam;
  const list = Array.isArray(slots)
    ? slots
    : slots && typeof slots === "object"
      ? Object.values(slots)
      : [];
  let sum = 0;
  for (const slot of list) sum += pickSlotPower(slot);
  if (sum > 0) return sum;
  const direct = numberOr(
    team?.totalPower ?? body?.totalPower ?? team?.power ?? body?.power,
  );
  if (direct > 0) return direct;
  return numberOr(team?.role?.power ?? team?.role?.s_power);
};

/**
 * 批量补齐敌方战力（只查缓存里没有的 roleId）。
 * 失败的目标记进 failedSet，避免同一次运行里反复重试。
 */
export const fetchCampTargetPowers = async ({
  targets = [],
  send,
  shouldStop = () => false,
  failedSet,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) => {
  let fetched = 0;
  let cached = 0;
  let failed = 0;
  let lastError = "";
  for (const target of targets) {
    const roleId = numberOr(target?.member?.roleId ?? target?.roleId);
    if (!roleId) continue;
    if (getCachedCampPower(roleId)) {
      cached += 1;
      continue;
    }
    if (failedSet?.has(roleId)) continue;
    if (shouldStop()) break;
    let power = 0;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await send("club_gettargetteam", { targetId: roleId }, 8000);
        power = extractTargetTeamPower(response);
        if (power > 0) break;
        lastError = "响应中未解析到战力";
      } catch (error) {
        lastError = error?.message || String(error);
      }
      if (attempt === 0) await sleep(1000);
    }
    if (power > 0) {
      setCachedCampPower(roleId, power);
      fetched += 1;
    } else {
      failed += 1;
      failedSet?.add(roleId);
    }
    await sleep(120);
  }
  return { fetched, cached, failed, lastError };
};

/**
 * 归一化优先级数组：只保留合法且不重复的值，保持选择顺序。
 * 兼容旧版把区域优先级存成字符串（如 "321"）。
 */
export const normalizePriorityList = (value, allowed = [1, 2, 3], fallback = []) => {
  const source = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split("")
      : [];
  const result = [];
  for (const item of source) {
    const numeric = Number(item);
    if (
      Number.isFinite(numeric) &&
      allowed.includes(numeric) &&
      !result.includes(numeric)
    ) {
      result.push(numeric);
    }
  }
  return result.length ? result : [...fallback];
};

export const normalizeRegionPriority = (value) =>
  normalizePriorityList(value, [1, 2, 3], [3, 2, 1]);

export const getMemberDifficultyState = (member) => {
  if (!member) return { difficulty: 0, remainingHp: 0 };
  if (member.defeated) return { difficulty: 3, remainingHp: 0 };
  const successfulDefencesBroken = Math.max(
    0,
    numberOr(member.challengeCnt) - numberOr(member.failCnt),
  );
  if (successfulDefencesBroken < 3) {
    return { difficulty: 1, remainingHp: 3 - successfulDefencesBroken };
  }
  if (successfulDefencesBroken < 4) return { difficulty: 2, remainingHp: 1 };
  return { difficulty: 3, remainingHp: Math.max(0, 5 - successfulDefencesBroken) };
};

export const findCurrentOpponent = (club, now = new Date()) => {
  const entries = mapEntries(club?.oppoMap);
  if (!entries.length) return null;
  const weekday = now.getDay();
  const exact = entries.find(([key]) => numberOr(key, -1) === weekday)?.[1];
  if (exact) return exact;
  return entries
    .map(([, opponent]) => opponent)
    .find((opponent) => mapEntries(opponent?.defenders).length > 0) || null;
};

const isSameLocalDay = (timestamp, now) => {
  const numeric = numberOr(timestamp, NaN);
  if (!Number.isFinite(numeric) || numeric <= 0) return false;
  const value = new Date(numeric > 1e12 ? numeric : numeric * 1000);
  return value.getFullYear() === now.getFullYear() &&
    value.getMonth() === now.getMonth() && value.getDate() === now.getDate();
};

const isCurrentCampProgressEntry = (key, value, now) => {
  const padded = (number) => String(number).padStart(2, "0");
  const compactDate = `${now.getFullYear()}${padded(now.getMonth() + 1)}${padded(now.getDate())}`;
  const shortDate = `${String(now.getFullYear()).slice(-2)}${padded(now.getMonth() + 1)}${padded(now.getDate())}`;
  const dashedDate = `${now.getFullYear()}-${padded(now.getMonth() + 1)}-${padded(now.getDate())}`;
  const keyText = String(key);
  if (keyText === shortDate || keyText.includes(compactDate) ||
    keyText.includes(dashedDate) || isSameLocalDay(key, now)) return true;

  const weekday = now.getDay();
  const normalizedWeekday = weekday || 7;
  const keyNumber = Number(key);
  if (Number.isInteger(keyNumber) && keyNumber >= 0 && keyNumber <= 7 &&
    (keyNumber === weekday || keyNumber === normalizedWeekday)) return true;

  const valueDay = ["weekday", "weekDay", "dayOfWeek"]
    .map((field) => Number(value?.[field]))
    .find(Number.isFinite);
  if (valueDay !== undefined && (valueDay === weekday || valueDay === normalizedWeekday)) return true;
  return ["created", "createdAt", "updated", "updatedAt", "time", "timestamp", "date"]
    .some((field) => isSameLocalDay(value?.[field], now));
};

export const getCurrentAttackProgress = (siege, now = new Date(), roleId = 0) => {
  const directAttackCnt = [siege?.attackCnt, siege?.todayAttackCnt]
    .map(Number).find(Number.isFinite);
  const directSuccessCnt = [siege?.aSuccessCnt, siege?.todaySuccessCnt]
    .map(Number).find(Number.isFinite);
  if (directAttackCnt !== undefined || directSuccessCnt !== undefined) {
    return {
      attackCnt: Math.max(0, directAttackCnt || 0),
      aSuccessCnt: Math.max(0, directSuccessCnt || 0),
    };
  }
  const entries = mapEntries(siege?.attackMap);
  if (!entries.length) return { attackCnt: 0, aSuccessCnt: 0 };
  // 实际协议优先使用 YYMMDD 日期键（例如 2026-09-03 为 260903），
  // 值就是当前账号当天全部营地攻打/成功次数，与成员角色 ID 无关。
  const isDateMap = entries.every(([key]) => /^\d{6}$|^\d{8}$/.test(String(key)));
  // 兼容少数旧结构：只有明确不是日期映射时才尝试按角色 ID 查找。
  if (roleId && !isDateMap) {
    const roleEntry = entries.find(([key, value]) =>
      String(key) === String(roleId) || String(value?.roleId || "") === String(roleId));
    if (!roleEntry) return { attackCnt: 0, aSuccessCnt: 0 };
    const current = roleEntry[1] || {};
    return {
      attackCnt: Math.max(0, numberOr(current.attackCnt)),
      aSuccessCnt: Math.max(0, numberOr(current.aSuccessCnt)),
    };
  }
  const todayEntries = entries.filter(([key, value]) =>
    isCurrentCampProgressEntry(key, value, now));
  // 营地开放日的 attackMap 以星期数（周二=2、周三=3、周四=4）为键。
  // 当天尚未攻打时服务端会直接省略当天键；此时不能回退到最大的旧键，
  // 否则周四会把周三的次数误当成今天的次数。
  const isWeekdayMap = entries.every(([key]) => {
    const numericKey = Number(key);
    return Number.isInteger(numericKey) && numericKey >= 0 && numericKey <= 7;
  });
  // 日期/星期映射中没有今天的键，表示当前账号今天尚未攻打；
  // 绝不能回退到昨天或更早的最后一条记录。
  if (!todayEntries.length && (isDateMap || isWeekdayMap)) {
    return { attackCnt: 0, aSuccessCnt: 0 };
  }
  const candidates = todayEntries.length ? todayEntries : entries;
  candidates.sort((a, b) => numberOr(b[0]) - numberOr(a[0]));
  const current = candidates[0][1] || {};
  return {
    attackCnt: Math.max(0, numberOr(current.attackCnt)),
    aSuccessCnt: Math.max(0, numberOr(current.aSuccessCnt)),
  };
};

export const getCampRemainingQuota = (progress) => ({
  remainingAttacks: Math.max(0, DAILY_ATTACK_LIMIT - numberOr(progress?.attackCnt)),
  remainingSuccesses: Math.max(0, DAILY_SUCCESS_LIMIT - numberOr(progress?.aSuccessCnt)),
});

// 普通营地目标存在失败可能。剩余攻打次数已经不多于剩余成功次数时，
// 继续打普通目标一旦失败，就必然无法在当天凑满 3 次成功，因此留给空投。
export const shouldReserveCampAttemptsForAirdrop = (progress) => {
  const { remainingAttacks, remainingSuccesses } = getCampRemainingQuota(progress);
  return remainingSuccesses > 0 && remainingAttacks <= remainingSuccesses;
};

export async function runCampAirdropAttackForAccount({
  roleId,
  send,
  addLog,
  shouldStop = () => false,
  delay = async () => {},
}) {
  // 空投批量队列为保持多账号并行，不预查红淬和俱乐部信息，因此传入的
  // roleId 可能为 0。复用攻打阵容所需的角色信息获取本人 ID。
  const roleResponse = await send("role_getroleinfo", {}, 10000);
  const role = roleResponse?.role || roleResponse?.body?.role || {};
  const currentRoleId = numberOr(roleId || role?.roleId || role?.id);
  if (!currentRoleId) throw new Error("未读取到当前角色ID，无法核对空投攻打次数");
  const infoResponse = await send("club_getinfo", {}, 10000);
  let state = getClubPayload(infoResponse);
  let progress = getCurrentAttackProgress(state.siege, new Date(), currentRoleId);
  let performed = 0;
  let successes = 0;

  addLog(
    `今日营地状态：已攻打 ${progress.attackCnt}/${DAILY_ATTACK_LIMIT} 次，已成功 ${progress.aSuccessCnt}/${DAILY_SUCCESS_LIMIT} 次`,
    "info",
  );

  if (progress.attackCnt >= DAILY_ATTACK_LIMIT || progress.aSuccessCnt >= DAILY_SUCCESS_LIMIT) {
    addLog("今日营地攻打次数或成功次数已用完，无需再攻打空投", "success");
    return { performed, successes };
  }

  const teamSetParams = buildClubTeamSetParams(roleResponse);

  while (!shouldStop() && progress.attackCnt < DAILY_ATTACK_LIMIT &&
    progress.aSuccessCnt < DAILY_SUCCESS_LIMIT) {
    const before = progress;
    let response;
    for (let retry = 0; retry < 3; retry++) {
      try {
        response = await send("club_attackmonster", {
          useItem: false,
          teamSetParams,
        }, 20000);
        break;
      } catch (error) {
        // 第一场空投结束后服务器需要短暂复位；过快发起下一场会返回
        // 13000090。仅对此错误等待重试，其他错误继续正常抛出。
        if (!/13000090/.test(String(error?.message || error)) || retry >= 2) throw error;
        addLog(`空投状态尚未就绪，等待后重试（${retry + 1}/2）`, "warning");
        await delay(2000);
      }
    }
    state = getClubPayload(await send("club_getinfo", {}, 10000));
    const refreshedProgress = getCurrentAttackProgress(state.siege, new Date(), currentRoleId);

    let attackDelta = Math.max(0, refreshedProgress.attackCnt - before.attackCnt);
    let successDelta = Math.max(0, refreshedProgress.aSuccessCnt - before.aSuccessCnt);
    if (!attackDelta) {
      // 部分服务端不会即时把新计数同步进 attackMap，但战斗回包仍有
      // 完整胜负结果。此时以真实战斗结果推进本轮本地计数，避免把已发生
      // 的攻打误报为失败或重复请求同一场。
      const battleResult = extractBattleResult(response);
      const won = normalizeBattleWin(battleResult?.isWin, battleResult);
      if (won === null) {
        throw new Error("空投攻打响应缺少战斗结果，且服务器次数未刷新，已停止以避免重复请求");
      }
      attackDelta = 1;
      successDelta = won ? 1 : 0;
      progress = {
        attackCnt: Math.min(DAILY_ATTACK_LIMIT, before.attackCnt + 1),
        aSuccessCnt: Math.min(DAILY_SUCCESS_LIMIT, before.aSuccessCnt + successDelta),
      };
    } else {
      progress = refreshedProgress;
    }
    performed += attackDelta;
    successes += successDelta;
    addLog(
      `空投攻打${successDelta ? "成功" : "失败"}（今日 ${progress.attackCnt}/${DAILY_ATTACK_LIMIT} 次，成功 ${progress.aSuccessCnt}/${DAILY_SUCCESS_LIMIT} 次）`,
      successDelta ? "success" : "warning",
    );
    await delay();
  }

  if (!shouldStop()) addLog("空投攻打已达到今日次数或成功次数上限", "success");
  return { performed, successes };
}

export const listOpponentTargets = (club, now = new Date()) => {
  const opponent = findCurrentOpponent(club, now);
  return mapEntries(opponent?.defenders)
    .map(([nodeId, member]) => ({ nodeId: numberOr(nodeId), member }))
    .filter(({ nodeId, member }) => nodeId > 0 && numberOr(member?.roleId) > 0)
    .sort((a, b) => a.nodeId - b.nodeId);
};

/**
 * 生成「一键攻打」目标队列：
 * 1) 只保留所选区域 / 身份 / 难度的目标；
 * 2) 按「维度顺序」依次比较 区域 / 身份 / 难度 的优先级
 *    （维度顺序可配，例如先区域后身份，或先身份后区域）；
 * 3) 三个维度都相同时按敌方战力从低到高，最后按格位号稳定排序。
 */
export const buildCampTargetQueue = ({
  targets,
  regionPriority = [],
  identityPriority = [],
  difficultyPriority = [],
  dimensionOrder = CAMP_DIMENSION_KEYS,
}) => {
  const rankByDimension = {
    region: new Map((regionPriority || []).map((value, index) => [value, index])),
    identity: new Map((identityPriority || []).map((value, index) => [value, index])),
    difficulty: new Map((difficultyPriority || []).map((value, index) => [value, index])),
  };
  const order = normalizeDimensionOrder(dimensionOrder);
  return (targets || [])
    .map(({ nodeId, member }) => {
      const difficulty = getMemberDifficultyState(member).difficulty;
      const roleId = numberOr(member?.roleId);
      return {
        nodeId: numberOr(nodeId),
        member,
        roleId,
        name: member?.name || String(roleId || ""),
        region: regionForNode(nodeId),
        identity: identityForNode(nodeId),
        difficulty,
        // 镜像营地和真实营地共用 roleId，攻打时必须回传 mirror 标记，
        // 否则服务器会以「目标状态已变化 13000070」拒绝。
        mirror: isMirrorDefender(member),
        // 格位数据本身没有战力，先看缓存（由 club_gettargetteam 补齐）
        power:
          numberOr(member?.power ?? member?.custom?.s_power) ||
          getCachedCampPower(roleId),
      };
    })
    .filter((target) => !target.member?.defeated)
    // 范围由三个优先级列表决定（与是否参与排序无关）
    .filter((target) => rankByDimension.region.has(target.region) &&
      rankByDimension.identity.has(target.identity) &&
      rankByDimension.difficulty.has(target.difficulty))
    .sort((a, b) => {
      for (const key of order) {
        if (key === CAMP_PINNED_DIMENSION) {
          // 战力未知的排最后（避免把查不到战力的强敌排到最前面），
          // 双方都未知时保持后面的格位号顺序
          const left = a.power > 0 ? a.power : Number.POSITIVE_INFINITY;
          const right = b.power > 0 ? b.power : Number.POSITIVE_INFINITY;
          const diff = left - right;
          if (diff) return diff;
          continue;
        }
        const rank = rankByDimension[key];
        const diff = rank.get(a[key]) - rank.get(b[key]);
        if (diff) return diff;
      }
      return a.nodeId - b.nodeId;
    });
};

const normalizeCampTargets = (defenders, memberByRoleId = new Map()) => mapEntries(defenders)
  .map(([key, value]) => {
    const keyNumber = numberOr(key);
    const valueNumber = numberOr(value);
    const valueObject = value && typeof value === "object" ? value : {};
    let nodeId = [valueObject.nodeId, valueObject.pos, valueObject.position,
      valueObject.slot, valueObject.index].map(Number).find((item) =>
      Number.isInteger(item) && item >= 1 && item <= 30);
    let roleId = numberOr(valueObject.roleId ?? valueObject.id);

    // signUpMap 在不同服出现过两种紧凑结构：格位 -> 角色ID，以及
    // 角色ID -> 格位。两种结构都必须保留真实格位，不能把成员序号当格位。
    if (!Object.keys(valueObject).length) {
      if (keyNumber >= 1 && keyNumber <= 30 && valueNumber > 30) {
        nodeId = keyNumber;
        roleId = valueNumber;
      } else if (valueNumber >= 1 && valueNumber <= 30 && keyNumber > 30) {
        nodeId = valueNumber;
        roleId = keyNumber;
      }
    } else if (!nodeId && keyNumber >= 1 && keyNumber <= 30) {
      nodeId = keyNumber;
    }

    const rosterMember = memberByRoleId.get(roleId) || {};
    return { nodeId: numberOr(nodeId), member: { ...rosterMember, ...valueObject, roleId } };
  })
  .filter(({ nodeId, member }) => nodeId >= 1 && nodeId <= 30 && numberOr(member?.roleId) > 0)
  .sort((a, b) => a.nodeId - b.nodeId);

// club_getinfo 同时下发双方营地。敌方位于当前 oppoMap.defenders，
// 我方字段在不同服务端版本中出现过 defenders/defenderMap/ownDefenders 等命名，
// 因此用本俱乐部成员 roleId 对候选防守表做身份校验，避免把敌方营地误当我方。
export const listOwnCampTargets = (state, now = new Date()) => {
  const memberByRoleId = new Map(mapEntries(state?.club?.members)
    .map(([, member]) => [numberOr(member?.roleId), member])
    .filter(([roleId]) => roleId > 0));
  const ownRoleIds = new Set(memberByRoleId.keys());
  if (!ownRoleIds.size) return [];

  const opponentDefenders = findCurrentOpponent(state?.club, now)?.defenders;
  const explicit = [
    state?.siege?.signUpMap,
    state?.club?.signUpMap,
    state?.club?.defenders,
    state?.club?.defenderMap,
    state?.club?.ownDefenders,
    state?.club?.selfDefenders,
    state?.siege?.defenders,
    state?.siege?.defenderMap,
    state?.siege?.ownDefenders,
    state?.siege?.selfDefenders,
    // 当前正式服直接以 club.members 的键保存1-30号营地固定格位；成员
    // 对象中的 nodeId/pos 存在时 normalizeCampTargets 会优先使用它。
    state?.club?.members,
  ].filter(Boolean);
  const candidates = [];
  const seen = new WeakSet();
  const ignored = new Set([opponentDefenders].filter(Boolean));
  const visit = (value, depth = 0) => {
    if (!value || typeof value !== "object" || depth > 4 || seen.has(value)) return;
    seen.add(value);
    if (!ignored.has(value)) {
      const targets = normalizeCampTargets(value, memberByRoleId);
      if (targets.length) candidates.push({ value, targets, explicit: explicit.includes(value) });
    }
    for (const child of Object.values(value)) visit(child, depth + 1);
  };
  explicit.forEach((value) => visit(value));
  visit(state?.club);
  visit(state?.siege);

  return candidates
    .map((candidate) => {
      const ownMatches = candidate.targets.filter(({ member }) =>
        ownRoleIds.has(numberOr(member?.roleId))).length;
      const battleFields = candidate.targets.filter(({ member }) =>
        member && ("challengeCnt" in member || "failCnt" in member || "defeated" in member)).length;
      return { ...candidate, ownMatches, battleFields };
    })
    .filter(({ ownMatches, explicit: isExplicit, battleFields }) =>
      ownMatches > 0 && (isExplicit || battleFields > 0))
    .sort((a, b) => Number(b.explicit) - Number(a.explicit) ||
      b.ownMatches - a.ownMatches || b.battleFields - a.battleFields ||
    b.targets.length - a.targets.length)[0]?.targets || [];
};

const firstFiniteNumber = (object, keys) => {
  for (const key of keys) {
    if (object?.[key] === undefined || object?.[key] === null || object?.[key] === "") continue;
    const value = Number(object[key]);
    if (Number.isFinite(value)) return value;
  }
  return null;
};

const CAMP_TODAY_SCORE_KEYS = [
  "todayScore", "todayPoint", "todayPoints", "dayScore", "dailyScore", "curScore", "currentScore", "score",
];
const CAMP_WEEK_SCORE_KEYS = [
  "weekScore", "weeklyScore", "totalScore", "seasonScore", "historyScore", "weekPoint", "weekPoints",
  "weeklyPoint", "weeklyPoints", "totalPoint", "totalPoints", "groupScore", "clubScore", "legionScore",
];
const CAMP_EXPLICIT_TODAY_SCORE_KEYS = CAMP_TODAY_SCORE_KEYS.filter((key) => key !== "score");

const sameClubIdentity = (value, identities) => {
  if (!value || typeof value !== "object") return false;
  const ids = [value.legionId, value.clubId, value.id, value.legionID, value.clubID]
    .filter((item) => item !== undefined && item !== null && item !== "")
    .map(String);
  const names = [value.name, value.legionName, value.clubName, value.legion?.name, value.club?.name]
    .filter(Boolean).map(String);
  return (identities.id && ids.includes(identities.id)) ||
    (identities.name && names.includes(identities.name));
};

const findNestedFiniteNumber = (value, keys, depth = 0, visited = new WeakSet()) => {
  if (!value || typeof value !== "object" || depth > 2 || visited.has(value)) return null;
  visited.add(value);
  const direct = firstFiniteNumber(value, keys);
  if (direct !== null) return direct;
  for (const [, child] of mapEntries(value)) {
    const nested = findNestedFiniteNumber(child, keys, depth + 1, visited);
    if (nested !== null) return nested;
  }
  return null;
};

const findRankSummary = (root, identities) => {
  if (!root || (!identities.id && !identities.name)) return { score: null, rank: null };
  const visited = new WeakSet();
  const candidates = [];
  const visit = (value, path = "", parentKey = "", depth = 0, listIndex = null) => {
    if (!value || typeof value !== "object" || depth > 6 || visited.has(value)) return;
    visited.add(value);
    const isRankPath = /rank|排行/i.test(path);
    const parentMatches = identities.id && String(parentKey) === identities.id;
    // 只把 legion/club/info 等“身份子对象”视为当前排行榜条目的一部分。
    // 不能让排行榜根对象因为其某个子条目匹配，就误拿列表中第一家的分数。
    const immediateNestedMatch = !Array.isArray(value) && mapEntries(value).some(([key, child]) =>
      /^(legion|club|info|baseInfo|legionInfo|clubInfo)$/i.test(String(key)) &&
      sameClubIdentity(child, identities));
    if (isRankPath && !Array.isArray(value) &&
      (sameClubIdentity(value, identities) || immediateNestedMatch || parentMatches)) {
      const score = findNestedFiniteNumber(value,
        [...CAMP_WEEK_SCORE_KEYS, "score", "point", "points", "rankScore", "value"]);
      const rank = findNestedFiniteNumber(value,
        ["rank", "ranking", "rankNo", "rankNum", "position", "place", "order", "index"]);
      if (score !== null || rank !== null || listIndex !== null) {
        candidates.push({ score, rank: rank ?? (listIndex !== null ? listIndex + 1 : null) });
      }
    }
    for (const [key, child] of mapEntries(value)) {
      if (isRankPath && identities.id && String(key) === identities.id &&
        Number.isFinite(Number(child))) candidates.push({ score: Number(child), rank: null });
      visit(child, `${path}.${key}`, key, depth + 1,
        Array.isArray(value) && Number.isInteger(Number(key)) ? Number(key) : null);
    }
  };
  visit(root);
  return candidates.sort((a, b) =>
    Number(b.score !== null) - Number(a.score !== null) ||
    Number(b.rank !== null) - Number(a.rank !== null))[0] || { score: null, rank: null };
};

export const getCampReportScoreSummary = (state, now = new Date()) => {
  const club = state?.club || {};
  const opponent = findCurrentOpponent(club, now) || {};
  const rankPayload = state?.campGroupRank?._rawData ?? state?.campGroupRank?.rawData ??
    state?.campGroupRank?.decodedBody ?? state?.campGroupRank?.body ?? state?.campGroupRank ?? {};
  const selfRank = rankPayload?.selfRank || {};
  const ownIdentity = {
    id: String(club.legionId ?? club.clubId ?? club.id ?? selfRank.legionId ?? ""),
    name: String(club.name ?? club.legionName ?? selfRank.name ?? ""),
  };
  const opponentIdentity = {
    id: String(opponent.legionId ?? opponent.clubId ?? opponent.id ?? rankPayload?.oppoLegionId ?? ""),
    name: String(opponent.name ?? opponent.legionName ?? opponent.clubName ?? ""),
  };
  const ownExplicitTodayScore = firstFiniteNumber(club, CAMP_EXPLICIT_TODAY_SCORE_KEYS);
  const opponentExplicitTodayScore = firstFiniteNumber(opponent, CAMP_EXPLICIT_TODAY_SCORE_KEYS);
  const ownRankSummary = findRankSummary(state, ownIdentity);
  const opponentRankSummary = findRankSummary(state, opponentIdentity);
  return {
    ownTodayScore: firstFiniteNumber(club, CAMP_TODAY_SCORE_KEYS),
    opponentTodayScore: firstFiniteNumber(opponent, CAMP_TODAY_SCORE_KEYS),
    ownWeekScore: firstFiniteNumber(club, CAMP_WEEK_SCORE_KEYS) ??
      (ownExplicitTodayScore !== null ? firstFiniteNumber(club, ["score", "point", "points"]) : null) ??
      ownRankSummary.score,
    opponentWeekScore: firstFiniteNumber(opponent, CAMP_WEEK_SCORE_KEYS) ??
      (opponentExplicitTodayScore !== null
        ? firstFiniteNumber(opponent, ["score", "point", "points"])
        : null) ??
      opponentRankSummary.score,
    ownRank: firstFiniteNumber(club, ["rank", "ranking", "rankNo", "rankNum", "position", "place"]) ??
      ownRankSummary.rank,
    opponentRank: firstFiniteNumber(opponent,
      ["rank", "ranking", "rankNo", "rankNum", "position", "place"]) ?? opponentRankSummary.rank,
  };
};

const getLocalDayRangeSeconds = (now = new Date()) => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: Math.floor(start.getTime() / 1000), end: Math.floor(end.getTime() / 1000) };
};

// 按“被点击目标”聚合其当天挑战记录。club_getdefenserecord 是防守方
// 视角：isWin=false/0 表示进攻方挑战成功，正是目标难度升级所需的次数。
// 镜像营地：defenders 里 mirror=true 的条目与真实营地共用 roleId，
// 但挑战记录是独立的一份，查询时必须带 targetIsMirror:true 才能取到。
export const isMirrorDefender = (member) =>
  member?.mirror === true || numberOr(member?.mirror) > 0;

// 同 roleId 的真实营地与镜像营地必须分开统计，故用 roleId|mirror 作为营地键。
const campKey = (roleId, isMirror) => `${numberOr(roleId)}|${isMirror ? 1 : 0}`;

export const buildCampTargetDefenseStats = ({ records, now = new Date() }) => {
  const { start, end } = getLocalDayRangeSeconds(now);
  const uniqueRecords = new Map();
  for (const [index, record] of (records || []).entries()) {
    const created = numberOr(record?.created);
    const targetId = numberOr(record?.targetId);
    if (!targetId || created < start || created >= end) continue;
    const key = `${targetId}:${record?.recordName ||
      `${numberOr(record?.roleId)}:${created}:${index}`}`;
    if (!uniqueRecords.has(key)) uniqueRecords.set(key, record);
  }

  const totals = new Map();
  for (const record of uniqueRecords.values()) {
    const key = campKey(record?.targetId, record?.targetIsMirror);
    const current = totals.get(key) || { challengeCnt: 0, failCnt: 0 };
    current.challengeCnt++;
    // failCnt 表示进攻者失败次数；challengeCnt - failCnt 即挑战成功次数。
    if (record?.isWin === true || record?.isWin === 1) current.failCnt++;
    totals.set(key, current);
  }
  return totals;
};

export const buildCampSuccessfulAttackReports = ({
  records,
  targets,
  now = new Date(),
}) => {
  const { start, end } = getLocalDayRangeSeconds(now);
  const nodeByTargetKey = new Map((targets || []).map(({ nodeId, member }) =>
    [campKey(member?.roleId, isMirrorDefender(member)), numberOr(nodeId)]));
  const uniqueRecords = new Map();
  for (const [index, record] of (records || []).entries()) {
    const targetKey = campKey(record?.targetId, record?.targetIsMirror);
    const created = numberOr(record?.created);
    if (!nodeByTargetKey.has(targetKey) || created < start || created >= end) continue;
    const key = `${targetKey}:${record?.recordName ||
      `${numberOr(record?.roleId)}:${created}:${index}`}`;
    if (!uniqueRecords.has(key)) uniqueRecords.set(key, { ...record, _order: index });
  }

  const recordsByTarget = new Map();
  for (const record of uniqueRecords.values()) {
    const targetKey = campKey(record?.targetId, record?.targetIsMirror);
    const list = recordsByTarget.get(targetKey) || [];
    list.push(record);
    recordsByTarget.set(targetKey, list);
  }

  const labelsByAttacker = new Map();
  const metalNames = { 1: "金", 2: "银", 3: "铜" };
  const difficultyNames = { 1: "普通", 2: "困难", 3: "炼狱" };
  for (const [targetKey, targetRecords] of recordsByTarget) {
    targetRecords.sort((a, b) => numberOr(a?.created) - numberOr(b?.created) ||
      numberOr(a?._order) - numberOr(b?._order));
    let successfulHits = 0;
    for (const record of targetRecords) {
      if (record?.isWin !== false && record?.isWin !== 0) continue;
      const difficulty = successfulHits < 3 ? 1 : successfulHits < 4 ? 2 : 3;
      successfulHits++;
      const attackerId = numberOr(record?.roleId);
      if (!attackerId) continue;
      const identity = identityForNode(nodeByTargetKey.get(targetKey));
      const label = `${metalNames[identity] || ""}${difficultyNames[difficulty] || ""}`;
      const counts = labelsByAttacker.get(attackerId) || new Map();
      counts.set(label, numberOr(counts.get(label)) + 1);
      labelsByAttacker.set(attackerId, counts);
    }
  }

  return new Map([...labelsByAttacker].map(([roleId, counts]) => [
    roleId,
    [...counts].map(([label, count]) => `${label}*${count}`).join("，"),
  ]));
};

export const buildCampMemberAttackStats = ({ members, records, now = new Date() }) => {
  const { start, end } = getLocalDayRangeSeconds(now);
  const uniqueRecords = new Map();
  for (const [index, record] of (records || []).entries()) {
    const created = numberOr(record?.created);
    if (created < start || created >= end) continue;
    const key = record?.recordName ||
      `${numberOr(record?.targetId)}:${numberOr(record?.roleId)}:${created}:${index}`;
    if (!uniqueRecords.has(key)) uniqueRecords.set(key, record);
  }

  const totals = new Map();
  for (const record of uniqueRecords.values()) {
    const roleId = numberOr(record?.roleId);
    if (!roleId) continue;
    const current = totals.get(roleId) || { attacks: 0, successes: 0 };
    current.attacks++;
    // club_getdefenserecord 以被挑战的防守方为视角：isWin=false 表示
    // 防守方失败，也就是记录中的 roleId（进攻成员）挑战成功。
    if (record?.isWin === false || record?.isWin === 0) current.successes++;
    totals.set(roleId, current);
  }

  return mapEntries(members)
    .map(([, member]) => {
      const roleId = numberOr(member?.roleId);
      const total = totals.get(roleId) || { attacks: 0, successes: 0 };
      return {
        roleId,
        name: member?.name || String(roleId),
        headImg: member?.headImg || "",
        attacks: total.attacks,
        successes: total.successes,
        failures: Math.max(0, total.attacks - total.successes),
        remainingSuccesses: Math.min(
          Math.max(0, DAILY_SUCCESS_LIMIT - total.successes),
          Math.max(0, DAILY_ATTACK_LIMIT - total.attacks),
        ),
      };
    })
    .filter((member) => member.roleId > 0)
    .sort((a, b) => b.remainingSuccesses - a.remainingSuccesses ||
      a.attacks - b.attacks || a.name.localeCompare(b.name, "zh-CN"));
};

export async function runCampMemberAttackStats({
  send,
  addLog,
  shouldStop = () => false,
  now = new Date(),
}) {
  const state = getClubPayload(await send("club_getinfo", {}, 10000));
  const targets = listOpponentTargets(state.club, now);
  if (!targets.length) throw new Error("当前没有可读取挑战记录的对手目标");

  const ownTargets = listOwnCampTargets(state, now);
  if (!ownTargets.length) throw new Error("未识别到我方营地布阵，无法生成完整攻防战报");

  const records = [];
  for (const [index, target] of targets.entries()) {
    if (shouldStop()) throw new Error("任务已停止");
    const roleId = numberOr(target.member?.roleId);
    const isMirror = isMirrorDefender(target.member);
    // 镜像营地与真实营地共用 roleId，但挑战记录是独立的一份：
    // 必须带 targetIsMirror:true 才能取到镜像营地当天的记录。
    const response = await send("club_getdefenserecord",
      isMirror ? { targetId: roleId, targetIsMirror: true } : { targetId: roleId },
      10000);
    const targetRecords = response?.records || response?.body?.records || [];
    for (const record of targetRecords) {
      records.push({ ...record, targetId: roleId, targetIsMirror: isMirror });
    }
    if ((index + 1) % 10 === 0 || index + 1 === targets.length) {
      addLog(`挑战记录读取进度 ${index + 1}/${targets.length}`, "info");
    }
  }

  const defenseRecords = [];
  for (const [index, target] of ownTargets.entries()) {
    if (shouldStop()) throw new Error("任务已停止");
    const response = await send("club_getdefenserecord", {
      targetId: numberOr(target.member?.roleId),
    }, 10000);
    const targetRecords = response?.records || response?.body?.records || [];
    for (const record of targetRecords) {
      defenseRecords.push({ ...record, targetId: numberOr(target.member?.roleId) });
    }
    if ((index + 1) % 10 === 0 || index + 1 === ownTargets.length) {
      addLog(`我方防守记录读取进度 ${index + 1}/${ownTargets.length}`, "info");
    }
  }

  const stats = buildCampMemberAttackStats({ members: state.club?.members, records, now });
  const memberIds = new Set(stats.map((member) => member.roleId));
  const { start: todayStart, end: todayEnd } = getLocalDayRangeSeconds(now);
  const clubName = state.club?.name || state.club?.legionName ||
    records.find((record) => memberIds.has(numberOr(record?.roleId)) &&
      numberOr(record?.created) >= todayStart && numberOr(record?.created) < todayEnd &&
      record?.legionName)?.legionName ||
    `俱乐部${state.club?.legionId || ""}`;
  addLog(`=== ${clubName} 今日成员攻打情况（共 ${stats.length} 人）===`, "success");
  stats.forEach((member, index) => addLog(
    `${index + 1}. ${member.name}：攻打 ${member.attacks} 次，成功 ${member.successes} 次，失败 ${member.failures} 次，剩余可成功 ${member.remainingSuccesses} 次`,
    "info",
  ));
  const opponent = findCurrentOpponent(state.club, now) || {};
  const opponentDefenseProgress = buildCampTargetDefenseStats({ records, now });
  const ownDefenseProgress = buildCampTargetDefenseStats({ records: defenseRecords, now });
  const ownAttackReports = buildCampSuccessfulAttackReports({ records, targets, now });
  const opponentAttackReports = buildCampSuccessfulAttackReports({
    records: defenseRecords,
    targets: ownTargets,
    now,
  });
  const buildDefender = ({ nodeId, member }, progressMap) => {
    const roleId = numberOr(member?.roleId);
    // 已逐个目标读取了左侧“记录”所对应的协议数据；没有今天记录就是0次，
    // 不再使用 club.members 的累计攻打次数来推断目标难度。
    // 镜像营地与真实营地 roleId 相同，按 roleId|mirror 分别取各自的进度。
    const progress = progressMap.get(campKey(roleId, isMirrorDefender(member))) ||
      { challengeCnt: 0, failCnt: 0 };
    const challengeCnt = progress.challengeCnt;
    const failCnt = progress.failCnt;
    const difficultyState = getMemberDifficultyState(progress);
    return {
      roleId,
      nodeId,
      region: regionForNode(nodeId),
      identity: identityForNode(nodeId),
      name: member?.name || String(member?.roleId || ""),
      headImg: member?.headImg || "",
      redQuench: numberOr(member?.custom?.red_quench_cnt ?? member?.red),
      power: numberOr(member?.power ?? member?.custom?.s_power),
      challengeCnt,
      defenseWins: Math.min(challengeCnt, failCnt),
      defenseLosses: Math.max(0, challengeCnt - failCnt),
      difficulty: difficultyState.difficulty,
      remainingHp: difficultyState.remainingHp,
      defeated: difficultyState.remainingHp <= 0,
    };
  };
  const ownDefenders = ownTargets.map((target) => buildDefender(target, ownDefenseProgress));
  const opponentDefenders = targets.map((target) => buildDefender(target, opponentDefenseProgress));
  const opponentRoster = Object.fromEntries(opponentDefenders
    .map((member, index) => [index + 1, member]));
  const opponentAttackStats = buildCampMemberAttackStats({
    members: opponentRoster,
    records: defenseRecords,
    now,
  });
  const opponentAttackById = new Map(opponentAttackStats.map((member) => [member.roleId, member]));
  const ownDefenseById = new Map(ownDefenders.map((member) => [member.roleId, member]));
  const opponentDefenseById = new Map(opponentDefenders.map((member) => [member.roleId, member]));
  const memberById = new Map(mapEntries(state.club?.members)
    .map(([, member]) => [numberOr(member?.roleId), member]));
  const ownMembers = stats.map((stat) => {
    const member = memberById.get(stat.roleId) || {};
    const defense = ownDefenseById.get(stat.roleId) || {};
    return {
      ...stat,
      job: numberOr(member?.job),
      redQuench: numberOr(member?.custom?.red_quench_cnt ?? member?.red),
      power: numberOr(member?.power ?? member?.custom?.s_power),
      nodeId: defense.nodeId || 0,
      region: defense.region || 0,
      identity: defense.identity || 0,
      difficulty: defense.difficulty || 0,
      defenseWins: defense.defenseWins || 0,
      defenseLosses: defense.defenseLosses || 0,
      remainingHp: defense.remainingHp ?? 0,
      defeated: Boolean(defense.defeated),
      attackReport: ownAttackReports.get(stat.roleId) || "",
    };
  }).sort((a, b) => (a.region || 99) - (b.region || 99) ||
    (a.nodeId || 99) - (b.nodeId || 99) || a.name.localeCompare(b.name, "zh-CN"));
  const opponentMembers = opponentDefenders.map((defense) => {
    const attack = opponentAttackById.get(defense.roleId) || {};
    return {
      ...defense,
      attacks: attack.attacks || 0,
      successes: attack.successes || 0,
      failures: attack.failures || 0,
      remainingSuccesses: attack.remainingSuccesses ?? 3,
      attackReport: opponentAttackReports.get(defense.roleId) || "",
      defenseWins: opponentDefenseById.get(defense.roleId)?.defenseWins || 0,
      defenseLosses: opponentDefenseById.get(defense.roleId)?.defenseLosses || 0,
    };
  }).sort((a, b) => (a.region || 99) - (b.region || 99) || a.nodeId - b.nodeId);
  const opponentName = opponent?.name || opponent?.legionName ||
    opponent?.info?.name || opponent?.oppoName || "对手俱乐部";
  let scores = getCampReportScoreSummary(state, now);
  let rankError = "";
  if (scores.opponentWeekScore === null || scores.ownRank === null || scores.opponentRank === null) {
    try {
      // 左侧“排行”的真实协议是 club_getgrouprank；club_getinfo 只带本方
      // weekScore，必须从同组排行榜按当前对手 legionId/name 匹配。
      // 游戏端真实请求 params 为空；额外传 groupId 会导致部分服务器不返回
      // 当前分组榜。响应在不同运行环境可能位于业务体或 _rawData 中。
      const rankResponse = await send("club_getgrouprank", {}, 10000);
      state.campGroupRank = rankResponse?._rawData ?? rankResponse?.rawData ??
        rankResponse?.decodedBody ?? rankResponse?.body ?? rankResponse ?? {};
      scores = getCampReportScoreSummary(state, now);
    } catch (error) {
      rankError = error.message;
      addLog(`营地排行榜读取失败，本周对手总分暂显示“-”：${rankError}`, "warning");
    }
  }
  return {
    clubId: String(state.club?.legionId || ""),
    clubName,
    opponentName,
    stats,
    report: {
      generatedAt: now,
      clubName,
      opponentName,
      ...scores,
      rankError,
      ownAlive: ownDefenders.filter((member) => !member.defeated).length,
      opponentAlive: opponentDefenders.filter((member) => !member.defeated).length,
      ownMembers,
      opponentMembers,
    },
    targetCount: targets.length,
    ownTargetCount: ownTargets.length,
  };
}

export const regionForNode = (nodeId) => Math.ceil(numberOr(nodeId) / 10);

// 每个区域内部均按同一套十人格位排布：3号位为统帅，2/4/8号位
// 为骁将，其余为先锋。身份与上中下区域是两个独立维度。
export const identityForNode = (nodeId) => {
  const normalized = numberOr(nodeId);
  if (normalized < 1 || normalized > 30) return 0;
  const positionInRegion = (normalized - 1) % 10 + 1;
  if (positionInRegion === 3) return 1;
  if ([2, 4, 8].includes(positionInRegion)) return 2;
  return 3;
};

export const buildClubTeamSetParams = (response) => {
  const teamInfo = response?.teamInfo || response?.roleBattleTeam ||
    response?.role || response?.body?.role || response;
  const sourceTeam = teamInfo?.team || teamInfo?.battleTeam;
  const battleTeam = {};
  for (const [slot, hero] of mapEntries(sourceTeam)) {
    battleTeam[String(slot)] = numberOr(hero?.id ?? hero?.heroId ?? hero);
  }
  if (!Object.values(battleTeam).some(Boolean)) {
    throw new Error("未读取到俱乐部阵容，请先在游戏内设置营地防守阵容");
  }
  return {
    lordWeaponId: numberOr(teamInfo?.weaponId ?? teamInfo?.lordWeaponId),
    petUId: teamInfo?.petUId || teamInfo?.petData?.petUId || "",
    battleTeam,
  };
};

export const simulateCampTarget = async ({
  sendPvp,
  targetId,
  count,
  shouldStop = () => false,
}) => {
  let wins = 0;
  let attempts = 0;
  let consecutiveLosses = 0;
  const requested = Math.max(1, Math.min(100, numberOr(count, 10)));
  for (let index = 0; index < requested; index++) {
    if (shouldStop()) throw new Error("任务已停止");
    const response = await sendPvp(targetId);
    const result = extractBattleResult(response);
    const isWin = normalizeBattleWin(result?.isWin, result);
    if (isWin === null) {
      throw new Error("切磋响应缺少战斗结果");
    }
    attempts++;
    if (isWin) {
      wins++;
      consecutiveLosses = 0;
    } else {
      consecutiveLosses++;
      if (consecutiveLosses >= 5) {
        return { attempts, wins, winRate: 0, earlyStopped: true };
      }
    }
  }
  return { attempts, wins, winRate: wins / attempts, earlyStopped: false };
};

export const isClubWarChallengeTime = (date = new Date()) => {
  const weekday = date.getDay();
  const minutes = date.getHours() * 60 + date.getMinutes();
  return weekday >= 2 && weekday <= 4 && minutes >= 8 * 60 && minutes < 22 * 60;
};

const getClubPayload = (response) => ({
  club: response?.club || response?.body?.club || {},
  siege: response?.siege || response?.body?.siege || {},
});

const extractBattleResult = (response) =>
  response?.battleData?.result ??
  response?.body?.battleData?.result ??
  response?._raw?.body?.battleData?.result ??
  response?.result ??
  response?.body?.result;

const normalizeBattleWin = (value, result) => {
  if (typeof value === "boolean") return value;
  if (value === 0 || value === 1) return value === 1;
  // BON 会省略等于类型默认值的字段。营地切磋/攻打失败时 isWin 的
  // 默认值是 false，因此真实失败回包只有完整双方战斗数据而没有 isWin。
  // 只在双方数据都存在时按失败处理，避免把残缺或错误响应误判为正常失败。
  if (
    (value === undefined || value === null) &&
    result && typeof result === "object" &&
    result.sponsor && result.accept
  ) {
    return false;
  }
  return null;
};

export async function runCampAttackForAccount({
  tokenId,
  roleId,
  settings,
  send,
  addLog,
  shouldStop = () => false,
  delay = async () => {},
}) {
  const config = {
    regionPriority: normalizePriorityList(
      settings?.regionPriority,
      [1, 2, 3],
      [...DEFAULT_CAMP_ATTACK_SETTINGS.regionPriority],
    ),
    identityPriority: normalizePriorityList(
      settings?.identityPriority,
      [1, 2, 3],
      [...DEFAULT_CAMP_ATTACK_SETTINGS.identityPriority],
    ),
    difficultyPriority: normalizePriorityList(
      settings?.difficultyPriority,
      [1, 2, 3],
      [...DEFAULT_CAMP_ATTACK_SETTINGS.difficultyPriority],
    ),
    dimensionOrder: normalizeDimensionOrder(settings?.dimensionOrder),
    consecutiveFailLimit: Math.max(
      1,
      Math.min(10, numberOr(settings?.consecutiveFailLimit, 3)),
    ),
  };
  let state = getClubPayload(await send("club_getinfo", {}, 10000));
  const initialProgress = getCurrentAttackProgress(state.siege, new Date(), roleId);
  // 攻打次数只由游戏每日上限与今日已用次数决定（成功 3 次后自动提前结束）
  const allowedAttempts = Math.max(0, DAILY_ATTACK_LIMIT - initialProgress.attackCnt);
  if (allowedAttempts <= 0 || initialProgress.aSuccessCnt >= DAILY_SUCCESS_LIMIT) {
    addLog(
      `今日营地已攻打 ${initialProgress.attackCnt}/${DAILY_ATTACK_LIMIT} 次、成功 ${initialProgress.aSuccessCnt}/${DAILY_SUCCESS_LIMIT} 次，次数或成功次数已用完`,
      "success",
    );
    return {
      performed: 0,
      successes: 0,
      simulations: 0,
      switched: 0,
      aSuccessCnt: initialProgress.aSuccessCnt,
    };
  }
  if (shouldReserveCampAttemptsForAirdrop(initialProgress)) {
    const quota = getCampRemainingQuota(initialProgress);
    addLog(
      `今日剩余攻打 ${quota.remainingAttacks} 次、还差 ${quota.remainingSuccesses} 次成功，已停止普通攻打并保留次数给空投`,
      "success",
    );
    return {
      performed: 0,
      successes: 0,
      simulations: 0,
      switched: 0,
      aSuccessCnt: initialProgress.aSuccessCnt,
    };
  }
  const teamResponse = await send("role_getroleinfo", {}, 10000);
  const teamSetParams = buildClubTeamSetParams(teamResponse);

  const labelOf = (options, value) =>
    options.find((option) => option.value === value)?.label || String(value);
  const joinLabels = (options, values) =>
    (values || []).map((value) => labelOf(options, value)).join(" > ");
  addLog(
    `今日已攻打 ${initialProgress.attackCnt}/${DAILY_ATTACK_LIMIT} 次、成功 ${initialProgress.aSuccessCnt}/${DAILY_SUCCESS_LIMIT} 次，本次最多还能打 ${allowedAttempts} 次（打出 3 次成功后提前结束）`,
    "info",
  );
  addLog(
    `目标筛选：区域 ${joinLabels(CAMP_REGION_OPTIONS, config.regionPriority)}；身份 ${joinLabels(CAMP_IDENTITY_OPTIONS, config.identityPriority)}；难度 ${joinLabels(CAMP_DIFFICULTY_OPTIONS, config.difficultyPriority)}`,
    "info",
  );
  addLog(
    `排序方式：${config.dimensionOrder.map((key) => CAMP_DIMENSION_LABELS[key]).join(" > ")}${config.dimensionOrder.length < 4 ? "（未列出的维度只筛选范围）" : ""}；连续失败 ${config.consecutiveFailLimit} 次换目标`,
    "info",
  );
  // 配置快照：日志与界面不一致时，用这一行核对本次真正使用的设置
  addLog(
    `设置快照：维度顺序[${config.dimensionOrder.join(", ")}]；区域[${config.regionPriority.join(", ")}]；身份[${config.identityPriority.join(", ")}]；难度[${config.difficultyPriority.join(", ")}]`,
    "info",
  );

  const allTargets = listOpponentTargets(state.club);
  const buildQueue = (targets) =>
    buildCampTargetQueue({
      targets,
      regionPriority: config.regionPriority,
      identityPriority: config.identityPriority,
      difficultyPriority: config.difficultyPriority,
      dimensionOrder: config.dimensionOrder,
    });
  let queue = buildQueue(allTargets);
  // 格位数据不含战力，先给本次要比较的目标补齐战力再排序，
  // 否则「敌方战力从低到高」会退化成格位号顺序。
  // 查询失败的目标记入 powerFailed，本次运行不再重复请求。
  const powerFailed = new Set();
  let powerStats = { fetched: 0, cached: 0, failed: 0, lastError: "" };
  if (queue.length && config.dimensionOrder.includes(CAMP_PINNED_DIMENSION)) {
    const missing = queue.filter((target) => !(numberOr(target.power) > 0));
    if (missing.length) {
      powerStats = await fetchCampTargetPowers({
        targets: missing,
        send,
        shouldStop,
        failedSet: powerFailed,
      });
      queue = buildQueue(allTargets);
      if (powerStats.fetched || powerStats.failed) {
        addLog(
          `敌方战力查询：新查 ${powerStats.fetched} 个、缓存命中 ${powerStats.cached} 个${powerStats.failed ? `、失败 ${powerStats.failed} 个（${powerStats.lastError || "未知原因"}，失败的目标排在最后）` : ""}`,
          powerStats.failed ? "warning" : "info",
        );
      }
    } else {
      powerStats.cached = queue.length;
    }
  }
  // 被排除的目标要逐个说明原因，避免“战力低却没排前面”这类误判：
  // 已无法挑战（defeated）的格位不参与排序，也不会被攻打。
  const regionSet = new Set(config.regionPriority);
  const identitySet = new Set(config.identityPriority);
  const difficultySet = new Set(config.difficultyPriority);
  const queuedNodes = new Set(queue.map((target) => target.nodeId));
  const excludedDetails = allTargets
    .filter((target) => !queuedNodes.has(numberOr(target.nodeId)))
    .map((target) => {
      const name = target.member?.name || numberOr(target.member?.roleId);
      const region = regionForNode(target.nodeId);
      const identity = identityForNode(target.nodeId);
      if (target.member?.defeated) return `${name}(已击败)`;
      if (!regionSet.has(region)) return `${name}(区域${region}不在所选)`;
      if (!identitySet.has(identity)) {
        return `${name}(${labelOf(CAMP_IDENTITY_OPTIONS, identity)}不在所选)`;
      }
      const difficulty = getMemberDifficultyState(target.member).difficulty;
      if (!difficultySet.has(difficulty)) {
        return `${name}(${labelOf(CAMP_DIFFICULTY_OPTIONS, difficulty)}不在所选)`;
      }
      return `${name}(未知原因)`;
    });
  if (!queue.length) {
    addLog(
      `没有符合所选区域/身份/难度的目标${excludedDetails.length ? `，已排除：${excludedDetails.join("、")}` : ""}，跳过玩家攻打`,
      "warning",
    );
    return {
      performed: 0,
      successes: 0,
      simulations: 0,
      switched: 0,
      aSuccessCnt: initialProgress.aSuccessCnt,
    };
  }
  const formatPower = (value) => {
    const number = numberOr(value);
    if (!number) return "战力未知";
    return number >= 10000 ? `${(number / 10000).toFixed(0)}万` : String(number);
  };
  const describeTarget = (target) =>
    `区域${target.region}${labelOf(CAMP_IDENTITY_OPTIONS, target.identity)}${labelOf(CAMP_DIFFICULTY_OPTIONS, target.difficulty)}·${target.mirror ? "[镜像]" : ""}${target.name}(${formatPower(target.power)})`;
  addLog(
    `共 ${queue.length} 个可打目标，顺序：${queue.slice(0, 10).map(describeTarget).join(" → ")}${queue.length > 10 ? ` → ...（共 ${queue.length} 个）` : ""}`,
    "info",
  );
  if (excludedDetails.length) {
    addLog(
      `已排除 ${excludedDetails.length} 个：${excludedDetails.slice(0, 10).join("、")}${excludedDetails.length > 10 ? "…" : ""}`,
      "info",
    );
  }

  let performed = 0;
  let successes = 0;
  let switched = 0;
  // 每个目标的连续失败次数；达到阈值后放弃该目标，重新按优先级取下一个
  const failureStreak = new Map();
  const abandoned = new Set();
  const canContinue = () => {
    const progress = getCurrentAttackProgress(state.siege, new Date(), roleId);
    return !shouldStop() && performed < allowedAttempts &&
      progress.attackCnt < DAILY_ATTACK_LIMIT &&
      progress.aSuccessCnt < DAILY_SUCCESS_LIMIT &&
      !shouldReserveCampAttemptsForAirdrop(progress);
  };
  const refreshState = async () => {
    state = getClubPayload(await send("club_getinfo", {}, 10000));
    return state;
  };
  const pickNextTarget = () => buildQueue(listOpponentTargets(state.club))
    .filter((target) => !abandoned.has(target.nodeId))[0];

  let staleRetries = 0;
  let staleSkips = 0;
  while (canContinue() && successes < DAILY_SUCCESS_LIMIT) {
    // 每次攻打前按最新状态重新排序：目标难度会随成功次数变化，
    // 优先级更高的普通目标应当排到已经变困难的目标前面。
    let target = pickNextTarget();
    // 新进入可选范围的目标（例如难度变了）可能还没有战力，
    // 先补查一次再决定顺序；查询失败的目标会被排到最后。
    if (target && !(numberOr(target.power) > 0) && !powerFailed.has(numberOr(target.roleId))) {
      const stats = await fetchCampTargetPowers({
        targets: [target],
        send,
        shouldStop,
        failedSet: powerFailed,
      });
      if (stats.fetched) target = pickNextTarget();
    }
    if (!target) {
      addLog("没有剩余符合所选条件的目标，结束玩家攻打", "warning");
      break;
    }

    let response;
    try {
      response = await send("club_attack", {
        nodeId: target.nodeId,
        targetId: numberOr(target.member.roleId),
        // 镜像格位必须带 targetIsMirror，真实格位带 false：
        // 服务端按 roleId + mirror 定位防守记录，缺这个字段会报 13000070。
        targetIsMirror: isMirrorDefender(target.member),
        challengeCnt: numberOr(target.member.challengeCnt),
        failCnt: numberOr(target.member.failCnt),
        useItem: false,
        teamSetParams,
      }, 20000);
    } catch (error) {
      if (/13000070/.test(error?.message || "")) {
        // 先刷新真实状态重试；仍失败说明这个格位打不了（例如镜像格位状态与
        // 本地不同步），放弃它继续下一个目标，不能让一个格位拖死整个账号。
        await refreshState();
        if (staleRetries < 2) {
          staleRetries++;
          addLog(
            `目标状态已变化（13000070），已刷新后重试 ${staleRetries}/2${target.mirror ? "（镜像格位）" : ""}`,
            "info",
          );
          continue;
        }
        staleSkips++;
        abandoned.add(target.nodeId);
        addLog(
          `${target.mirror ? "[镜像]" : ""}${target.name} 连续刷新后仍无法攻打（13000070），跳过该目标`,
          "warning",
        );
        if (staleSkips >= 3) {
          throw new Error(
            "连续 3 个目标都返回 13000070，可能是协议参数或活动阶段变化，已停止该账号",
          );
        }
        continue;
      }
      throw error;
    }
    staleRetries = 0;
    performed++;
    const battleResult = extractBattleResult(response);
    const won = normalizeBattleWin(battleResult?.isWin, battleResult);
    if (won === null) {
      await refreshState();
      throw new Error("正式攻打响应缺少战斗结果，已刷新服务器状态并停止该账号");
    }

    const streak = won ? 0 : numberOr(failureStreak.get(target.nodeId)) + 1;
    failureStreak.set(target.nodeId, streak);
    if (won) successes++;
    addLog(
      `区域${target.region}${labelOf(CAMP_IDENTITY_OPTIONS, target.identity)}${labelOf(CAMP_DIFFICULTY_OPTIONS, target.difficulty)} ${target.name} 第 ${performed} 次攻打${won ? "胜利" : "失败"}（今日已成功 ${successes}/${DAILY_SUCCESS_LIMIT}）`,
      won ? "success" : "warning",
    );

    if (!won && streak >= config.consecutiveFailLimit) {
      abandoned.add(target.nodeId);
      switched++;
      addLog(
        `${target.name} 连续失败 ${streak} 次，放弃该目标，按优先级切换下一个（第 ${switched} 次换目标）`,
        "warning",
      );
    }

    await refreshState();
    await delay();
  }

  if (!canContinue() || successes >= DAILY_SUCCESS_LIMIT) {
    addLog(
      `玩家目标阶段结束：攻打 ${performed} 次，成功 ${successes} 次，换目标 ${switched} 次`,
      "info",
    );
  }
  const finalProgress = getCurrentAttackProgress(state.siege, new Date(), roleId);
  return {
    performed,
    successes,
    simulations: 0,
    switched,
    aSuccessCnt: finalProgress.aSuccessCnt,
  };
}

const hasCollectionKey = (collection, key) => {
  if (!collection) return false;
  if (collection instanceof Map || collection instanceof Set) {
    return collection.has(key) || collection.has(String(key));
  }
  if (Array.isArray(collection)) {
    return collection.some((item) => numberOr(item?.id ?? item) === numberOr(key));
  }
  return Object.prototype.hasOwnProperty.call(collection, key) ||
    Object.prototype.hasOwnProperty.call(collection, String(key));
};

const getCollectionNumber = (collection, key) => {
  if (collection instanceof Map) {
    return numberOr(collection.get(key) ?? collection.get(String(key)));
  }
  return numberOr(collection?.[key] ?? collection?.[String(key)]);
};

const getRoleItemQuantity = (response, itemId) => {
  const role = response?.role || response?.body?.role || response || {};
  return numberOr(role?.items?.[itemId]?.quantity ?? role?.items?.[String(itemId)]?.quantity);
};

export async function runCampBonfireLottery({
  send,
  addLog,
  shouldStop = () => false,
  delay = async () => {},
}) {
  // 先读取营地状态，让未进入过篝火界面的账号也完成活动数据初始化。
  await send("club_getinfo", {}, 10000);
  let roleResponse = await send("role_getroleinfo", {}, 10000);
  let material = getRoleItemQuantity(roleResponse, CAMP_BONFIRE_ITEM_ID);
  let draws = 0;

  while (!shouldStop() && material >= CAMP_BONFIRE_DRAW_COST) {
    const before = material;
    await send("club_draw", {}, 10000);
    draws++;
    await delay();

    // 每次抽奖都可能使篝火等级和奖池重置；刷新两份真实状态后再判断
    // 是否还能继续，不能根据首次打开页面时的数量预先计算固定次数。
    await send("club_getinfo", {}, 10000);
    roleResponse = await send("role_getroleinfo", {}, 10000);
    material = getRoleItemQuantity(roleResponse, CAMP_BONFIRE_ITEM_ID);
    if (material >= before) {
      throw new Error("篝火抽奖后材料数量未减少，已停止以避免重复请求");
    }
    addLog(`篝火抽奖第 ${draws} 次完成，剩余篝火石 ${material}`, "success");
  }

  if (shouldStop()) throw new Error("任务已停止");
  addLog(
    draws ? `篝火抽奖完成，共抽取 ${draws} 次` : `篝火石不足 ${CAMP_BONFIRE_DRAW_COST}，无需抽奖`,
    draws ? "success" : "info",
  );
  return { draws, remainingMaterial: material };
}

export const getClaimableCampTaskIds = (siege) => CAMP_TASKS
  .filter((task) => !hasCollectionKey(siege?.taskClaimedMap, task.id))
  .filter((task) => getCollectionNumber(siege?.taskProgress, task.type) >= task.required)
  .map((task) => task.id);

export const getUnclaimedCampTalentLevels = (siege) => {
  const level = Math.max(0, Math.min(CAMP_TALENT_LEVEL_COSTS.length, numberOr(siege?.level)));
  return Array.from({ length: level }, (_, index) => index + 1)
    .filter((rewardLevel) => !hasCollectionKey(siege?.levelReward, rewardLevel));
};

export async function runCampReputationAndTasks({
  send,
  addLog,
  shouldStop = () => false,
}) {
  let clubState = getClubPayload(await send("club_getinfo", {}, 10000));
  let upgradedFrom = numberOr(clubState.siege?.level);
  let currentLevel = upgradedFrom;

  // 游戏里的“一键升级”接口无参数。按真实材料和下一等级消耗判断，既避免材料
  // 不足时报错，也兼容服务端一次升一级或一次升到可升级最高级两种实现。
  while (!shouldStop() && currentLevel < CAMP_TALENT_LEVEL_COSTS.length) {
    const roleResponse = await send("role_getroleinfo", {}, 10000);
    const quantity = getRoleItemQuantity(roleResponse, CAMP_TALENT_ITEM_ID);
    const nextCost = CAMP_TALENT_LEVEL_COSTS[currentLevel];
    if (quantity < nextCost) break;
    await send("club_upgradelevel", {}, 10000);
    clubState = getClubPayload(await send("club_getinfo", {}, 10000));
    const nextLevel = numberOr(clubState.siege?.level);
    if (nextLevel <= currentLevel) {
      throw new Error("声望升级后等级未变化，已停止以避免重复请求");
    }
    currentLevel = nextLevel;
  }
  addLog(
    currentLevel > upgradedFrom
      ? `声望已从 ${upgradedFrom} 级升级到 ${currentLevel} 级`
      : `当前声望 ${currentLevel} 级，材料不足或已满级，无需升级`,
    currentLevel > upgradedFrom ? "success" : "info",
  );

  if (shouldStop()) throw new Error("任务已停止");
  let unclaimedLevels = getUnclaimedCampTalentLevels(clubState.siege);
  const claimedLevels = [];
  while (unclaimedLevels.length) {
    if (shouldStop()) throw new Error("任务已停止");
    const before = unclaimedLevels;
    await send("club_claimlevelreward", {}, 10000);
    clubState = getClubPayload(await send("club_getinfo", {}, 10000));
    const remaining = getUnclaimedCampTalentLevels(clubState.siege);
    const remainingSet = new Set(remaining);
    const newlyClaimed = before.filter((level) => !remainingSet.has(level));
    if (!newlyClaimed.length) {
      throw new Error("声望等级奖励领取后状态未变化");
    }
    claimedLevels.push(...newlyClaimed);
    unclaimedLevels = remaining;
  }
  if (claimedLevels.length) {
    addLog(`已领取声望等级奖励（${claimedLevels.join("、")}级）`, "success");
  } else {
    addLog("没有可领取的声望等级奖励", "info");
  }

  const claimedTasks = [];
  for (const taskId of getClaimableCampTaskIds(clubState.siege)) {
    if (shouldStop()) throw new Error("任务已停止");
    await send("club_taskclaim", { confId: taskId }, 10000);
    claimedTasks.push(taskId);
    clubState = getClubPayload(await send("club_getinfo", {}, 10000));
  }
  addLog(
    claimedTasks.length
      ? `已领取营地任务：${claimedTasks.join("、")}`
      : "没有可领取的营地任务",
    claimedTasks.length ? "success" : "info",
  );
  return { upgradedFrom, currentLevel, claimedLevels, claimedTasks };
}

export function extractCampAccountMeta({ token, roleResponse, legionResponse, clubResponse }) {
  const role = roleResponse?.role || roleResponse?.body?.role || {};
  const info = legionResponse?.info || legionResponse?.body?.info || {};
  const club = clubResponse?.club || clubResponse?.body?.club || {};
  const roleId = numberOr(role.roleId ?? role.id);
  const member = mapEntries(info.members)
    .map(([, value]) => value)
    .find((value) => numberOr(value?.roleId) === roleId);
  return {
    tokenId: token.id,
    tokenName: token.name,
    roleId,
    clubId: String(club.legionId ?? role.legionId ?? info.id ?? ""),
    clubName: info.name || club.name || "未知俱乐部",
    redQuench: numberOr(member?.custom?.red_quench_cnt ?? role.red),
    // 战力：优先取角色自身战力，取不到再看俱乐部成员资料
    power: numberOr(
      role.power ?? role.fightPower ?? role.custom?.s_power ??
      member?.power ?? member?.custom?.s_power,
    ),
  };
}

export function groupCampAccounts(accounts) {
  const groups = new Map();
  for (const account of accounts.filter((item) => item.clubId && item.clubId !== "0")) {
    if (!groups.has(account.clubId)) groups.set(account.clubId, []);
    groups.get(account.clubId).push(account);
  }
  for (const group of groups.values()) {
    // 同俱乐部按战力从低到高排队；都读不到战力时退回按红淬从低到高
    const hasPower = group.some((account) => numberOr(account.power) > 0);
    group.sort((a, b) =>
      (hasPower ? numberOr(a.power) - numberOr(b.power) : 0) ||
      numberOr(a.redQuench) - numberOr(b.redQuench) ||
      String(a.tokenName).localeCompare(String(b.tokenName), "zh-CN"));
  }
  return groups;
}
