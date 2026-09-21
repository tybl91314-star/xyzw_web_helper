import { runSummerAllStarVote } from "./summerAllStarVote.js";

export function createTasksSummerAllStarVote(deps) {
  const {
    selectedTokens, tokens, tokenStatus, isRunning, shouldStop,
    ensureConnection, releaseConnectionSlot, tokenStore, addLog,
    message, currentRunningTokenId, batchSettings,
  } = deps;

  const batchSummerAllStarVote = async () => {
    if (!selectedTokens.value.length) return;
    isRunning.value = true;
    shouldStop.value = false;
    selectedTokens.value.forEach((id) => { tokenStatus.value[id] = "waiting"; });

    try {
      await Promise.all(selectedTokens.value.map(async (tokenId) => {
        if (shouldStop.value) return;
        const name = tokens.value.find((token) => token.id === tokenId)?.name || tokenId;
        const log = (text, type = "info") => addLog({
          time: new Date().toLocaleTimeString(), message: `${name} ${text}`, type,
        });
        tokenStatus.value[tokenId] = "running";
        try {
          await ensureConnection(tokenId);
          const send = async (command, params, timeout = 10000) => {
            if (shouldStop.value) throw new Error("任务已停止");
            return tokenStore.sendMessageWithPromise(tokenId, command, params, timeout);
          };
          log("开始咸鱼神杯全明星投票");
          const result = await runSummerAllStarVote({
            send,
            shouldStop: () => shouldStop.value,
            delay: () => new Promise((resolve) => setTimeout(
              resolve,
              Math.max(0, batchSettings.commandDelay ?? 500),
            )),
            onProgress: ({ count, total }) => log(`本次投出 ${count} 票，累计 ${total} 票`, "success"),
          });
          tokenStatus.value[tokenId] = "completed";
          if (result.total === 0) log("当前没有剩余投票券，无需投票", "success");
          else log(`已向 ${result.targetName} 投完全部 ${result.total} 票`, "success");
        } catch (error) {
          tokenStatus.value[tokenId] = "failed";
          log(`咸鱼神杯全明星投票未完成：${error.message}`, shouldStop.value ? "warning" : "error");
        } finally {
          tokenStore.closeWebSocketConnection(tokenId);
          releaseConnectionSlot();
        }
      }));
    } finally {
      isRunning.value = false;
      currentRunningTokenId.value = null;
    }
    message.success("批量咸鱼神杯全明星投票结束");
  };

  return { batchSummerAllStarVote };
}
