import { bonProtocol } from "./bonProtocol.js";
import { classifyCommandCompletion } from "./commandCompletion.js";
import {
  claimApexTaskRewards as claimApexTaskRewardsShared,
} from "./batch/apexTaskClaim.js";

// 辅助函数
const pickArenaTargetId = (targets) => {
  if (!targets) return null;

  // Handle if targets is an array directly
  if (Array.isArray(targets)) {
    const candidate = targets[0];
    return candidate?.roleId || candidate?.id || candidate?.targetId;
  }

  const candidate =
    targets?.rankList?.[0] ||
    targets?.roleList?.[0] ||
    targets?.targets?.[0] ||
    targets?.targetList?.[0] ||
    targets?.list?.[0];

  if (candidate) {
    if (candidate.roleId) return candidate.roleId;
    if (candidate.id) return candidate.id;
    if (candidate.targetId) return candidate.targetId;
  }

  return targets?.roleId || targets?.id || targets?.targetId;
};

const isTodayAvailable = (statisticsTime) => {
  if (!statisticsTime) return true;

  // 如果有时间戳，检查是否为今天
  const today = new Date().toDateString();
  //系统返回得时间戳是秒，要转换成毫秒
  const recordDate = new Date(statisticsTime * 1000).toDateString();

  return today !== recordDate;
};

const getTodayBossId = () => {
  const DAY_BOSS_MAP = [9904, 9905, 9901, 9902, 9903, 9904, 9905]; // 周日~周六
  const dayOfWeek = new Date().getDay();
  return DAY_BOSS_MAP[dayOfWeek];
};

export const DAILY_ACTIVITY_TARGET = 100;

// complete 的键是进度类型（客户端 DailyTaskConf.completeCondition），
// -1 表示已领取。领取接口则必须传 DailyTaskConf.id，两者不可混用。
export const DAILY_TASK_TARGETS = Object.freeze({
  1: 1, 2: 1, 3: 3, 4: 2, 5: 5, 6: 3, 7: 3, 12: 1, 13: 1, 14: 1,
});
// 来源：游戏客户端 DailyTaskConf，竞技场13→8、黑市12→9、盐罐14→10。
export const DAILY_TASK_REWARD_IDS = Object.freeze({
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 12: 9, 13: 8, 14: 10,
});
// 返回领取请求使用的 taskId；状态检查仍按 completeCondition 读取。
export const getClaimableDailyTaskIds = (role) =>
  Object.entries(DAILY_TASK_TARGETS)
    .filter(([type, target]) => Number(role?.dailyTask?.complete?.[type]) >= target)
    .map(([type]) => DAILY_TASK_REWARD_IDS[type])
    .sort((left, right) => left - right);

export const getDailyActivityPoint = (roleData) => {
  const dailyPoint = Number(roleData?.dailyTask?.dailyPoint ?? 0);
  return Number.isFinite(dailyPoint) ? dailyPoint : 0;
};

export const isDailyActivityComplete = (roleData) =>
  getDailyActivityPoint(roleData) >= DAILY_ACTIVITY_TARGET;

export const BLACK_MARKET_DAILY_TASK_ID = 12; // 黑市进度类型；领取ID为9。
export const BRONZE_CHEST_GOODS_ID = 1;
export const PLATINUM_CHEST_GOODS_ID = 3;
export const STORE_PURCHASE_UNLOCK_LEVEL = 4000;

// 宝箱道具ID（游戏背包 items 键）
export const BOX_ITEM_WOOD = 2001; // 木质宝箱
export const BOX_ITEM_DIAMOND = 2005; // 钻石宝箱
export const DAILY_OPEN_BOX_NEED = 3; // 日常任务「开启宝箱」需要的次数
export const DAILY_OPEN_BOX_BATCH = 10; // 实测：≥10 必须 10 的倍数（400122）；不足 10 可"有几个开几个"

export const BOX_ITEM_NAMES = Object.freeze({
  2001: "木质宝箱",
  2002: "青铜宝箱",
  2003: "黄金宝箱",
  2004: "铂金宝箱",
  2005: "钻石宝箱",
});

// 扭蛋累抽奖励：累计每满 10 抽一个档位（stageId = 档位序号）
// 抓包：stageGachaCnt=71 时 claimedStageIdMap 为 1~6、stageId 7（70抽）可领
export const GACHA_STAGE_DRAW_COUNT = 10;

// 扭蛋免费抽取日：每周二/四/六（游戏规则，2026-10-24 用户确认）
export const isGachaFreeDrawDay = (date = new Date()) =>
  [2, 4, 6].includes(date.getDay());

const GACHA_REWARD_ITEM_NAMES = {
  3010: "梦魇袋子",
  37013: "亮纹蛋",
  15002: "淬炼石",
};

/** 扭蛋奖励格式化：type 2 = 货币（itemId 0 钻石 / 其它 金砖） */
export const formatGachaReward = (rewards) =>
  (Array.isArray(rewards) ? rewards : [])
    .map((item) => {
      const value = Number(item?.value || 0);
      if (Number(item?.type) === 2) {
        return `${Number(item?.itemId) === 0 ? "钻石" : "金砖"}×${value}`;
      }
      const name = GACHA_REWARD_ITEM_NAMES[Number(item?.itemId)] || `物品${item?.itemId}`;
      return `${name}×${value}`;
    })
    .filter(Boolean)
    .join("，");

// 从 role.items 读取某个道具的数量（items 结构：{ [itemId]: { quantity } }）
export const getItemQuantity = (role, itemId) => {
  const items = role?.items;
  if (!items) return 0;
  const entry = items[itemId] ?? items[String(itemId)];
  if (entry === undefined || entry === null) return 0;
  const quantity = Number(
    typeof entry === "object"
      ? (entry.quantity ?? entry.count ?? entry.num ?? 0)
      : entry,
  );
  return Number.isFinite(quantity) ? quantity : 0;
};

export const canUseStorePurchaseList = (roleData) => {
  const levelId = Number(roleData?.levelId);
  return !Number.isFinite(levelId) || levelId >= STORE_PURCHASE_UNLOCK_LEVEL;
};

export const isBlackMarketDailyTaskCompleted = (roleData) => {
  const value = roleData?.dailyTask?.complete?.[BLACK_MARKET_DAILY_TASK_ID];
  // 0：未完成；1（或更高）：已完成待领取；-1：奖励已领取。
  return value === -1 || Number(value) >= 1;
};

export const parseBlackMarketState = (response) => {
  const queue = [response];
  const visited = new Set();
  const inspected = [];
  const nestedKeys = [
    "rawData",
    "decodedBody",
    "body",
    "_raw",
    "_rawData",
    "_data",
    "data",
  ];

  while (queue.length > 0) {
    const candidate = queue.shift();
    if (candidate == null || visited.has(candidate)) continue;

    if (typeof candidate === "object") {
      visited.add(candidate);
      const keys = Object.keys(candidate).slice(0, 12);
      inspected.push(keys.length > 0 ? keys.join(",") : "空对象");
    } else {
      inspected.push(typeof candidate);
    }

    const goodsList = candidate?.goodsList;
    // BON会省略数值为0的默认字段：未刷新时响应只有goodsList，refresh不存在。
    // 一旦实际刷新过，服务器才会返回refresh: 1（或更高）。
    const refresh =
      candidate?.refresh === undefined ? 0 : Number(candidate.refresh);
    if (goodsList && typeof goodsList === "object" && Number.isFinite(refresh)) {
      return { goodsList, refresh };
    }

    let bytes = null;
    if (candidate instanceof Uint8Array) {
      bytes = candidate;
    } else if (candidate instanceof ArrayBuffer) {
      bytes = new Uint8Array(candidate);
    } else if (Array.isArray(candidate)) {
      bytes = new Uint8Array(candidate);
    } else if (typeof candidate === "object") {
      const keys = Object.keys(candidate);
      if (keys.length > 0 && keys.every((key) => /^\d+$/.test(key))) {
        bytes = new Uint8Array(
          keys
            .map(Number)
            .sort((a, b) => a - b)
            .map((key) => candidate[key]),
        );
      }
    }

    if (bytes) {
      try {
        queue.push(bonProtocol.decode(bytes));
      } catch {
        // 不是可独立解码的BON体，继续检查其他包装层。
      }
    }

    if (typeof candidate === "object") {
      for (const key of nestedKeys) {
        try {
          const nested = candidate[key];
          if (nested !== undefined && nested !== candidate) queue.push(nested);
        } catch {
          // 某些协议对象使用惰性getter，读取失败时继续尝试其他字段。
        }
      }
    }
  }

  const responseCmd = response?._responseCmd || response?.cmd || "未知";
  const inspectedText = [...new Set(inspected)].slice(0, 4).join(" / ");
  throw new Error(
    `黑市状态返回缺少 goodsList 或 refresh 字段（响应: ${responseCmd}；字段: ${inspectedText || "无"}）`,
  );
};

export const getBlackMarketBuyQuantity = (state, goodsId) => {
  const quantity = Number(state?.goodsList?.[goodsId]?.buy_quantity ?? 0);
  return Number.isFinite(quantity) ? quantity : 0;
};

export const FINAL_REWARD_TASKS = Object.freeze([
  {
    name: "领取周常任务奖励",
    command: "task_claimweekreward",
    params: {},
  },
  {
    name: "领取通行证奖励",
    command: "activity_recyclewarorderrewardclaim",
    params: { actId: 1 },
  },
  {
    name: "领取日常任务奖励",
    command: "task_claimdailyreward",
    params: {},
  },
]);

export const getRemainingLegionBossFights = (
  configuredTimes,
  completedTimes,
  completedToday,
) => {
  const target = Math.max(Number(configuredTimes) || 0, 0);
  const completed = completedToday
    ? Math.max(Number(completedTimes) || 0, 0)
    : 0;
  return Math.max(target - completed, 0);
};

export class DailyTaskRunner {
  constructor(tokenStore, delaySettings = null) {
    this.tokenStore = tokenStore;
    this.delaySettings = delaySettings || {
      commandDelay: 500,
      taskDelay: 500
    };
  }

  log(message, type = "info") {
    if (this.callbacks?.onLog) {
      this.callbacks.onLog({
        time: new Date().toLocaleTimeString(),
        message,
        type,
      });
    }
  }

  async prepareConnection(tokenId) {
    if (this.callbacks?.shouldStop?.()) {
      const error = new Error("任务已停止");
      error.retryable = false;
      throw error;
    }
    if (this.tokenStore.getWebSocketStatus &&
        this.tokenStore.getWebSocketStatus(tokenId) !== "connected") {
      if (!this.callbacks?.ensureConnection) throw new Error("WebSocket未连接");
      this.log("连接已断开，重新建立连接后继续", "warning");
      await this.callbacks.ensureConnection();
    }
  }

  async readDailyRole(tokenId) {
    await this.prepareConnection(tokenId);
    const response = await this.tokenStore.sendGetRoleInfo(tokenId);
    if (!response?.role?.dailyTask) throw new Error("无法核验每日任务：角色响应缺少dailyTask");
    return response.role;
  }

  async claimDailyPoints(tokenId) {
    // 响应丢失或领取失败后复查服务器，只补领，绝不重跑购买动作。
    for (let round = 0; round < 2; round++) {
      const ids = getClaimableDailyTaskIds(await this.readDailyRole(tokenId));
      if (!ids.length) return;
      for (const taskId of ids) {
        try {
          await this.executeGameCommand(tokenId, "task_claimdailypoint", { taskId }, `领取任务奖励${taskId}`);
        } catch (error) {
          this.log(`任务${taskId}领取未确认，将按服务器状态复查: ${error.message}`, "warning");
        }
      }
    }
    const pending = getClaimableDailyTaskIds(await this.readDailyRole(tokenId));
    if (pending.length) throw new Error(`仍有已完成未领取的每日任务: ${pending.join("、")}`);
  }

  /**
   * 日活跃领取（2026-11-27）：黑市采购收尾用，能领多少领多少。
   * 1) 先领已完成未领的每日任务积分（task_claimdailypoint），黑市购买 +15 就是这里入账；
   * 2) 再循环 task_claimdailyreward 领日活跃档位（20/40/60/80/100），
   *    直到服务器回 3500020「没有可领取的日活跃奖励」—— 无论服务器一次全领还是一次一档都能领干净。
   * 任何一步失败只记日志不抛错，不影响黑市采购本身的结果。
   */
  async claimDailyActivityRewards(tokenId) {
    let pointTasks = 0;
    let tierClaims = 0;
    let startPoint = 0;

    // 1) 每日任务积分
    try {
      startPoint = getDailyActivityPoint(await this.readDailyRole(tokenId));
      const ids = getClaimableDailyTaskIds(await this.readDailyRole(tokenId));
      for (const taskId of ids) {
        let result;
        try {
          result = await this.executeGameCommand(tokenId, "task_claimdailypoint", { taskId }, `领取任务积分${taskId}`);
        } catch (error) {
          this.log(`每日任务积分 ${taskId} 领取失败：${error.message}`, "warning");
          continue;
        }
        // executeGameCommand 对「已领取过」不抛错而是返回 {completion}
        if (result?.completion?.kind === "already_completed") continue;
        pointTasks += 1;
      }
    } catch (error) {
      this.log(`读取每日任务状态失败，仍尝试领取活跃档位：${error.message}`, "warning");
    }

    // 2) 日活跃档位
    // 注意：executeGameCommand 对 3500020/200020「没有更多可领取」不抛错，
    // 而是打一条 info 日志并返回 {completion} —— 见到它立刻收尾，避免空转多发请求。
    for (let round = 0; round < 6; round += 1) {
      let result;
      try {
        result = await this.executeGameCommand(tokenId, "task_claimdailyreward", { rewardId: 0 }, "领取日活跃档位奖励");
      } catch (error) {
        this.log(`日活跃档位领取失败：${error.message}`, "warning");
        break;
      }
      if (result?.completion) break;
      tierClaims += 1;
    }

    let finalPoint = startPoint;
    try {
      finalPoint = getDailyActivityPoint(await this.readDailyRole(tokenId));
    } catch (error) {
      // 读不到就用领取前的值
    }
    this.log(
      `日活跃领取完成：任务积分 ${pointTasks} 项，活跃档位 ${tierClaims} 次（活跃 ${startPoint}→${finalPoint}/100）`,
      pointTasks || tierClaims ? "success" : "info",
    );
    return { pointTasks, tierClaims, finalPoint };
  }

  /**
   * 扭蛋累抽奖励（2026-10-24 抓包）。
   *   gacha_getinfo {} → roleGacha {stageGachaCnt 累计抽数, claimedStageIdMap 已领档位}
   *   gacha_claimstagereward {stageId} → resp {roleGacha:{claimedStageIdMap}, reward}
   * 档位 = 累计抽数每满 10 抽一档（stageId 为档位序号）：先按「已抽数 - 已领档位」
   * 算出可领档位，再逐个领取，不会盲发无效请求。
   */
  async claimGachaStageRewards(tokenId) {
    await this.prepareConnection(tokenId);
    let roleGacha = null;
    try {
      const res = await this.tokenStore.sendMessageWithPromise(
        tokenId,
        "gacha_getinfo",
        {},
        8000,
      );
      roleGacha = res?.roleGacha || res?.body?.roleGacha || null;
    } catch (error) {
      this.log(`读取扭蛋信息失败，跳过累抽奖励: ${error.message}`, "warning");
      return;
    }
    if (!roleGacha) {
      this.log("扭蛋信息为空，跳过累抽奖励", "warning");
      return;
    }

    const totalCnt = Number(roleGacha.stageGachaCnt ?? 0);
    const claimedMap = roleGacha.claimedStageIdMap || {};
    const maxStage = Math.floor(totalCnt / GACHA_STAGE_DRAW_COUNT);
    const pending = [];
    for (let stageId = 1; stageId <= maxStage; stageId++) {
      if (claimedMap[stageId] || claimedMap[String(stageId)]) continue;
      pending.push(stageId);
    }
    if (!pending.length) {
      this.log(`扭蛋累计 ${totalCnt} 抽，累抽奖励没有可领取的档位`);
      return;
    }

    this.log(
      `扭蛋累计 ${totalCnt} 抽，可领累抽奖励 ${pending.length} 档：${pending
        .map((stageId) => `${stageId * GACHA_STAGE_DRAW_COUNT}抽`)
        .join("、")}`,
    );

    let claimed = 0;
    for (const stageId of pending) {
      try {
        const res = await this.tokenStore.sendMessageWithPromise(
          tokenId,
          "gacha_claimstagereward",
          { stageId },
          8000,
        );
        claimed++;
        const rewardText = formatGachaReward(res?.reward);
        this.log(
          `累抽奖励 ${stageId * GACHA_STAGE_DRAW_COUNT} 抽领取成功${rewardText ? `：${rewardText}` : ""}`,
          "success",
        );
      } catch (error) {
        const message = String(error?.message || "");
        if (/700010|700020|200020|20002/.test(message) || /未达成|已领取/.test(message)) {
          // 未达成 / 已领过 / 无该档位：正常业务拒绝，跳过继续
          continue;
        }
        if (isRateLimitError(error)) {
          this.log("领取累抽奖励触发限流，停止本次领取", "warning");
          break;
        }
        this.log(`累抽奖励 ${stageId * GACHA_STAGE_DRAW_COUNT} 抽领取失败: ${message}`, "warning");
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    this.log(
      claimed ? `累抽奖励领取完成：成功 ${claimed} 项` : "累抽奖励暂无可领取档位",
      claimed ? "success" : "info",
    );
  }

  /**
   * 领取巅峰任务奖励（2026-10-24 抓包：本局活跃度 50/100 等任务，能领多少领多少）。
   * 具体协议与逐个 confId 尝试的逻辑在 apexTaskClaim.js（批量-日常的测试按钮共用同一段逻辑）。
   */
  async claimApexTaskRewards(tokenId) {
    await this.prepareConnection(tokenId);
    // 不用活跃度预判档位：服务器对「未达成」也回通用拒绝，无法预筛；全量尝试由服务器判定
    const { claimed, skipped } = await claimApexTaskRewardsShared({
      send: (cmd, params, timeout) =>
        this.tokenStore.sendMessageWithPromise(tokenId, cmd, params, timeout),
      log: (text, type) => this.log(text, type),
    });
    if (!skipped) {
      this.log(
        claimed ? `巅峰任务领取完成：成功 ${claimed} 项` : "巅峰任务暂无可领取奖励",
        claimed ? "success" : "info",
      );
    }
  }

  async executeGameCommand(
    tokenId,
    cmd,
    params = {},
    description = "",
    timeout = 8000,
  ) {
    let awaitingCommand = false;
    try {
      await this.prepareConnection(tokenId);
      if (description) this.log(`执行: ${description}`);
      awaitingCommand = true;
      const result = await this.tokenStore.sendMessageWithPromise(
        tokenId,
        cmd,
        params,
        timeout,
      );
      awaitingCommand = false;
      await new Promise((resolve) => setTimeout(resolve, this.delaySettings.commandDelay));
      if (description) this.log(`${description} - 成功`, "success");
      return result;
    } catch (error) {
      const completion = !awaitingCommand || this.callbacks?.shouldStop?.()
        ? null : classifyCommandCompletion(cmd, error);
      if (completion) {
        const tokenName = this.tokenStore.gameTokens.find((t) => t.id === tokenId)?.name || tokenId;
        this.log(`[${tokenName}] ${description || cmd} - ${completion.message}`,
          completion.kind === "nothing_to_claim" ? "info" : "success");
        return { completion };
      }
      if (description) {
        const token = this.tokenStore.gameTokens.find((t) => t.id === tokenId);
        const tokenName = token?.name || tokenId;
        this.log(`[${tokenName}] ${description} - 失败: ${error.message}`, "error");
      }
      throw error;
    }
  }

  /**
   * 日常任务「开启宝箱 3 次」。
   * 实测（2026-10-17 单次开箱测试）：
   * - 数量 ≥10 时必须是 10 的倍数（10 成功、3 失败 400122）；
   * - 库存不足 10 时可以「有几个开几个」（5 个全开成功，3/5 失败）。
   * 执行顺序：
   * 1) 钻石宝箱 ≥ 10 → 开 10 个（日常只需 3 次，一批即完成）；
   * 2) 3 ≤ 钻石宝箱 < 10 → 全部开掉（有几个开几个）；
   * 3) 钻石宝箱 < 3 → 用宝箱积分按「差额」补到 3 个即停（已有 1 个就只再抽 2 个），然后全部开掉；
   * 4) 钻石不够 3 次 → 木质宝箱 ≥ 10 开 10 个，3~9 个全开；不足 3 个开了也完不成，直接不开；
   * 5) 两种都不够 3 次 → 放弃该任务（不浪费箱子）。
   */
  async openDailyBoxes(tokenId) {
    const batch = DAILY_OPEN_BOX_BATCH;
    let role = await this.readDailyRole(tokenId);
    let diamond = getItemQuantity(role, BOX_ITEM_DIAMOND);
    let wood = getItemQuantity(role, BOX_ITEM_WOOD);
    this.log(
      `开箱任务：钻石宝箱 ${diamond} 个，木质宝箱 ${wood} 个（≥10 按 10 开，不足 10 有几个开几个）`,
    );

    // 只补「差额」：已有 1 个就只换到第 3 个为止（再抽 2 个即停），不重复凑满 3 个
    if (diamond < DAILY_OPEN_BOX_NEED) {
      const exchanged = await this.topUpDiamondBoxFromBoxPoint(
        tokenId,
        DAILY_OPEN_BOX_NEED - diamond,
        role,
      );
      if (exchanged > 0) {
        role = await this.readDailyRole(tokenId);
        diamond = getItemQuantity(role, BOX_ITEM_DIAMOND);
        wood = getItemQuantity(role, BOX_ITEM_WOOD);
        this.log(`积分兑换完成，当前钻石宝箱 ${diamond} 个`);
      }
    }

    // 开箱数量：≥10 按 10 的倍数开一批；不足 10 有几个开几个（实测允许）。
    // 开箱失败只记 warning，不抛出，避免把整个日常任务链带崩。
    const tryOpen = async (itemId, stock, label) => {
      const amount = stock >= batch ? batch : stock;
      if (amount <= 0) return false;
      try {
        await this.executeGameCommand(
          tokenId,
          "item_openbox",
          { itemId, number: amount },
          `开启${label} ${amount} 个`,
        );
        return true;
      } catch (error) {
        this.log(`开启${label} ${amount} 个失败：${error.message}`, "warning");
        return false;
      }
    };

    // 需要 3 次开箱，开几个算几次：优先钻石（≥3 个才够），否则木质（≥3 个够），
    // 两种都不够 3 个时用两边合计凑够（先钻石后木质）。
    if (diamond >= DAILY_OPEN_BOX_NEED) {
      if (await tryOpen(BOX_ITEM_DIAMOND, diamond, "钻石宝箱")) return;
      this.log("钻石宝箱开启失败，改为尝试木质宝箱", "warning");
    } else if (diamond > 0) {
      this.log(
        `钻石宝箱只有 ${diamond} 个（不足 ${DAILY_OPEN_BOX_NEED} 次），改用木质宝箱`,
        "warning",
      );
    } else {
      this.log("没有钻石宝箱（积分兑换也没换到），改用木质宝箱", "warning");
    }

    if (wood >= DAILY_OPEN_BOX_NEED) {
      if (await tryOpen(BOX_ITEM_WOOD, wood, "木质宝箱")) return;
    } else if (wood > 0) {
      this.log(
        `木质宝箱只有 ${wood} 个（不足 ${DAILY_OPEN_BOX_NEED} 次），开了也完不成任务，不开`,
        "warning",
      );
    }

    this.log(
      `钻石宝箱 ${diamond} 个、木质宝箱 ${wood} 个都不够 ${DAILY_OPEN_BOX_NEED} 次，跳过「开启宝箱」任务`,
      "warning",
    );
  }

  /**
   * 用宝箱积分兑换开箱，补够缺的钻石宝箱就停（绝不一次把积分兑完）。
   * 协议（2026-10-17 抓包）：item_claimboxpointreward {} → 响应 item_openboxresp，
   * role.boxPoint 为兑换后剩余积分，reward[].itemId 为本次随机得到的宝箱。
   * 返回本次实际获得的钻石宝箱个数。
   */
  async topUpDiamondBoxFromBoxPoint(tokenId, missingCount, role) {
    if (missingCount <= 0) return 0;

    let boxPoint = Number(role?.boxPoint ?? 0);
    if (!Number.isFinite(boxPoint)) boxPoint = 0;
    if (boxPoint <= 0) {
      this.log("宝箱积分为 0，跳过积分兑换", "warning");
      return 0;
    }

    let gained = 0;
    let attempts = 0;
    const MAX_ATTEMPTS = 100; // 防跑飞：单次任务最多兑换 100 次
    this.log(`钻石宝箱还差 ${missingCount} 个，开始用宝箱积分（现有 ${boxPoint}）兑换`);

    while (gained < missingCount && attempts < MAX_ATTEMPTS) {
      if (this.callbacks?.shouldStop?.()) break;
      attempts++;

      let res;
      try {
        await this.prepareConnection(tokenId);
        res = await this.tokenStore.sendMessageWithPromise(
          tokenId,
          "item_claimboxpointreward",
          {},
          8000,
        );
        await new Promise((resolve) =>
          setTimeout(resolve, this.delaySettings.commandDelay),
        );
      } catch (error) {
        this.log(`宝箱积分兑换失败，停止兑换: ${error.message}`, "warning");
        break;
      }

      const rewards = Array.isArray(res?.reward) ? res.reward : [];
      const boxNames = rewards
        .map(
          (item) =>
            `${BOX_ITEM_NAMES[Number(item.itemId)] || item.itemId}×${item.value ?? 1}`,
        )
        .join("、");

      const nextBoxPoint = Number(res?.role?.boxPoint);
      if (Number.isFinite(nextBoxPoint)) boxPoint = nextBoxPoint;
      if (rewards.some((item) => Number(item.itemId) === BOX_ITEM_DIAMOND)) {
        gained++;
      }

      this.log(
        `积分兑换第 ${attempts} 次：获得 ${boxNames || "未知奖励"}，剩余积分 ${boxPoint}（已得钻石宝箱 ${gained} 个）`,
      );

      if (!rewards.length) break; // 异常响应，避免死循环
    }

    if (attempts >= MAX_ATTEMPTS && gained < missingCount) {
      this.log(`积分兑换达到上限 ${MAX_ATTEMPTS} 次，停止兑换`, "warning");
    }
    return gained;
  }

  async switchToFormationIfNeeded(tokenId, targetFormation, formationName) {
    try {
      // 尝试从本地缓存获取当前阵容信息
      // 注意：这里直接读取 store 中的 gameData 可能不是最新的，如果是批量跑，建议每次都获取最新的
      // 或者我们假设 tokenStore.gameData 会随着 sendMessage 更新（如果 store 有处理逻辑）
      // 安全起见，这里先从服务器获取

      this.log(`检查${formationName}配置...`);
      const teamInfo = await this.executeGameCommand(
        tokenId,
        "presetteam_getinfo",
        {},
        "获取阵容信息",
      );

      if (!teamInfo || !teamInfo.presetTeamInfo) {
        this.log(`阵容信息异常: ${JSON.stringify(teamInfo)}`, "warning");
      }

      const currentFormation = teamInfo?.presetTeamInfo?.useTeamId;
      this.log(`当前阵容: ${currentFormation}`);

      if (currentFormation === targetFormation) {
        this.log(
          `当前已是${formationName}${targetFormation}，无需切换`,
          "success",
        );
        return false;
      }

      this.log(
        `当前阵容: ${currentFormation}, 目标阵容: ${targetFormation}，开始切换...`,
      );
      await this.executeGameCommand(
        tokenId,
        "presetteam_saveteam",
        { teamId: targetFormation },
        `切换到${formationName}${targetFormation}`,
      );

      this.log(`成功切换到${formationName}${targetFormation}`, "success");
      return true;
    } catch (error) {
      this.log(`阵容检查失败，尝试强制切换: ${error.message}`, "warning");
      try {
        await this.executeGameCommand(
          tokenId,
          "presetteam_saveteam",
          { teamId: targetFormation },
          `强制切换到${formationName}${targetFormation}`,
        );
        return true;
      } catch (fallbackError) {
        this.log(`强制切换也失败: ${fallbackError.message}`, "error");
        throw fallbackError;
      }
    }
  }

  async buyLowLevelBlackMarketChests(tokenId) {
    const getState = async (description = "读取黑市状态") => {
      const response = await this.executeGameCommand(
        tokenId,
        "store_goodslist",
        { storeId: 1 },
        description,
      );
      return parseBlackMarketState(response);
    };

    const buyChestIfNeeded = async (state, goodsId, description) => {
      if (getBlackMarketBuyQuantity(state, goodsId) > 0) {
        this.log(`${description}：服务器显示当前轮已购买，跳过`, "success");
        return { purchased: false, alreadyPurchased: true };
      }

      try {
        await this.executeGameCommand(
          tokenId,
          "store_buy",
          { goodsId },
          description,
        );
        return { purchased: true, alreadyPurchased: false };
      } catch (error) {
        this.log(`${description}失败，继续执行低等级黑市流程`, "warning");
        return { purchased: false, alreadyPurchased: false };
      }
    };

    const buyChestRound = async (state, round) => {
      const bronze = await buyChestIfNeeded(
        state,
        BRONZE_CHEST_GOODS_ID,
        `第${round}轮购买200金砖青铜宝箱`,
      );
      const platinum = await buyChestIfNeeded(
        state,
        PLATINUM_CHEST_GOODS_ID,
        `第${round}轮购买500金砖铂金宝箱`,
      );
      return {
        purchased: bronze.purchased || platinum.purchased,
        complete:
          (bronze.purchased || bronze.alreadyPurchased) &&
          (platinum.purchased || platinum.alreadyPurchased),
      };
    };

    this.log("账号未达到4000级，执行低等级黑市宝箱购买流程");
    const state = await getState();
    const initialRefresh = state.refresh;
    const currentRound = initialRefresh + 1;
    let roundResult = await buyChestRound(state, currentRound);

    if (!roundResult.complete) {
      throw new Error("当前轮青铜宝箱和铂金宝箱未全部购买成功");
    }

    let refreshed = false;
    if (initialRefresh === 0) {
      try {
        await this.executeGameCommand(
          tokenId,
          "store_refresh",
          { storeId: 1 },
          "免费刷新黑市",
        );
        refreshed = true;
        roundResult = await buyChestRound({ goodsList: {} }, 2);
      } catch (error) {
        throw new Error(`刷新后的黑市流程未完成: ${error.message}`);
      }
    } else {
      this.log(
        `服务器显示今日黑市已刷新${initialRefresh}次，不再重复刷新`,
        "success",
      );
    }

    if (!roundResult.complete) {
      throw new Error("当前轮青铜宝箱和铂金宝箱未全部购买成功");
    }

    return {
      lowLevelFlow: true,
      completed: true,
      firstRoundPurchased: true,
      refreshed,
      refreshCount: refreshed ? initialRefresh + 1 : initialRefresh,
    };
  }

  async purchaseBlackMarketDailyItem(tokenId) {
    this.log("刷新并检查黑市购买日常任务状态...");
    let roleInfoResp;
    try {
      await this.prepareConnection(tokenId);
      roleInfoResp = await this.tokenStore.sendGetRoleInfo(tokenId);
    } catch (error) {
      throw new Error(`无法读取黑市日常任务状态: ${error.message}`);
    }

    const roleData = roleInfoResp?.role;
    if (isBlackMarketDailyTaskCompleted(roleData)) {
      this.log("黑市购买日常任务已经完成（含待领取），无需再次执行", "success");
      return { dailyTaskCompleted: true, skipped: true };
    }

    if (!canUseStorePurchaseList(roleData)) {
      return this.buyLowLevelBlackMarketChests(tokenId);
    }

    const stateResponse = await this.executeGameCommand(
      tokenId,
      "store_goodslist",
      { storeId: 1 },
      "读取黑市实际刷新次数",
    );
    const state = parseBlackMarketState(stateResponse);

    if (state.refresh > 0) {
      this.log(
        `服务器显示今日黑市已刷新${state.refresh}次，视为已执行过清单采购，直接购买青铜宝箱`,
        "warning",
      );
      await this.executeGameCommand(
        tokenId,
        "store_buy",
        { goodsId: BRONZE_CHEST_GOODS_ID },
        "购买200金砖青铜宝箱",
      );
      return {
        dailyTaskCompleted: false,
        purchaseListExecuted: true,
        fallbackPurchased: true,
        refreshCount: state.refresh,
      };
    }

    try {
      await this.executeGameCommand(
        tokenId,
        "store_purchase",
        {},
        "根据清单采购黑市商品",
      );
    } catch (error) {
      this.log(
        `清单采购不可用或执行失败，继续核对黑市日常任务: ${error.message}`,
        "warning",
      );
    }

    this.log("清单采购后重新检查黑市购买日常任务...");
    try {
      roleInfoResp = await this.tokenStore.sendGetRoleInfo(tokenId);
    } catch (error) {
      throw new Error(
        `无法刷新黑市日常任务状态，为避免重复购买已停止兜底: ${error.message}`,
      );
    }
    if (isBlackMarketDailyTaskCompleted(roleInfoResp?.role)) {
      this.log("清单采购已完成黑市购买日常任务", "success");
      return {
        dailyTaskCompleted: true,
        purchaseListExecuted: true,
        fallbackPurchased: false,
        refreshCount: 0,
      };
    }

    this.log(
      "清单采购未买到符合要求的商品，购买1个200金砖青铜宝箱",
      "warning",
    );
    await this.executeGameCommand(
      tokenId,
      "store_buy",
      { goodsId: BRONZE_CHEST_GOODS_ID },
      "购买200金砖青铜宝箱",
    );
    return {
      dailyTaskCompleted: false,
      purchaseListExecuted: true,
      fallbackPurchased: true,
      refreshCount: 0,
    };
  }

  loadSettings(roleId) {
    try {
      const raw = localStorage.getItem(`daily-settings:${roleId}`);
      const defaultSettings = {
        arenaFormation: 1,
        bossFormation: 1,
        bossTimes: 2,
        claimBottle: true,
        payRecruit: true,
        openBox: true,
        arenaEnable: true,
        claimHangUp: true,
        claimEmail: true,
        blackMarketPurchase: true,
        freeGachaEnable: true,
      };
      return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings;
    } catch (error) {
      console.error("Failed to load settings:", error);
      return null;
    }
  }

  async run(tokenId, callbacks = {}, customSettings = null) {
    this.callbacks = callbacks;
    const settings = customSettings || this.loadSettings(tokenId); // 优先使用传入的设置

    // 获取角色信息以确认 roleId 和 任务状态
    this.log("正在获取角色信息...");
    let roleInfoResp;
    try {
      roleInfoResp = await this.tokenStore.sendGetRoleInfo(tokenId);
      this.log("角色信息获取成功", "success");
    } catch (error) {
      this.log(`获取角色信息失败: ${error.message}`, "error");
      throw error;
    }

    const roleData = roleInfoResp?.role;
    if (!roleData) {
      throw new Error("角色数据不存在");
    }

    const dailyPoint = getDailyActivityPoint(roleData);
    this.log(`当前每日活跃: ${dailyPoint}/${DAILY_ACTIVITY_TARGET}`);
    if (isDailyActivityComplete(roleData)) {
      this.log("每日活跃已达到100，跳过该账号的日常任务", "success");
      if (this.callbacks?.onProgress) this.callbacks.onProgress(100);
      return { skipped: true, dailyPoint };
    }

    // 重新加载设置，使用正确的 roleId (虽然通常 tokenId 就是 roleId 或者一一对应，但为了保险)
    // 在这个项目中，tokenId 似乎就是 roleId 或者用于标识
    // DailyTaskStatus.vue 中: const role = getCurrentRole() -> roleId: tokenStore.selectedToken.id
    // 所以 tokenId 就是 key

    this.log("开始执行每日任务补差");

    const completedTasks = roleData.dailyTask?.complete ?? {};
    const isTaskCompleted = (taskId) => Number(completedTasks[taskId]) === -1 ||
      Number(completedTasks[taskId]) >= DAILY_TASK_TARGETS[taskId];
    const statistics = roleData.statistics ?? {};
    const statisticsTime = roleData.statisticsTime ?? {};

    const taskList = [];

    // 1. 基础任务
    if (!isTaskCompleted(2)) {
      taskList.push({
        name: "分享一次游戏",
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "system_mysharecallback",
            { isSkipShareCard: true, type: 2 },
            "分享游戏",
          ),
      });
    }

    if (!isTaskCompleted(3)) {
      taskList.push({
        name: "赠送好友金币",
        execute: () =>
          this.executeGameCommand(tokenId, "friend_batch", {}, "赠送好友金币"),
      });
    }

    if (!isTaskCompleted(4)) {
      taskList.push({
        name: "免费招募",
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "hero_recruit",
            { recruitType: 3, recruitNumber: 1 },
            "免费招募",
          ),
      });

      if (settings.payRecruit) {
        taskList.push({
          name: "付费招募",
          execute: () =>
            this.executeGameCommand(
              tokenId,
              "hero_recruit",
              { recruitType: 1, recruitNumber: 1 },
              "付费招募",
            ),
        });
      }
    }

    if (!isTaskCompleted(6) && isTodayAvailable(statisticsTime["buy:gold"])) {
      for (let i = 0; i < 3; i++) {
        taskList.push({
          name: `免费点金 ${i + 1}/3`,
          execute: () =>
            this.executeGameCommand(
              tokenId,
              "system_buygold",
              { buyNum: 1 },
              `免费点金 ${i + 1}`,
            ),
        });
      }
    }

    if (!isTaskCompleted(5) && settings.claimHangUp) {
      taskList.push({
        name: "领取挂机奖励",
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "system_claimhangupreward",
            {},
            "领取挂机奖励",
          ),
      });
      for (let i = 0; i < 4; i++) {
        taskList.push({
          name: `挂机加钟 ${i + 1}/4`,
          execute: () =>
            this.executeGameCommand(
              tokenId,
              "system_mysharecallback",
              { isSkipShareCard: true, type: 2 },
              `挂机加钟 ${i + 1}`,
            ),
        });
      }
    }

    if (!isTaskCompleted(7) && settings.openBox) {
      taskList.push({
        name: "开箱任务（一批 10 个）",
        execute: () => this.openDailyBoxes(tokenId),
      });
    }

    taskList.push({
      name: "停止盐罐计时",
      execute: () =>
        this.executeGameCommand(
          tokenId,
          "bottlehelper_stop",
          {},
          "停止盐罐计时",
        ),
    });
    taskList.push({
      name: "开始盐罐计时",
      execute: () =>
        this.executeGameCommand(
          tokenId,
          "bottlehelper_start",
          {},
          "开始盐罐计时",
        ),
    });

    if (!isTaskCompleted(14) && settings.claimBottle) {
      taskList.push({
        name: "领取盐罐奖励",
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "bottlehelper_claim",
            {},
            "领取盐罐奖励",
          ),
      });
    }

    // 2. 竞技场
    if (!isTaskCompleted(13) && settings.arenaEnable) {
      taskList.push({
        name: "竞技场战斗",
        execute: async () => {
          this.log("开始竞技场战斗流程");
          const hour = new Date().getHours();
          if (hour < 6) {
            this.log("当前时间未到6点，跳过竞技场战斗", "warning");
            return;
          }
          if (hour > 22) {
            this.log("当前时间已过22点，跳过竞技场战斗", "warning");
            return;
          }

          await this.switchToFormationIfNeeded(
            tokenId,
            settings.arenaFormation,
            "竞技场阵容",
          );
          await this.executeGameCommand(
            tokenId,
            "arena_startarea",
            {},
            "开始竞技场",
          );

          for (let i = 1; i <= 3; i++) {
            this.log(`竞技场战斗 ${i}/3`);
            let targets;
            try {
              targets = await this.executeGameCommand(
                tokenId,
                "arena_getareatarget",
                {},
                `获取竞技场目标${i}`,
              );
            } catch (err) {
              this.log(
                `竞技场战斗${i} - 获取对手失败: ${err.message}`,
                "error",
              );
              break;
            }

            const targetId = pickArenaTargetId(targets);
            if (targetId) {
              await this.executeGameCommand(
                tokenId,
                "fight_startareaarena",
                { targetId },
                `竞技场战斗${i}`,
                10000,
              );
            } else {
              this.log(
                `竞技场战斗${i} - 未找到目标: ${JSON.stringify(targets)}`,
                "warning",
              );
            }
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        },
      });
    }

    // 3. BOSS
    if (settings.bossTimes > 0) {
      const alreadyLegionBoss = statistics["legion:boss"] ?? 0;
      const remainingLegionBoss = getRemainingLegionBossFights(
        settings.bossTimes,
        alreadyLegionBoss,
        !isTodayAvailable(statisticsTime["legion:boss"]),
      );

      if (remainingLegionBoss > 0) {
        taskList.push({
          name: "军团BOSS阵容检查",
          execute: () =>
            this.switchToFormationIfNeeded(
              tokenId,
              settings.bossFormation,
              "BOSS阵容",
            ),
        });
        for (let i = 0; i < remainingLegionBoss; i++) {
          taskList.push({
            name: `军团BOSS ${i + 1}/${remainingLegionBoss}`,
            execute: () =>
              this.executeGameCommand(
                tokenId,
                "fight_startlegionboss",
                {},
                `军团BOSS ${i + 1}`,
                12000,
              ),
          });
        }
      }
    }

    const todayBossId = getTodayBossId();
    taskList.push({
      name: "每日BOSS阵容检查",
      execute: () =>
        this.switchToFormationIfNeeded(
          tokenId,
          settings.bossFormation,
          "BOSS阵容",
        ),
    });
    for (let i = 0; i < 3; i++) {
      taskList.push({
        name: `每日BOSS ${i + 1}/3`,
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "fight_startboss",
            { bossId: todayBossId },
            `每日BOSS ${i + 1}`,
            12000,
          ),
      });
    }

    taskList.push({
      name: "BOSS结束恢复竞技场阵容",
      execute: () =>
        this.switchToFormationIfNeeded(
          tokenId,
          settings.arenaFormation,
          "竞技场阵容",
        ),
    });

    // 4. 固定奖励
    const fixedRewards = [
      { name: "福利签到", cmd: "system_signinreward" },
      { name: "俱乐部", cmd: "legion_signin" },
      { name: "领取每日礼包", cmd: "discount_claimreward" },
      { name: "领取每日免费奖励", cmd: "collection_claimfreereward" },
      { name: "领取免费礼包", cmd: "card_claimreward" },
      {
        name: "领取永久卡礼包",
        cmd: "card_claimreward",
        params: { cardId: 4003 },
      },
    ];

    if (settings.claimEmail) {
      fixedRewards.push({
        name: "领取邮件奖励",
        cmd: "mail_claimallattachment",
      });
    }

    fixedRewards.forEach((reward) => {
      taskList.push({
        name: reward.name,
        execute: () =>
          this.executeGameCommand(
            tokenId,
            reward.cmd,
            reward.params || {},
            reward.name,
          ),
      });
    });

    taskList.push({
      name: "开始领取珍宝阁礼包",
      execute: () =>
        this.executeGameCommand(
          tokenId,
          "collection_goodslist",
          {},
          "开始领取珍宝阁礼包",
        ),
    });
    taskList.push({
      name: "领取珍宝阁免费礼包",
      execute: () =>
        this.executeGameCommand(
          tokenId,
          "collection_claimfreereward",
          {},
          "领取珍宝阁免费礼包",
        ),
    });

    // 扭蛋免费抽取日：每周二/四/六（游戏规则，2026-10-24 用户确认）
    if (
      settings.freeGachaEnable !== false
      && isTodayAvailable(statisticsTime["gacha:free"])
      && isGachaFreeDrawDay()
    ) {
      // 抽完扭蛋才检查累抽奖励（每满 10 抽一档），其他日子不检查
      taskList.push({
        name: "免费扭蛋（含累抽奖励）",
        execute: async () => {
          await this.executeGameCommand(
            tokenId,
            "gacha_drawreward",
            { num: 1, isGroup: false },
            "免费扭蛋",
          );
          await this.claimGachaStageRewards(tokenId);
        },
      });
    }

    // 5. 免费活动
    if (isTodayAvailable(statistics["artifact:normal:lottery:time"])) {
      for (let i = 0; i < 3; i++) {
        taskList.push({
          name: `免费钓鱼 ${i + 1}/3`,
          execute: () =>
            this.executeGameCommand(
              tokenId,
              "artifact_lottery",
              { lotteryNumber: 1, newFree: true, type: 1 },
              `免费钓鱼 ${i + 1}`,
            ),
        });
      }
    }

    const kingdoms = ["魏国", "蜀国", "吴国", "群雄"];
    for (let gid = 1; gid <= 4; gid++) {
      if (isTodayAvailable(statisticsTime[`genie:daily:free:${gid}`])) {
        taskList.push({
          name: `${kingdoms[gid - 1]}灯神免费扫荡`,
          execute: () =>
            this.executeGameCommand(
              tokenId,
              "genie_sweep",
              { genieId: gid },
              `${kingdoms[gid - 1]}灯神免费扫荡`,
            ),
        });
      }
    }

    for (let i = 0; i < 3; i++) {
      taskList.push({
        name: `领取免费扫荡卷 ${i + 1}/3`,
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "genie_buysweep",
            {},
            `领取免费扫荡卷 ${i + 1}`,
          ),
      });
    }

    // 6. 黑市
    if (!isTaskCompleted(12) && settings.blackMarketPurchase) {
      taskList.push({
        name: "黑市购买1次物品",
        execute: () => this.purchaseBlackMarketDailyItem(tokenId),
      });
    }

    // 咸王梦境
    const mengyandayOfWeek = new Date().getDay();
    if (
      (mengyandayOfWeek === 0) |
      (mengyandayOfWeek === 1) |
      (mengyandayOfWeek === 3) |
      (mengyandayOfWeek === 4)
    ) {
      const mjbattleTeam = { 0: 107 };
      taskList.push({
        name: "咸王梦境",
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "dungeon_selecthero",
            { battleTeam: mjbattleTeam },
            "咸王梦境",
          ),
      });
    }

    // 深海灯神
    if (
      mengyandayOfWeek === 1 &&
      isTodayAvailable(statisticsTime[`genie:daily:free:5`])
    ) {
      taskList.push({
        name: "深海灯神",
        execute: () =>
          this.executeGameCommand(
            tokenId,
            "genie_sweep",
            { genieId: 5, sweepCnt: 1 },
            "深海灯神",
          ),
      });
    }

    // 所有日常动作完成后，再按服务器实际进度领取积分。
    taskList.push({ name: "领取已完成的每日任务积分", execute: () => this.claimDailyPoints(tokenId) });

    // 巅峰任务奖励（本局活跃度 50/100 等）：能领多少领多少，不阻塞后续步骤。
    taskList.push({
      name: "领取巅峰任务奖励（活跃度）",
      execute: () => this.claimApexTaskRewards(tokenId),
    });

    // 每日活跃奖励必须是整个流程的最后一步，确保中断重跑时仍能通过
    // dailyPoint 判断出哪些账号尚未完成。
    taskList.push(
      ...FINAL_REWARD_TASKS.map((task) => ({
        name: task.name,
        execute: () =>
          this.executeGameCommand(
            tokenId,
            task.command,
            task.params,
            task.name,
          ),
      })),
    );

    // 执行
    const totalTasks = taskList.length;
    const failures = [];
    this.log(`共有 ${totalTasks} 个任务待执行`);

    for (let i = 0; i < taskList.length; i++) {
      const task = taskList[i];
      try {
        await task.execute();
        const progress = Math.min(99, Math.floor(((i + 1) / totalTasks) * 100));
        if (this.callbacks?.onProgress) this.callbacks.onProgress(progress);
        await new Promise((resolve) => setTimeout(resolve, this.delaySettings.taskDelay));
      } catch (error) {
        if (this.callbacks?.shouldStop?.()) throw error;
        if (this.tokenStore.getWebSocketStatus &&
            this.tokenStore.getWebSocketStatus(tokenId) !== "connected") throw error;
        failures.push(task.name);
        this.log(`任务执行失败: ${task.name} - ${error.message}`, "error");
      }
    }

    const finalRole = await this.readDailyRole(tokenId);
    const finalPoint = getDailyActivityPoint(finalRole);
    const pending = getClaimableDailyTaskIds(finalRole);
    this.log(`最终核验每日活跃: ${finalPoint}/${DAILY_ACTIVITY_TARGET}，待领取任务: ${pending.join("、") || "无"}`);
    if (finalPoint < DAILY_ACTIVITY_TARGET || pending.length || failures.length) {
      const error = new Error(`日常未全部完成：活跃${finalPoint}/100` +
        (pending.length ? `，待领取任务${pending.join("、")}` : "") +
        (failures.length ? `，失败步骤：${failures.join("、")}` : ""));
      error.retryable = false;
      throw error;
    }
    if (this.callbacks?.onProgress) this.callbacks.onProgress(100);
    this.log("所有任务执行完成，每日活跃领取已核验", "success");
    return { skipped: false, dailyPoint: finalPoint };
  }
}
