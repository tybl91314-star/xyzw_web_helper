import { runPetAtlas, runPetFirstRed, runPetMerge } from "./pet.js";

export function createTasksPet(deps) {
  const {
    selectedTokens, tokens, tokenStatus, isRunning, shouldStop,
    ensureConnection, releaseConnectionSlot, tokenStore, addLog,
    message, currentRunningTokenId, batchSettings,
  } = deps;

  const runBatchOperation = async ({ label, runner }) => {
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
          const send = async (command, params, timeout = 10000) => {
            if (shouldStop.value) throw new Error("任务已停止");
            await new Promise((resolve) => setTimeout(resolve,
              Math.max(0, batchSettings.commandDelay ?? 500)));
            if (shouldStop.value) throw new Error("任务已停止");
            return tokenStore.sendMessageWithPromise(tokenId, command, params, timeout);
          };
          await runner({
            send,
            shouldStop: () => shouldStop.value,
            addLog: log,
            delay: (milliseconds) => new Promise((resolve) => setTimeout(resolve,
              Math.max(0, milliseconds ?? batchSettings.actionDelay ?? 500))),
          });
          tokenStatus.value[tokenId] = "completed";
        } catch (error) {
          tokenStatus.value[tokenId] = "failed";
          log(`${label}未完成：${error.message}`, shouldStop.value ? "warning" : "error");
        } finally {
          tokenStore.closeWebSocketConnection(tokenId);
          releaseConnectionSlot();
        }
      }));
    } finally {
      isRunning.value = false;
      currentRunningTokenId.value = null;
    }
    message.success(`批量${label}结束`);
  };

  const batchPetMerge = (maxQuality = 5) => runBatchOperation({
    label: "宠物一键合成",
    runner: (context) => runPetMerge({ ...context, maxQuality }),
  });

  const batchPetAtlas = () => runBatchOperation({
    label: "宠物图鉴激活",
    runner: runPetAtlas,
  });

  const batchPetFirstRed = (maxQuenchesPerCycle = 10, maxQuenchItemUse = 500) =>
    runBatchOperation({
      label: "宠物高收益首红",
      runner: (context) => runPetFirstRed({
        ...context,
        maxQuenchesPerCycle,
        maxQuenchItemUse,
      }),
    });

  return { batchPetMerge, batchPetAtlas, batchPetFirstRed };
}
