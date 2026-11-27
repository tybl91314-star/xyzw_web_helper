import { createConnectionManager } from "./connectionManager.js";

/**
 * 怪异塔助力（伙伴同行）—— 2026-11-19 抓包。
 *
 * 协议：
 *   evotower_getinfo {}                       → evotowerinfo {evoTower{...}}
 *   evotower_getshareinfo {}                  → {shareTask{helpRoleIdMap, inviteRoleIdMap, shareTaskMap}}
 *   evotower_getsharecode {}                  → {shareCode}
 *   evotower_acceptsharebycode {shareCode}    → {}                     助威（助力方）
 *   evotower_claimsharetaskreward {taskId}    → {reward, shareTask}    被助力方领奖
 *
 * shareTask 语义（抓包实测）：
 * - inviteRoleIdMap：谁助力了我（key=roleId，value=时间戳），**最多 3 条**
 * - helpRoleIdMap：我助力了谁，**最多 1 条**（界面文案「每次活动仅能助力一名好友」）
 * - shareTaskMap：{"1":{typ,progress,claimedProgress},"2":...,"3":...}
 *   typ 1/2/3 对应界面三条「累计邀请…」任务；
 *   progress = 已达成档位数（= 符合条件的助力人数，0~3）；
 *   claimedProgress = 已领到第几档（0 = 没领）。
 *   taskId 编码 = (typ-1)*3 + 档位序号，即 1~3 属 typ1、4~6 属 typ2、7~9 属 typ3。
 *   实测：typ1 progress 3 → 依次领 1/2/3，claimedProgress 0→1→2→3；
 *        typ3 progress 3 → 依次领 7/8/9，奖励 37001×1/×2/×3 并累加 lotteryLeftCnt。
 *
 * 所以「可领取」= claimedProgress < progress，逐档补领到两者相等。
 */

/** 一个号最多被 3 个号助力 */
export const EVO_MAX_INVITES = 3;
/** 一次最多填 3 个助力号 */
export const EVO_MAX_HELPERS = 3;
/** 分享码格式：32 位十六进制 */
const SHARE_CODE_PATTERN = /^[0-9a-f]{32}$/i;

export const isValidEvoShareCode = (code) =>
  SHARE_CODE_PATTERN.test(String(code || "").trim());

const unwrap = (response) => response?.body ?? response;

const pickShareTask = (response) => unwrap(response)?.shareTask ?? null;

const pickShareCode = (response) => {
  const data = unwrap(response);
  return typeof data?.shareCode === "string" ? data.shareCode.trim().toLowerCase() : "";
};

const countKeys = (map) => Object.keys(map || {}).length;

/** 已助力我的好友数量 */
export const getEvoInviteCount = (shareTask) => countKeys(shareTask?.inviteRoleIdMap);
/** 我已助力过的好友数量（>0 表示本期已用完助力机会） */
export const getEvoHelpedCount = (shareTask) => countKeys(shareTask?.helpRoleIdMap);

/**
 * 根据 shareTaskMap 算出需要领取的 taskId 序列（已领完返回空数组）。
 * @returns {Array<{taskId:number, typ:number, step:number}>}
 */
export function planEvoShareClaims(shareTaskMap) {
  const plan = [];
  if (!shareTaskMap || typeof shareTaskMap !== "object") return plan;
  for (let typ = 1; typ <= 3; typ += 1) {
    const node = shareTaskMap[typ] ?? shareTaskMap[String(typ)];
    if (!node) continue;
    const progress = Math.max(0, Math.floor(Number(node.progress) || 0));
    const claimed = Math.max(0, Math.floor(Number(node.claimedProgress) || 0));
    for (let step = claimed + 1; step <= progress; step += 1) {
      plan.push({ taskId: (typ - 1) * 3 + step, typ, step });
    }
  }
  return plan;
}

/** 奖励数组格式化：[{type,itemId,value}] → 「物品1001×1，物品37001×2」 */
export const formatEvoReward = (rewards) => {
  const list = (Array.isArray(rewards) ? rewards : [])
    .map((item) => `物品${item?.itemId}×${Number(item?.value) || 0}`)
    .filter(Boolean);
  return list.length ? `：${list.join("，")}` : "";
};

/**
 * 创建怪异塔助力执行器。
 *
 * 串行执行：每次只对一个账号建立连接，用完立即断开并释放并发槽，
 * 避免一次占满 batchSettings.maxActive（默认 2）造成互相等待。
 *
 * @param {Object} options
 * @param {Object} options.tokenStore
 * @param {import('vue').Ref<Array>} options.tokens 全部账号 [{id,name}]
 * @param {(entry:Object)=>void} options.addLog
 * @param {Object} options.batchSettings
 * @param {() => boolean} [options.shouldStop]
 * @returns {{run: (groups:Array)=>Promise<{success:number, failed:number, claimed:number}>}}
 */
export function createEvoTowerHelpRunner({
  tokenStore,
  tokens,
  addLog,
  batchSettings,
  shouldStop = () => false,
}) {
  const nameOf = (tokenId) => tokens.value.find((token) => token.id === tokenId)?.name || tokenId;

  const log = (text, type = "info") =>
    addLog({ time: new Date().toLocaleTimeString(), message: text, type });

  const logOf = (tokenId, text, type = "info") => log(`${nameOf(tokenId)} ${text}`, type);

  const delay = () =>
    new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, Number(batchSettings?.commandDelay) || 400)),
    );

  const assertRunning = () => {
    if (shouldStop()) throw new Error("任务已停止");
  };

  /** 建立连接 → 执行 → 关闭连接并释放槽位（串行复用，绝不并发占槽） */
  const runWithAccount = async (tokenId, callback) => {
    assertRunning();
    const manager = createConnectionManager({
      tokenStore,
      batchSettings,
      addLog,
      shouldStop,
    });
    try {
      await manager.ensureConnection(tokenId, tokens.value);
      assertRunning();
      const send = (cmd, params = {}, timeout = 15000) => {
        assertRunning();
        return tokenStore.sendMessageWithPromise(tokenId, cmd, params, timeout);
      };
      return await callback(send);
    } finally {
      tokenStore.closeWebSocketConnection(tokenId);
      manager.releaseConnectionSlot();
    }
  };

  /** 读取分享信息（拿不到抛错） */
  const readShareTask = async (send) => {
    const resp = await send("evotower_getshareinfo", {}, 15000);
    return pickShareTask(resp);
  };

  /**
   * 处理一组：拿分享码 → 逐个助力 → 被助力号领奖
   * @returns {Promise<{helped:number, failed:number, claimed:number}>}
   */
  const runGroup = async (group, index, total, usedHelpers) => {
    const tag = `[第 ${index + 1}/${total} 组]`;
    const helperIds = (group.helperTokenIds || []).filter(Boolean);
    const targetTokenId = group.mode === "account" ? group.targetTokenId || null : null;
    const targetLabel = targetTokenId
      ? nameOf(targetTokenId)
      : `分享码 ${String(group.shareCode || "").slice(0, 8)}…`;

    log(`${tag} 被助力方：${targetLabel}，助力号 ${helperIds.length} 个`);

    // 1) 拿分享码
    let shareCode = String(group.shareCode || "").trim().toLowerCase();
    let targetShareTask = null;
    if (targetTokenId) {
      const info = await runWithAccount(targetTokenId, async (send) => {
        const task = await readShareTask(send);
        const codeResp = await send("evotower_getsharecode", {}, 15000);
        return { task, code: pickShareCode(codeResp) };
      });
      targetShareTask = info.task;
      if (info.code) shareCode = info.code;
      if (!shareCode) throw new Error("被助力账号没有拿到分享码");
      logOf(targetTokenId, `分享码 ${shareCode}`);
      const invited = getEvoInviteCount(targetShareTask);
      logOf(
        targetTokenId,
        `本期已被 ${invited}/${EVO_MAX_INVITES} 个好友助力`,
        invited >= EVO_MAX_INVITES ? "warning" : "info",
      );
      if (invited >= EVO_MAX_INVITES) {
        log(`${tag} 被助力号助力名额已满，跳过助力，只领取剩余奖励`, "warning");
      }
    } else if (!isValidEvoShareCode(shareCode)) {
      throw new Error("分享码格式不对（应为 32 位字符）");
    }

    // 2) 逐个助力
    let helped = 0;
    let failed = 0;
    const targetFull = targetTokenId && getEvoInviteCount(targetShareTask) >= EVO_MAX_INVITES;
    for (const helperId of helperIds) {
      assertRunning();
      if (!targetFull) {
        if (helperId === targetTokenId) {
          logOf(helperId, "与被助力号是同一账号，跳过", "warning");
          continue;
        }
        if (usedHelpers.has(helperId)) {
          logOf(helperId, `已在本轮帮 ${nameOf(usedHelpers.get(helperId))} 助力过，跳过（每个号只能助力一次）`, "warning");
          continue;
        }
        try {
          await runWithAccount(helperId, async (send) => {
            // 预检：本期已助力过别人就不再发请求（服务器会拒绝）
            let already = false;
            try {
              const task = await readShareTask(send);
              already = getEvoHelpedCount(task) > 0;
            } catch (error) {
              // 读不到状态就照常尝试，交给服务器判定
            }
            if (already) throw new Error("本期已助力过其他好友");
            await send("evotower_acceptsharebycode", { shareCode }, 15000);
          });
          helped += 1;
          usedHelpers.set(helperId, targetTokenId || shareCode);
          logOf(helperId, `助力 ${targetLabel} 成功`, "success");
        } catch (error) {
          if (shouldStop()) throw error;
          failed += 1;
          logOf(helperId, `助力 ${targetLabel} 失败：${error.message}`, "warning");
        }
        await delay();
      }
    }

    // 3) 被助力号（选中账号时）领取奖励
    let claimed = 0;
    if (targetTokenId) {
      const result = await runWithAccount(targetTokenId, async (send) => {
        let shareTask = await readShareTask(send);
        const plan = planEvoShareClaims(shareTask?.shareTaskMap);
        if (!plan.length) {
          return { count: 0, hint: "没有可领取的助力奖励" };
        }
        logOf(
          targetTokenId,
          `可领取 ${plan.length} 档奖励：${plan.map((item) => `任务${item.taskId}`).join("、")}`,
        );
        let count = 0;
        for (const item of plan) {
          assertRunning();
          try {
            const resp = await send("evotower_claimsharetaskreward", { taskId: item.taskId }, 15000);
            const data = unwrap(resp);
            count += 1;
            logOf(
              targetTokenId,
              `领取任务 ${item.taskId} 成功${formatEvoReward(data?.reward)}`,
              "success",
            );
            if (data?.shareTask) shareTask = data.shareTask;
          } catch (error) {
            if (shouldStop()) throw error;
            logOf(targetTokenId, `领取任务 ${item.taskId} 失败：${error.message}`, "warning");
          }
          await delay();
        }
        return { count, hint: "" };
      });
      claimed = result.count;
      if (result.hint) logOf(targetTokenId, result.hint, "info");
    }

    return { helped, failed, claimed };
  };

  /**
   * @param {Array<{mode:'account'|'code', targetTokenId:string|null, shareCode:string, helperTokenIds:string[]}>} groups
   */
  const run = async (groups) => {
    const list = (Array.isArray(groups) ? groups : []).filter(
      (group) =>
        (group?.mode === "account" ? Boolean(group.targetTokenId) : isValidEvoShareCode(group?.shareCode)) &&
        (group?.helperTokenIds || []).some(Boolean),
    );
    if (!list.length) {
      log("没有可执行的助力分组（每组需要被助力方 + 至少 1 个助力号）", "warning");
      return { success: 0, failed: 0, claimed: 0 };
    }

    let success = 0;
    let failed = 0;
    let claimed = 0;
    const usedHelpers = new Map(); // helperId → 已经帮过谁（同一轮内不允许重复助力）

    for (let index = 0; index < list.length; index += 1) {
      assertRunning();
      try {
        const result = await runGroup(list[index], index, list.length, usedHelpers);
        success += result.helped;
        failed += result.failed;
        claimed += result.claimed;
      } catch (error) {
        if (shouldStop()) throw error;
        failed += 1;
        log(`[第 ${index + 1}/${list.length} 组] 执行失败：${error.message}`, "error");
      }
    }

    log(
      `怪异塔助力结束：成功助力 ${success} 次${failed ? `，失败 ${failed} 次` : ""}${
        claimed ? `，领取奖励 ${claimed} 档` : ""
      }`,
      failed ? "warning" : "success",
    );
    return { success, failed, claimed };
  };

  return { run };
}
