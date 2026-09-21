import { runNightmareCompass } from "../nightmareCompass.js";

export function createTasksNightmare(deps) {
  const {
    selectedTokens, tokens, tokenStatus, isRunning, shouldStop,
    ensureConnection, releaseConnectionSlot, tokenStore, addLog,
    message, currentRunningTokenId, batchSettings,
  } = deps;

  const batchClaimNightmareCompass = async () => {
    if (!selectedTokens.value.length) return;
    isRunning.value = true;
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
          const send = async (command, params) => {
            if (shouldStop.value) throw new Error("任务已停止");
            await new Promise((resolve) => setTimeout(resolve, Math.max(0, batchSettings.commandDelay ?? 500)));
            if (shouldStop.value) throw new Error("任务已停止");
            return tokenStore.sendMessageWithPromise(tokenId, command, params, 10000);
          };
          const roleResponse = await send("role_getroleinfo", {});
          const roleId = roleResponse?.role?.roleId || roleResponse?.body?.role?.roleId;
          await runNightmareCompass({ send, roleId, shouldStop: () => shouldStop.value, log });
          tokenStatus.value[tokenId] = "completed";
        } catch (error) {
          tokenStatus.value[tokenId] = "failed";
          log(`十殿罗盘奖励领取未完成：${error.message}`, shouldStop.value ? "warning" : "error");
        } finally {
          tokenStore.closeWebSocketConnection(tokenId);
          releaseConnectionSlot();
        }
      }));
    } finally {
      isRunning.value = false;
      currentRunningTokenId.value = null;
    }
    message.success("批量十殿罗盘奖励领取结束");
  };
  return { batchClaimNightmareCompass };
}
