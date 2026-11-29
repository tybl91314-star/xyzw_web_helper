/**
 * WebSocket连接管理器
 */

import {
  isArenaActivityOpenAt,
  isCarActivityOpenAt,
  isDreamActivityOpenAt,
  isVaultActivityOpenAt,
  getActivityWeekAt,
  isWeirdTowerActivityOpenAt,
  isWeirdTowerMergeAvailableAt,
} from "./activityAvailability.js";

// 全局连接队列控制 - 限制并发连接数
export const connectionQueue = { active: 0 };

/**
 * 创建连接管理器
 * @param {object} options - 配置选项
 * @param {object} options.tokenStore - Token存储
 * @param {object} options.batchSettings - 批量设置
 * @param {function} options.addLog - 日志添加函数
 * @returns {object} - 连接管理器对象
 */
export function createConnectionManager({ tokenStore, batchSettings, addLog, shouldStop = () => false }) {
  // 每个账号任务使用独立管理器，避免重复释放别的任务的槽位。
  let ownsSlot = false;
  /**
   * 等待连接槽位
   */
  const waitForConnectionSlot = async () => {
    if (ownsSlot) return;
    while (connectionQueue.active >= batchSettings.maxActive) {
      if (shouldStop()) throw new Error("任务已停止");
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (shouldStop()) throw new Error("任务已停止");
    connectionQueue.active++;
    ownsSlot = true;
  };

  /**
   * 释放连接槽位
   */
  const releaseConnectionSlot = () => {
    if (ownsSlot) {
      ownsSlot = false;
      connectionQueue.active--;
    }
  };

  /**
   * 等待连接建立
   * @param {string} tokenId - Token ID
   * @param {number} timeout - 超时时间
   */
  const waitForConnection = async (tokenId, timeout = batchSettings.connectionTimeout) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (shouldStop()) throw new Error("任务已停止");
      const status = tokenStore.getWebSocketStatus(tokenId);
      if (status === "connected") return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  };

  /**
   * 确保连接建立
   * @param {string} tokenId - Token ID
   * @param {object} tokens - Tokens列表
   * @param {number} maxRetries - 最大重试次数
   */
  const ensureConnection = async (tokenId, tokens, maxRetries = 2) => {
    const latestToken = tokens.find((t) => t.id === tokenId);
    if (!latestToken) {
      throw new Error(`Token not found: ${tokenId}`);
    }

    await waitForConnectionSlot();
    let status = tokenStore.getWebSocketStatus(tokenId);
    let connected = status === "connected";

    if (!connected) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `正在连接... (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
        type: "info",
      });

      tokenStore.createWebSocketConnection(
        tokenId,
        latestToken.token,
        latestToken.wsUrl
      );
      connected = await waitForConnection(tokenId);

      if (!connected && maxRetries > 0) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `连接超时，尝试重连...`,
          type: "warning",
        });

        tokenStore.closeWebSocketConnection(tokenId);
        await new Promise((r) => setTimeout(r, batchSettings.reconnectDelay));
        if (shouldStop()) throw new Error("任务已停止");

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `正在重连...`,
          type: "info",
        });

        const refreshedToken = tokens.find((t) => t.id === tokenId);
        tokenStore.createWebSocketConnection(
          tokenId,
          refreshedToken.token,
          refreshedToken.wsUrl
        );

        connected = await waitForConnection(tokenId);
      }

      if (!connected) {
        // 连接失败，释放槽位
        releaseConnectionSlot();
        throw new Error("连接失败 (重试后仍超时)");
      }
    }

    // 连接成功，槽位保持占用，直到任务完成后手动释放

    // Initialize Game Data (Critical for Battle Version and Session)
    try {
      if (shouldStop()) throw new Error("任务已停止");
      // Fetch Role Info first (Standard flow)
      await tokenStore.sendMessageWithPromise(
        tokenId,
        "role_getroleinfo",
        {},
        5000
      );

      // Fetch Battle Version
      if (shouldStop()) throw new Error("任务已停止");
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "fight_startlevel",
        {},
        5000
      );
      if (res?.battleData?.version) {
        tokenStore.setBattleVersion(res.battleData.version);
      }
    } catch (e) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `初始化数据失败: ${e.message}`,
        type: "warning",
      });
      if (shouldStop() || tokenStore.getWebSocketStatus(tokenId) !== "connected") throw e;
    }

    return true;
  };

  /**
   * 关闭连接并释放槽位
   * @param {string} tokenId - Token ID
   * @param {string} tokenName - Token名称
   */
  const closeConnection = (tokenId, tokenName) => {
    tokenStore.closeWebSocketConnection(tokenId);
    releaseConnectionSlot();
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${tokenName} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
      type: "info",
    });
  };

  return {
    connectionQueue,
    waitForConnectionSlot,
    releaseConnectionSlot,
    waitForConnection,
    ensureConnection,
    closeConnection,
  };
}

/**
 * 活动状态辅助函数
 * @returns {object} - 活动状态
 */
export const getActivityStatus = () => {
  const now = new Date();

  const currentActivityWeek = getActivityWeekAt(now);

  return {
    // 车活动开放 (周一到周三 06:00-20:00)
    isCarActivityOpen: isCarActivityOpenAt(now),
    // 梦境活动开放 (周日、周一、周三、周四)
    ismengjingActivityOpen: isDreamActivityOpenAt(now),
    // 宝库活动开放 (非周一、周二)
    isbaokuActivityOpen: isVaultActivityOpenAt(now),
    // 竞技场活动开放 (6点到22点)
    isarenaActivityOpen: isArenaActivityOpenAt(now),
    // 当前活动周
    currentActivityWeek,
    // 怪异塔活动开放 (黑市周)
    isWeirdTowerActivityOpen: isWeirdTowerActivityOpenAt(now),
    isWeirdTowerMergeAvailable: isWeirdTowerMergeAvailableAt(now),
  };
};

/**
 * 日期辅助函数
 * @returns {number} - 今日开始时间戳（秒）
 */
export const getTodayStartSec = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
};

/**
 * 检查今日是否可用
 * @param {number} lastTimeSec - 上次使用时间戳（秒）
 * @returns {boolean} - 今日是否可用
 */
export const isTodayAvailable = (lastTimeSec) => {
  if (!lastTimeSec || typeof lastTimeSec !== "number") return true;
  return lastTimeSec < getTodayStartSec();
};

/**
 * 月度补齐的「应达到」进度（2026-11-29 用户指定算法）：
 * 预留次数 = 本月剩余天数（今天不算）× 每日配额 3，
 * 应达到 = 目标 - 预留次数，最后一天直接等于目标。
 * @param {number} target - 月度目标总次数（FISH_TARGET / ARENA_TARGET）
 * @param {number} [dailyQuota] - 每天预留的次数（默认 3）
 * @returns {number}
 */
export const calculateMonthlyShouldBe = (target, dailyQuota = 3) => {
  const now = new Date();
  const daysInMonth = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    0
  ).getDate();
  // 剩余天数不含今天：最后一天为 0 → 应达到 = 目标
  const remainingDays = Math.max(0, daysInMonth - now.getDate());
  return Math.min(target, Math.max(0, target - remainingDays * dailyQuota));
};

/**
 * 竞技场目标ID选择
 * @param {object} targets - 目标列表
 * @returns {number|null} - 目标ID
 */
export const pickArenaTargetId = (targets) => {
  const candidate =
    targets?.rankList?.[0] ||
    targets?.roleList?.[0] ||
    targets?.targets?.[0] ||
    targets?.targetList?.[0] ||
    targets?.list?.[0];

  if (candidate?.roleId) return candidate.roleId;
  if (candidate?.id) return candidate.id;
  return targets?.roleId || targets?.id;
};
