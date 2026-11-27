import { isRateLimitError } from "@/utils/serverError";

/**
 * 巅峰任务奖励领取（2026-10-24 抓包，2026-11-17 修正）。
 * 协议：
 *   apex_getroleinfo {} → apexRoleInfo {taskClaimedMap, taskProgress, ...}
 *   apex_taskclaim {confId} → apex_taskclaimresp {reward:[{type,itemId,value}], apexRoleInfo{taskClaimedMap}}
 *
 * 服务器不提供「任务配置表」查询（客户端是本地配置），可领性只能由服务器判定，
 * 所以策略是：用 taskClaimedMap 跳过已领的档位，其余 1~maxConfId **全量尝试**，
 * 200020/700010/700020 一律按业务跳过。
 *
 * 2026-11-17 踩过的两个坑（务必别再改回去）：
 * 1. **不能用每日活跃度预判档位**：逐鹿盐山任务的门槛是「周活跃度」
 *    （界面 100/100 已达成），而 role.dailyTask.dailyPoint 是每日活跃度，
 *    曾导致 confId 5（周活跃度100）被误判「活跃度不足」而完全不发请求 → 奖励漏领。
 * 2. **不能缓存「有效档位」**：服务器对「未达成」有时也返回 200020，
 *    与「无该档位」无法区分。第一次扫描时 confId 7（本周助威1次）未达成被当成
 *    无效档位，助威完成后复查仍只试缓存档位 → 候选 0 项，助威奖励永远领不到。
 */
export const APEX_MAX_CONF_ID = 15;
export const APEX_CLAIM_DELAY = 500;

/** 档位存在的业务响应：未达成(700010)、已领取(700020) 都证明该 confId 有效 */
const isTierExistsError = (message) => /700010|700020/.test(message) || /未达成|已经领取/.test(message);

/** 无该档位（200020/20002）等正常业务拒绝，静默跳过 */
const isApexSkipError = (message) =>
  message.includes("200020") || message.includes("20002") || isTierExistsError(message);

/** 把 reward 数组格式化成「金砖×N，物品ID×N」 */
export const formatApexReward = (rewards) => {
  const list = (Array.isArray(rewards) ? rewards : []).map((item) => {
    const value = Number(item?.value || 0);
    if (Number(item?.type) === 2) {
      return `${Number(item?.itemId) === 0 ? "钻石" : "金砖"}×${value}`;
    }
    return `物品${item?.itemId}×${value}`;
  });
  return list.length ? `：${list.join("，")}` : "";
};

/**
 * @param {Object} options
 * @param {(cmd: string, params: Object, timeout?: number) => Promise<any>} options.send 发送协议
 * @param {(text: string, type?: string) => void} [options.log] 日志回调
 * @param {number} [options.maxConfId=15] 扫描的最大 confId
 * @param {number} [options.claimDelay=500] 每次领取间隔
 * @param {number} [options.maxConsecutiveFail=3] 连续异常阈值
 * @returns {Promise<{claimed:number, skipped:boolean}>}
 */
export async function claimApexTaskRewards({
  send,
  log = () => {},
  maxConfId = APEX_MAX_CONF_ID,
  claimDelay = APEX_CLAIM_DELAY,
  maxConsecutiveFail = 3,
}) {
  let apexInfo = null;
  try {
    // 响应体积很大（guessMap 上千条），超时给足
    const res = await send("apex_getroleinfo", {}, 20000);
    apexInfo = res?.apexRoleInfo || res?.body?.apexRoleInfo || null;
  } catch (error) {
    log(`读取巅峰任务状态失败，跳过任务领取: ${error.message}`, "warning");
    return { claimed: 0, skipped: true };
  }
  if (!apexInfo) {
    log("巅峰任务状态为空（活动可能未开启），跳过任务领取", "warning");
    return { claimed: 0, skipped: true };
  }

  const claimedMap = apexInfo.taskClaimedMap || {};

  // 已是「已领取」的档位直接跳过；其余全量尝试（服务器对未达成也只回通用拒绝，无法预筛）
  const toClaim = [];
  for (let confId = 1; confId <= maxConfId; confId += 1) {
    if (claimedMap[confId] || claimedMap[String(confId)]) continue;
    toClaim.push(confId);
  }

  const claimedCount = Object.keys(claimedMap).filter((key) => claimedMap[key]).length;
  log(
    `巅峰任务已领取 ${claimedCount} 项，本轮尝试 ${toClaim.length} 项（档位 1~${maxConfId}）`,
  );

  let claimed = 0;
  let consecutiveFail = 0;
  for (const confId of toClaim) {
    try {
      const res = await send("apex_taskclaim", { confId }, 10000);
      claimed++;
      consecutiveFail = 0;
      log(
        `巅峰任务 ${confId} 领取成功${formatApexReward(res?.reward ?? res?.body?.reward)}`,
        "success",
      );
    } catch (error) {
      const message = String(error?.message || "");
      if (isApexSkipError(message)) {
        // 未达成 / 无该档位 / 已领取：都不算异常，继续试下一个档位
        consecutiveFail = 0;
      } else if (isRateLimitError(error)) {
        log("领取巅峰任务触发限流，停止本次领取", "warning");
        break;
      } else {
        consecutiveFail++;
        log(`巅峰任务 ${confId} 领取失败: ${message}`, "warning");
        if (consecutiveFail >= maxConsecutiveFail) {
          log("巅峰任务连续领取异常，停止本次领取", "warning");
          break;
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, claimDelay));
  }

  return { claimed, skipped: false };
}
