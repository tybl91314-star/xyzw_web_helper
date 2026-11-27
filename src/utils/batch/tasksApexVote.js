import { runApexVote } from "./apexVote.js";

/**
 * 批量：逐鹿盐山任务领取 + 自动助威。
 * 每个账号依次执行「领取任务奖励 → 读取助威道具 → 助威票数最多的队伍 → 道具全部用完」。
 */
export function createTasksApexVote(deps) {
  const {
    selectedTokens,
    tokens,
    tokenStatus,
    isRunning,
    shouldStop,
    ensureConnection,
    releaseConnectionSlot,
    tokenStore,
    addLog,
    message,
    currentRunningTokenId,
    batchSettings,
  } = deps;

  const delay = () =>
    new Promise((resolve) => setTimeout(resolve, Math.max(0, batchSettings.commandDelay ?? 400)));

  const batchApexVoteTasks = async () => {
    if (!selectedTokens.value.length) return;
    isRunning.value = true;
    shouldStop.value = false;
    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    try {
      await Promise.all(
        selectedTokens.value.map(async (tokenId) => {
          if (shouldStop.value) return;
          const name = tokens.value.find((token) => token.id === tokenId)?.name || tokenId;
          const log = (text, type = "info") =>
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${name} ${text}`,
              type,
            });
          tokenStatus.value[tokenId] = "running";
          try {
            await ensureConnection(tokenId);
            const send = async (command, params, timeout = 10000) => {
              if (shouldStop.value) throw new Error("任务已停止");
              return tokenStore.sendMessageWithPromise(tokenId, command, params, timeout);
            };
            log("=== 开始逐鹿盐山任务领取 + 助威 ===");

            // 任务档位不再用活跃度预判（逐鹿盐山门槛是「周活跃度」，与每日活跃度不是一回事），
            // 统一由 claimApexTaskRewards 全量尝试、服务器判定可领性。
            const result = await runApexVote({
              send,
              log,
              shouldStop: () => shouldStop.value,
              delay,
            });

            tokenStatus.value[tokenId] = "completed";
            log(
              `完成：领取任务 ${result.claimed} 项，助威 ${result.voted} 个道具${
                result.skipped ? "（无可助威赛段）" : ""
              }`,
              "success",
            );
          } catch (error) {
            tokenStatus.value[tokenId] = "failed";
            log(
              `逐鹿盐山任务助威未完成：${error.message}`,
              shouldStop.value ? "warning" : "error",
            );
          } finally {
            tokenStore.closeWebSocketConnection(tokenId);
            releaseConnectionSlot();
          }
        }),
      );
    } finally {
      isRunning.value = false;
      currentRunningTokenId.value = null;
    }
    message.success("批量逐鹿盐山任务助威结束");
  };

  return { batchApexVoteTasks };
}
