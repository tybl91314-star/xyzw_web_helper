/**
 * 逐鹿盐山竞猜。
 *
 * 游戏的百分比由双方 cheerCnt 计算而来；逐场选择 cheerCnt 较高的一方。
 * 相同人数时选择左侧，未开放/已开战/已预测的场次不会发送竞猜请求。
 */

import { getGuessedApexTeams, iterateApexGuessPages } from "./apexGuessPagination.js";
import { getOpenApexGuessSchedules, isApexGuessOpen, ApexGuessWindowClosed } from "./apexGuessSchedule.js";
import { getClaimableApexGuessRewards } from "./apexGuessRewards.js";

const getTeamName = (team) => team?.name || team?.teamName || team?.teamId;

export function createTasksApexGuess(deps) {
  const {
    selectedTokens,
    tokens,
    tokenStatus,
    isRunning,
    shouldStop,
    ensureConnection,
    releaseConnectionSlot,
    connectionQueue,
    batchSettings,
    tokenStore,
    addLog,
    message,
    currentRunningTokenId,
  } = deps;

  const batchApexGuess = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;
    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const now = () => deps.now?.() ?? new Date();

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((item) => item.id === tokenId);
      const tokenName = token?.name || tokenId;
      let successCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      let readFailedCount = 0;
      let closedScheduleCount = 0;
      let totalCount = 0;
      let rewardCount = 0;
      let rewardFailedCount = 0;

      try {
        await ensureConnection(tokenId);
        // 账号排队/连接后再检查当前时间，不能沿用触发时的候选列表。
        let candidateSchedules = [];
        try {
          candidateSchedules = getOpenApexGuessSchedules(now());
        } catch (error) {
          readFailedCount++;
          addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} 竞猜赛程检查失败: ${error.message}；仍检查可领取奖励`, type: "error" });
        }
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始逐鹿盐山竞猜: ${tokenName} ===`,
          type: "info",
        });

        if (candidateSchedules.length === 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${tokenName} 当前没有处于竞猜期的比赛，继续检查竞猜奖励`,
            type: "warning",
          });
        }

        const roleInfoResp = await tokenStore.sendMessageWithPromise(
          tokenId,
          "apex_getroleinfo",
          {},
          8000,
        );
        if (!roleInfoResp?.apexRoleInfo) throw new Error("逐鹿盐山角色状态缺失，停止竞猜");
        const guessMap = roleInfoResp.apexRoleInfo.guessMap || {};

        for (const schedule of candidateSchedules) {
          const { scheduleId, stage } = schedule;
          if (shouldStop.value) throw new Error("任务已停止");
          const assertOpen = () => {
            if (!isApexGuessOpen(schedule, now())) throw new ApexGuessWindowClosed();
          };

          const guessedTeams = getGuessedApexTeams(guessMap, scheduleId);
          let matchIndex = 0;
          try {
            assertOpen();
            addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} 当前开放竞猜：赛程${scheduleId}（${stage}）`, type: "info" });
            for await (const matches of iterateApexGuessPages({
              scheduleId,
              shouldStop: () => shouldStop.value,
              send: (command, params) => {
                assertOpen();
                return tokenStore.sendMessageWithPromise(tokenId, command, params, 8000);
              },
            })) {

              for (const pair of matches) {
                if (shouldStop.value) throw new Error("任务已停止");
                assertOpen();
                matchIndex++;

                const [left, right] = pair;
                if (
                  guessedTeams.has(String(left.teamId)) ||
                  guessedTeams.has(String(right.teamId))
                ) {
                  skippedCount++;
                  continue;
                }

                // 已产生胜负/淘汰结果表示比赛已经结束，不能再竞猜。
                if (left?.isOut || right?.isOut || left?.isWin || right?.isWin) {
                  skippedCount++;
                  continue;
                }

                const leftCount = Number(left?.cheerCnt || 0);
                const rightCount = Number(right?.cheerCnt || 0);
                const totalCount = leftCount + rightCount;

                if (
                  !left?.teamId ||
                  !right?.teamId ||
                  totalCount <= 0
                ) {
                  skippedCount++;
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${tokenName} 赛程${scheduleId}第${matchIndex}场暂无预测数据，已跳过`,
                    type: "warning",
                  });
                  continue;
                }

                // 比例相同也要竞猜；固定选择左侧，避免随机结果难以复查。
                const selectedTeam = leftCount >= rightCount ? left : right;
                const selectedCount = Math.max(leftCount, rightCount);
                const selectedPercent = Math.round(
                  (selectedCount / totalCount) * 100,
                );

                try {
                  await tokenStore.sendMessageWithPromise(
                    tokenId,
                    "apex_guess",
                    { teamId: selectedTeam.teamId },
                    8000,
                  );
                  successCount++;
                  guessedTeams.add(String(selectedTeam.teamId));
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${tokenName} 赛程${scheduleId}第${matchIndex}场 → ${getTeamName(selectedTeam)} (${selectedPercent}%)`,
                    type: "success",
                  });
                } catch (error) {
                  failedCount++;
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${tokenName} 赛程${scheduleId}第${matchIndex}场竞猜失败: ${error.message}`,
                    type: "error",
                  });
                }

                await new Promise((resolve) => setTimeout(resolve, batchSettings.commandDelay ?? 400));
              }
            }
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${tokenName} 赛程${scheduleId}已读完实际 ${matchIndex} 场对阵`,
              type: "info",
            });
          } catch (error) {
            if (shouldStop.value) throw error;
            if (error instanceof ApexGuessWindowClosed) closedScheduleCount++;
            else readFailedCount++;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${tokenName} 赛程${scheduleId}读取/处理未完成（已读${matchIndex}场）: ${error.message}`,
              type: error instanceof ApexGuessWindowClosed ? "warning" : "error",
            });
          }
          totalCount += matchIndex;
        }

        if (shouldStop.value) throw new Error("任务已停止");
        // 竞猜期间可能刚好结算，重新读取服务器状态，不使用本地领取标记。
        try {
          const rewardResp = await tokenStore.sendMessageWithPromise(tokenId, "apex_getroleinfo", {}, 8000);
          if (!rewardResp?.apexRoleInfo) throw new Error("逐鹿盐山奖励状态缺失");
          const rewards = getClaimableApexGuessRewards(rewardResp.apexRoleInfo.guessClaimMap);
          addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} 当前有${rewards.length}份竞猜奖励可领取`, type: "info" });
          for (const reward of rewards) {
            if (shouldStop.value) throw new Error("任务已停止");
            try {
              await tokenStore.sendMessageWithPromise(tokenId, "apex_guessclaim", reward, 8000);
              rewardCount++;
              addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} 赛程${reward.scheduleId} 队伍${reward.teamId} 竞猜奖励领取成功`, type: "success" });
            } catch (error) {
              rewardFailedCount++;
              addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} 赛程${reward.scheduleId} 队伍${reward.teamId} 竞猜奖励领取失败: ${error.message}`, type: "error" });
            }
            await new Promise((resolve) => setTimeout(resolve, batchSettings.commandDelay ?? 400));
          }
        } catch (error) {
          if (shouldStop.value) throw error;
          rewardFailedCount++;
          addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} 竞猜奖励检查失败: ${error.message}`, type: "error" });
        }
        if (shouldStop.value) throw new Error("任务已停止");
        const hasFailure = failedCount > 0 || readFailedCount > 0 || rewardFailedCount > 0;
        tokenStatus.value[tokenId] = hasFailure ? "failed" : "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${tokenName} 逐鹿盐山竞猜${hasFailure ? "未全部完成" : "处理结束"}: 读取${totalCount}场，成功${successCount}，跳过${skippedCount}，竞猜失败${failedCount}场，赛程读取失败${readFailedCount}个${closedScheduleCount ? `，执行中关闭${closedScheduleCount}个赛程` : ""}，奖励领取${rewardCount}份，奖励检查/领取失败${rewardFailedCount}次 ===`,
          type: hasFailure ? "error" : "success",
        });
      } catch (error) {
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${tokenName} 逐鹿盐山竞猜失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${tokenName} 连接已关闭 (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量逐鹿盐山竞猜结束");
  };

  return { batchApexGuess };
}
