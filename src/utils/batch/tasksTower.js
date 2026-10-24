import { getTowerActId } from "../towerActId.js";

/**
 * 爬塔类任务
 * 包含: climbTower, climbWeirdTower, skinChallenge
 */
import { normalizeWeirdTowerMaxClimb } from "../towerClimbLimit.js";

/**
 * 动态定位当前换皮闯关对应的“赛场补给”活动。
 * 主活动和补给活动按服务端同批次连续编号返回，例如 2608072 -> 2608073，
 * 因此不依赖日期或固定活动编号。
 */
export function findSkinChallengeSupplyActivityId(result) {
  const responseBody = result?.body ?? result;
  const activityState = responseBody?.activity ?? responseBody;
  const commonActivityInfo = activityState?.commonActivityInfo ?? {};
  const commonActivityIds = Object.keys(commonActivityInfo)
    .map(Number)
    .filter(Number.isFinite)
    .sort((left, right) => left - right);

  const eGameActivityId = Number(activityState?.actEGameInfo?.actId);
  if (Number.isFinite(eGameActivityId)) {
    const adjacentSupplyId = eGameActivityId + 1;
    if (commonActivityIds.includes(adjacentSupplyId)) return adjacentSupplyId;
  }

  const namedEntry = Object.entries(commonActivityInfo).find(([, info]) => {
    const text = JSON.stringify(info ?? {});
    return /赛场补给|免费补给/.test(text) && !/充值/.test(text);
  });
  return namedEntry ? Number(namedEntry[0]) : null;
}

function findSkinChallengeEGameActivityId(result) {
  const responseBody = result?.body ?? result;
  const activityState = responseBody?.activity ?? responseBody;
  const directId = Number(activityState?.actEGameInfo?.actId);
  if (Number.isFinite(directId) && directId > 0) return directId;

  const candidates = Object.values(activityState?.commonActivityInfo ?? {});
  const eGameInfo = candidates.find((info) => {
    const id = Number(info?.actId ?? info?.activityId ?? info?.id);
    return Number.isFinite(id) && /闯关|寻宝|赛场/.test(JSON.stringify(info ?? {}));
  });
  const candidateId = Number(eGameInfo?.actId ?? eGameInfo?.activityId ?? eGameInfo?.id);
  return Number.isFinite(candidateId) && candidateId > 0 ? candidateId : null;
}

/**
 * 创建爬塔类任务执行器
 * @param {Object} deps - 依赖项
 * @returns {Object} 任务函数集合
 */
export function createTasksTower(deps) {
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
    currentSettings,
    loadSettings,
    weirdTowerMaxClimb,
  } = deps;

  const wait = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));

  const launchSkinChallengeItems = async (tokenId, tokenName, actId) => {
    let launchedCount = 0;
    while (!shouldStop.value) {
      try {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_startactegame",
          { actId },
          5000,
        );
        launchedCount++;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${tokenName} 活动 ${actId} 发射道具第 ${launchedCount} 次`,
          type: "success",
        });
        await wait(300);
      } catch (_) {
        break;
      }
    }
    return launchedCount;
  };

  const claimSkinChallengeStageRewards = async (
    tokenId,
    tokenName,
    actId,
  ) => {
    let claimedCount = 0;
    while (!shouldStop.value) {
      try {
        const infoResult = await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_getactegameinfo",
          { actId },
          5000,
        );
        const eGame =
          infoResult?.actEGame ??
          infoResult?.body?.actEGame ??
          infoResult?.activity?.actEGame;
        if (Number(eGame?.stageId) === -1) break;

        await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_actegamestageclaim",
          { actId },
          5000,
        );
        claimedCount++;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${tokenName} 已领取累计发射奖励第 ${claimedCount} 档`,
          type: "success",
        });
        await wait(250);
      } catch (_) {
        break;
      }
    }
    return claimedCount;
  };

  /**
   * 结算换皮闯关的全部道具链路：免费补给、发射现有道具、累计档次奖励。
   * 档次奖励可能再次产出发射道具，因此必须循环到完整一轮没有任何进展。
   */
  const settleSkinChallengeItems = async (
    tokenId,
    tokenName,
    fallbackActivityId,
  ) => {
    let activityResult = null;
    try {
      activityResult = await tokenStore.sendMessageWithPromise(
        tokenId,
        "activity_get",
        {},
        10000,
      );
    } catch (_) {
      // 活动总览读取失败时仍可用闯关活动 ID 发射现有道具。
    }

    const detectedEGameId = findSkinChallengeEGameActivityId(activityResult);
    const eGameActivityId = detectedEGameId || Number(fallbackActivityId);
    const supplyActivityId = findSkinChallengeSupplyActivityId(activityResult);
    let claimedFreeSupply = false;

    // 免费补给只需尝试一次；已领取或当前不可领是正常状态。
    if (supplyActivityId) {
      try {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_commonbuygoods",
          { goodsId: supplyActivityId * 10 + 1 },
          5000,
        );
        claimedFreeSupply = true;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${tokenName} 已领取赛场补给免费道具`,
          type: "success",
        });
        await wait(250);
      } catch (_) {
        // 已领取或未开放不能影响后续发射与档次奖励。
      }
    }

    if (!Number.isFinite(eGameActivityId) || eGameActivityId <= 0) {
      return { launched: 0, claimedStages: 0, claimedFreeSupply };
    }

    let totalLaunched = 0;
    let totalClaimedStages = 0;
    while (!shouldStop.value) {
      const launched = await launchSkinChallengeItems(
        tokenId,
        tokenName,
        eGameActivityId,
      );
      const claimedStages = await claimSkinChallengeStageRewards(
        tokenId,
        tokenName,
        eGameActivityId,
      );
      totalLaunched += launched;
      totalClaimedStages += claimedStages;

      if (launched === 0 && claimedStages === 0) break;
    }

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${tokenName} 换皮闯关道具结算完成：发射 ${totalLaunched} 次，领取累计奖励 ${totalClaimedStages} 档${claimedFreeSupply ? "，已领取免费补给" : ""}`,
      type: "info",
    });
    return {
      launched: totalLaunched,
      claimedStages: totalClaimedStages,
      claimedFreeSupply,
    };
  };

  // 俱乐部特权由服务端按顺序逐档领取，一次请求只会领取一档。
  // 连续请求直到服务端提示无可领项；任何失败都不能影响后续爬塔。
  const claimEvoTowerClubPrivilege = async (tokenId, tokenName) => {
    let claimedCount = 0;
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_claimlegionprivilege",
          {},
          3000,
        );
        claimedCount++;
        await wait(250);
      } catch (_) {
        break;
      }
    }

    if (claimedCount > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${tokenName} 已领取怪异塔俱乐部特权 ${claimedCount} 档`,
        type: "success",
      });
    }
    return claimedCount;
  };

  // 合成前领取俱乐部目标奖励。根据服务端返回的俱乐部目标动态领取，
  // 未达到条件或已经领取时服务端会拒绝，静默跳过即可。
  const claimEvoTowerClubTaskRewards = async (tokenId, tokenName, evoTowerInfo) => {
    const taskMap = evoTowerInfo?.evoTower?.legionTaskMap || {};
    const claimMap = evoTowerInfo?.evoTower?.legionTaskClaimMap || {};
    const taskIds = Object.keys(taskMap)
      .map((taskId) => Number(taskId))
      .filter((taskId) => Number.isInteger(taskId) && taskId > 0)
      .sort((a, b) => a - b);
    let claimedCount = 0;

    for (const taskId of taskIds) {
      if (claimMap[taskId] || claimMap[String(taskId)]) continue;
      try {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_claimlegiontask",
          { taskId },
          2500,
        );
        claimedCount++;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${tokenName} 已领取怪异塔俱乐部目标奖励 ${taskId}`,
          type: "success",
        });
        await wait(250);
      } catch (_) {
        // 未达成、已领取都属于正常状态，不影响后续合成。
      }
    }
    return claimedCount;
  };

  // 10 层打完后会停在章节奖励/进入下一塔状态；该状态必须先结算，
  // 否则 readyfight 会被服务器拒绝。
  const settleEvoTowerChapter = async (tokenId, tokenName) => {
    try {
      await tokenStore.sendMessageWithPromise(
        tokenId,
        "evotower_claimreward",
        {},
        4000,
      );
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${tokenName} 已领取怪异塔章节通关奖励并进入下一塔`,
        type: "success",
      });
      await wait(500);
      return true;
    } catch (_) {
      return false;
    }
  };

  const getEvoTowerDailyTaskClaimMap = (evoTowerInfo) => {
    const now = new Date();
    const dateKey = `${String(now.getFullYear()).slice(-2)}${String(
      now.getMonth() + 1,
    ).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    return evoTowerInfo?.evoTower?.taskClaimMap?.[dateKey] || {};
  };

  // 每日挑战有三档宝箱。每次刷新怪异塔数据后都检查一次，因此开始任务前
  // 已经漏领的档位也会补领，后续新达到的档位同样不会错过。
  const claimEvoTowerDailyChallengeRewards = async (
    tokenId,
    tokenName,
    evoTowerInfo,
    claimedTaskIds,
  ) => {
    const claimMap = getEvoTowerDailyTaskClaimMap(evoTowerInfo);
    let claimedCount = 0;

    for (const taskId of [1, 2, 3]) {
      if (
        claimedTaskIds.has(taskId) ||
        claimMap[taskId] ||
        claimMap[String(taskId)]
      ) {
        continue;
      }

      try {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_claimtask",
          { taskId },
          2500,
        );
        claimedTaskIds.add(taskId);
        claimedCount++;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${tokenName} 已领取怪异塔每日挑战奖励第 ${taskId} 档`,
          type: "success",
        });
        await wait(200);
      } catch (_) {
        // 尚未达到、已经领取或当日档位不存在都不影响后续爬塔。
      }
    }

    return claimedCount;
  };

  /**
   * 爬塔
   */
  const climbTower = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);
      // 加载该Token的独立配置，如果未找到则回退到currentSettings
      const tokenSettings = loadSettings ? (loadSettings(tokenId) || currentSettings) : currentSettings;

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始爬塔: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        const teamInfo = await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_getinfo",
          {},
          5000,
        );
        if (!teamInfo || !teamInfo.presetTeamInfo) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `阵容信息异常: ${JSON.stringify(teamInfo)}`,
            type: "warning",
          });
        }

        const currentFormation = teamInfo?.presetTeamInfo?.useTeamId;
        let Isswitching = false;
        if (currentFormation === tokenSettings.towerFormation) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `当前已是阵容${tokenSettings.towerFormation}，无需切换`,
            type: "info",
          });
        } else {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: tokenSettings.towerFormation },
            5000,
          );
          Isswitching = true;
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `成功切换到阵容${tokenSettings.towerFormation}`,
            type: "info",
          });
        }

        // Initial check
        await tokenStore
          .sendMessageWithPromise(tokenId, "tower_getinfo", {}, 5000)
          .catch(() => {});
        let roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
        let energy = roleInfo?.role?.tower?.energy || 0;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 初始体力: ${energy}`,
          type: "info",
        });

        let count = 0;
        const MAX_CLIMB = 100;
        let consecutiveFailures = 0;

        while (energy > 0 && count < MAX_CLIMB && !shouldStop.value) {
          try {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "fight_starttower",
              {},
              5000,
            );
            count++;
            consecutiveFailures = 0;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 爬塔第 ${count} 次`,
              type: "info",
            });

            await new Promise((r) => setTimeout(r, 1000));

            // Refresh energy
            // 默认每5次刷新一次，或体力不足时刷新
            if (count % 5 === 0) {
               try {
                  roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
                  energy = roleInfo?.role?.tower?.energy || 0;
               } catch (e) {
                 // 忽略刷新失败
               }
            } else {
               // 尝试从本地缓存获取最新的体力信息（如果其他地方更新了）
               const storeRoleInfo = tokenStore.gameData?.roleInfo;
               const storeEnergy = storeRoleInfo?.role?.tower?.energy;
               
               // 如果store中的体力大于当前预计剩余体力，说明可能有额外恢复/奖励，使用store的值
               if (storeEnergy !== undefined && storeEnergy > (energy - 1)) {
                   energy = storeEnergy;
               } else {
                   // 本地扣除体力
                   energy--;
               }
            }
          } catch (err) {
            if (err.message && err.message.includes("200400")) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 触发服务器限流（200400，请求过于频繁），等待5秒后重试...`,
                type: "warning",
              });
              await new Promise((r) => setTimeout(r, 5000));
              continue;
            }

            // 处理"上座塔奖励未领取"错误 (1500040)
            if (err.message && err.message.includes("1500040")) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 上座塔奖励未领取，尝试自动领取并等待...`,
                type: "warning",
              });
              
              // 尝试获取当前塔层数
              try {
                // 如果本地没有roleInfo，尝试获取一次
                if (!roleInfo) {
                   roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
                }
                const towerId = roleInfo?.role?.tower?.id;
                
                if (towerId !== undefined) {
                   const rewardFloor = Math.floor(towerId / 10);
                   if (rewardFloor > 0) {
                      addLog({
                        time: new Date().toLocaleTimeString(),
                        message: `${token.name} 尝试领取第 ${rewardFloor} 层奖励`,
                        type: "info",
                      });
                      // 发送领取请求，不等待响应，因为可能通过事件处理了
                      tokenStore.sendMessage(tokenId, "tower_claimreward", { rewardId: rewardFloor });
                   }
                }
              } catch (e) {
                 // 忽略获取信息失败
              }

              // 等待较长时间让领取生效
              await new Promise((r) => setTimeout(r, 3000));
              
              // 刷新角色信息以更新状态
              try {
                 roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
                 energy = roleInfo?.role?.tower?.energy || 0;
              } catch (e) {}

              // 重置连续失败计数，因为这是一个可恢复的错误
              consecutiveFailures = 0;
              continue;
            }

            consecutiveFailures++;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `战斗出错: ${err.message} (重试 ${consecutiveFailures}/3)`,
              type: "warning",
            });

            if (consecutiveFailures >= 3) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 连续失败次数过多，停止爬塔`,
                type: "error",
              });
              break;
            }

            await new Promise((r) => setTimeout(r, 2000));

            try {
              roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
              energy = roleInfo?.role?.tower?.energy || 0;
            } catch (e) {
              // 忽略刷新失败
            }
          }
        }
        if (Isswitching) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: currentFormation },
            5000,
          );
        }
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 爬塔结束，共 ${count} 次 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 爬塔失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量爬塔结束");
  };

  /**
   * 爬怪异塔
   */
  const climbWeirdTower = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);
      // 加载该Token的独立配置，如果未找到则回退到currentSettings
      const tokenSettings = loadSettings ? (loadSettings(tokenId) || currentSettings) : currentSettings;

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始爬怪异塔: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        const teamInfo = await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_getinfo",
          {},
          5000,
        );
        if (!teamInfo || !teamInfo.presetTeamInfo) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `阵容信息异常: ${JSON.stringify(teamInfo)}`,
            type: "warning",
          });
        }

        const currentFormation = teamInfo?.presetTeamInfo?.useTeamId;
        let Isswitching = false;
        if (currentFormation === tokenSettings.towerFormation) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `当前已是阵容${tokenSettings.towerFormation}，无需切换`,
            type: "info",
          });
        } else {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: tokenSettings.towerFormation },
            5000,
          );
          Isswitching = true;
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `成功切换到阵容${tokenSettings.towerFormation}`,
            type: "info",
          });
        }

        const claimedDailyTaskIds = new Set();

        // 获取怪异塔信息
        let evotowerinfo1 = await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_getinfo",
          {},
          5000,
        );

        // 开始爬塔前先领取俱乐部特权，并处理已经打完第 10 层、
        // 正等待领取章节奖励/进入下一塔的状态。
        await claimEvoTowerClubPrivilege(tokenId, token.name);
        await claimEvoTowerDailyChallengeRewards(
          tokenId,
          token.name,
          evotowerinfo1,
          claimedDailyTaskIds,
        );
        if (await settleEvoTowerChapter(tokenId, token.name)) {
          evotowerinfo1 = await tokenStore.sendMessageWithPromise(
            tokenId,
            "evotower_getinfo",
            {},
            5000,
          );
          await claimEvoTowerDailyChallengeRewards(
            tokenId,
            token.name,
            evotowerinfo1,
            claimedDailyTaskIds,
          );
        }

        let currentEnergy = evotowerinfo1?.evoTower?.energy;

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 初始能量: ${currentEnergy}`,
          type: "info",
        });

        let count = 0;
        const MAX_CLIMB = normalizeWeirdTowerMaxClimb(
          weirdTowerMaxClimb?.value ?? weirdTowerMaxClimb,
        );
        let consecutiveFailures = 0;

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 本次最多爬怪异塔 ${MAX_CLIMB} 次`,
          type: "info",
        });

        while (currentEnergy > 0 && count < MAX_CLIMB && !shouldStop.value) {
          try {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "evotower_readyfight",
              {},
              5000,
            );

            const fightResult = await tokenStore.sendMessageWithPromise(
              tokenId,
              "evotower_fight",
              {
                battleNum: 1,
                winNum: 1,
              },
              10000,
            );

            count++;
            consecutiveFailures = 0;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 爬怪异塔第 ${count} 次`,
              type: "info",
            });

            await new Promise((r) => setTimeout(r, 500));

            const evotowerinfo2 = await tokenStore.sendMessageWithPromise(
              tokenId,
              "evotower_getinfo",
              {},
              5000,
            );
            await claimEvoTowerDailyChallengeRewards(
              tokenId,
              token.name,
              evotowerinfo2,
              claimedDailyTaskIds,
            );

            // 检查是否刚通关10层
            const towerId = evotowerinfo2?.evoTower?.towerId || 0;
            const floor = (towerId % 10) + 1;
            if (
              fightResult &&
              fightResult.winList &&
              fightResult.winList[0] === true &&
              floor === 1
            ) {
              await tokenStore.sendMessageWithPromise(
                tokenId,
                "evotower_claimreward",
                {},
                5000,
              );
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 成功领取第${Math.floor(towerId / 10)}章通关奖励！`,
                type: "success",
              });
              await new Promise((r) => setTimeout(r, 1000));
            }

            // 刷新能量
            try {
              const evotowerinfoRefresh1 = await tokenStore.sendMessageWithPromise(
                tokenId,
                "evotower_getinfo",
                {},
                5000,
              );
              currentEnergy = evotowerinfoRefresh1?.evoTower?.energy || 0;
            } catch (e) {
              // 忽略刷新失败
            }
          } catch (err) {
            // readyfight 在章节结算页会失败；先尝试领取通关奖励，
            // 成功后继续循环，不把正常的换塔状态计作战斗失败。
            if (await settleEvoTowerChapter(tokenId, token.name)) {
              consecutiveFailures = 0;
              try {
                const settledInfo = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "evotower_getinfo",
                  {},
                  5000,
                );
                currentEnergy = settledInfo?.evoTower?.energy || 0;
                await claimEvoTowerDailyChallengeRewards(
                  tokenId,
                  token.name,
                  settledInfo,
                  claimedDailyTaskIds,
                );
              } catch (_) {
                currentEnergy = 0;
              }
              continue;
            }
            consecutiveFailures++;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `战斗出错: ${err.message} (重试 ${consecutiveFailures}/3)`,
              type: "warning",
            });

            if (consecutiveFailures >= 3) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 连续失败次数过多，停止爬怪异塔`,
                type: "error",
              });
              break;
            }

            await new Promise((r) => setTimeout(r, 1000));

            try {
              const evotowerinfoRefresh2 = await tokenStore.sendMessageWithPromise(
                tokenId,
                "evotower_getinfo",
                {},
                5000,
              );
              currentEnergy = evotowerinfoRefresh2?.evoTower?.energy || 0;
              await claimEvoTowerDailyChallengeRewards(
                tokenId,
                token.name,
                evotowerinfoRefresh2,
                claimedDailyTaskIds,
              );
            } catch (e) {
              // 忽略刷新失败
            }
          }
        }

        // 即使最后一次战斗后没有再次进入循环，也做一次最终检查，确保刚刚
        // 达成的每日挑战宝箱不会留到下一次运行才领取。
        try {
          const finalEvoTowerInfo = await tokenStore.sendMessageWithPromise(
            tokenId,
            "evotower_getinfo",
            {},
            5000,
          );
          await claimEvoTowerDailyChallengeRewards(
            tokenId,
            token.name,
            finalEvoTowerInfo,
            claimedDailyTaskIds,
          );
        } catch (_) {
          // 最终补领检查失败不影响本次爬塔结果。
        }

        if (Isswitching) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: currentFormation },
            5000,
          );
        }
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 爬怪异塔结束，共 ${count} 次 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 爬怪异塔失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量爬怪异塔结束");
  };

  /**
   * 换皮闯关
   */
  const skinChallenge = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始换皮闯关: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 动态发现闯关活动：编号 = 周期周五日期前缀 + 序号（抓包实测：换皮闯关=…1、周年烧烤=…3）。
        // towers_getinfo 是读接口，逐个探测序号 1~6，服务器认哪个就打哪个，新旧两套活动都兼容。
        const actIdBase = Math.floor(Number(getTowerActId()) / 10);
        const towerActivities = [];
        for (let suffix = 1; suffix <= 6 && !shouldStop.value; suffix++) {
          const candidateActId = actIdBase * 10 + suffix;
          try {
            const infoRes = await tokenStore.sendMessageWithPromise(
              tokenId,
              "towers_getinfo",
              { actId: candidateActId },
              5000
            );
            const info = infoRes?.actId
              ? infoRes
              : infoRes?.towerData?.actId
                ? infoRes.towerData
                : infoRes;
            const hasTowerMap = !!(info?.towerData &&
              typeof info.towerData === "object" &&
              Object.keys(info.towerData).length > 0);
            const hasRewardMap = !!(info?.levelRewardMap &&
              Object.keys(info.levelRewardMap).length > 0);
            if (info?.actId && (hasTowerMap || hasRewardMap)) {
              // 带 levelRewardMap 的一律按旧逻辑打；只有新结构（towerData 分表且无 levelRewardMap）才走新逻辑
              towerActivities.push({
                actId: candidateActId,
                info,
                isNewStyle: hasTowerMap && !hasRewardMap,
              });
            }
          } catch (_) {
            // 无效活动编号（如 20002），静默跳过
          }
        }

        if (!towerActivities.length) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 未发现有效的闯关活动（可能已结束）`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "completed";
          return;
        }
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 发现闯关活动: ${towerActivities.map((a) => a.actId).join(", ")}`,
          type: "info",
        });

        for (const towerActivity of towerActivities) {
        const actId = towerActivity.actId;
        const towerData = towerActivity.info;
        const isNewStyle = towerActivity.isNewStyle;

        const actIdStr = String(actId);
        if (actIdStr.length >= 6) {
           const year = "20" + actIdStr.substring(0, 2);
           const month = actIdStr.substring(2, 4);
           const day = actIdStr.substring(4, 6);
           const startDate = new Date(`${year}-${month}-${day}T00:00:00`);
           const endDate = new Date(startDate);
           endDate.setDate(startDate.getDate() + 7);
           const now = new Date();
           if (now < startDate || now >= endDate) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 闯关活动 ${actId} 不在有效期内，跳过`,
                type: "info",
              });
              continue;
           }
        }

        let levelRewardMap = towerData.levelRewardMap || {};

        if (isNewStyle) {
          // 换皮闯关/周年烧烤通用规则（用户确认）：周五活动开启→BOSS1，周六→2，周日→3，
          // 周一→4，周二→5，周三→6，周四 6 个全开。
          // 挑战次数：一次 towers_start 消耗 1 次，每天最多 10 次（todayUseTickCnt）、
          // 活动期间最多 60 次（useTickCnt），剩余次数取两者较小值。
          // 周四（或一次会话内）从「当前层数最低」的开放 BOSS 开始打，一场失败后重新挑最低的，
          // 直到挑战次数用完或全部通关。
          const WEEKDAY_OPEN_TOWERS = {
            5: [1], // 周五
            6: [2], // 周六
            0: [3], // 周日
            1: [4], // 周一
            2: [5], // 周二
            3: [6], // 周三
            4: [1, 2, 3, 4, 5, 6], // 周四全开
          };

          const towerStates = {};
          for (let type = 1; type <= 6; type++) {
            const state = towerData.towerData[type] || towerData.towerData[String(type)];
            if (state) towerStates[type] = { ...state };
          }

          const todayOpenTowers = (WEEKDAY_OPEN_TOWERS[new Date().getDay()] || [])
            .filter((type) => towerStates[type] && !towerStates[type].pass);

          const usedToday = Number(towerData.todayUseTickCnt || 0);
          const usedTotal = Number(towerData.useTickCnt || 0);
          let remainAttempts = Math.max(
            0,
            Math.min(10 - usedToday, 60 - usedTotal),
          );

          if (!todayOpenTowers.length) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 今日开放的 BOSS 均已通关`,
              type: "info",
            });
          } else if (remainAttempts <= 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 挑战次数已用完（今日 ${usedToday}/10，活动 ${usedTotal}/60），跳过`,
              type: "info",
            });
          } else {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 今日开放 BOSS ${todayOpenTowers.join(",")}，剩余挑战次数 ${remainAttempts}（今日 ${usedToday}/10，活动 ${usedTotal}/60）`,
              type: "info",
            });
          }

          let fatalError = false;
          let fightErrorCount = 0;
          let failCount = 0;
          // 周四 6 个 BOSS 全开：轮流打最低层的，直到挑战次数用完；
          // 周五~周三只有 1 个 BOSS 开放：沿用原逻辑，连续 3 次挑战失败就收工，不硬耗次数。
          const isAllOpenDay = new Date().getDay() === 4;

          while (!shouldStop.value && !fatalError && remainAttempts > 0) {
            // 选当前层数最低的开放 BOSS（同层数取序号小的）
            let target = null;
            for (const type of todayOpenTowers) {
              const state = towerStates[type];
              if (!state || state.pass) continue;
              if (
                target === null ||
                Number(state.actTowerLv || 1) <
                  Number((towerStates[target] || {}).actTowerLv || 1)
              ) {
                target = type;
              }
            }
            if (target === null) break; // 全部通关

            const startLevel = Number((towerStates[target] || {}).actTowerLv || 1);
            const needStart = !(towerStates[target] || {}).fighting;

            if (needStart) {
              try {
                await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "towers_start",
                  { actId, towerType: target },
                  5000
                );
                remainAttempts--;
                await new Promise((r) => setTimeout(r, 500));
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 第 ${startLevel} 层开始挑战（剩余次数 ${remainAttempts}）`,
                  type: "info",
                });
              } catch (error) {
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 开启挑战失败：${error.message}`,
                  type: "warning",
                });
                break;
              }
            } else {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 活动 ${actId} BOSS ${target} 第 ${startLevel} 层继续未完成的对局`,
                type: "info",
              });
            }

            // 一场对局：连续 fight，直到通关或对局结束（失败）
            let sessionFinished = false;
            while (!shouldStop.value && !sessionFinished) {
              let fightRes;
              try {
                fightRes = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "towers_fight",
                  { actId, towerType: target },
                  5000
                );
                fightErrorCount = 0;
              } catch (error) {
                fightErrorCount++;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 战斗请求失败：${error.message}`,
                  type: "warning",
                });
                if (fightErrorCount >= 3) {
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 活动 ${actId} BOSS ${target} 连续 3 次请求失败，结束本次闯关`,
                    type: "error",
                  });
                  fatalError = true;
                }
                sessionFinished = true;
                continue;
              }

              const state = fightRes?.towerData || {};
              if (state.fighting === undefined && state.towerType === undefined) {
                // 响应异常，结束本场避免死循环
                sessionFinished = true;
                continue;
              }
              towerStates[target] = { ...(towerStates[target] || {}), ...state };

              const curHP = fightRes?.battleData?.result?.accept?.ext?.curHP;
              const curLevel = Number(state.actTowerLv || 1);
              const level = curHP === 0 ? Math.max(1, curLevel - 1) : curLevel;

              if (curHP === 0) {
                failCount = 0;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 第 ${level} 层挑战成功`,
                  type: "success",
                });
              } else {
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 第 ${level} 层挑战未通过`,
                  type: "warning",
                });
              }

              if (state.pass) {
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 全部通关`,
                  type: "success",
                });
                sessionFinished = true;
              } else if (state.fighting === false) {
                // 本场结束（本次挑战失败）
                if (curHP === 0) {
                  failCount = 0;
                } else {
                  failCount++;
                  if (!isAllOpenDay && failCount >= 3) {
                    addLog({
                      time: new Date().toLocaleTimeString(),
                      message: `${token.name} 活动 ${actId} BOSS ${target} 连续 3 次挑战失败，结束闯关`,
                      type: "error",
                    });
                    fatalError = true;
                  }
                }
                sessionFinished = true;
              } else {
                await new Promise((r) => setTimeout(r, 400));
              }
            }
          }

          if (!fatalError && remainAttempts <= 0 && !shouldStop.value) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 挑战次数已用完，结束闯关`,
              type: "info",
            });
          }
        } else {
          // 旧结构（levelRewardMap）：开放规则与新结构一致，同一个「周几开放第几个 BOSS」的表，
          // 周四 6 个全开，并始终从当前层数最低的 BOSS 开始打，直到挑战次数用完或全部通关。
          const todayWeekDay = new Date().getDay(); // 0-6 (Sun-Sat)
          const openTowerMap = {
            5: [1], // 周五
            6: [2], // 周六
            0: [3], // 周日
            1: [4], // 周一
            2: [5], // 周二
            3: [6], // 周三
            4: [1, 2, 3, 4, 5, 6], // 周四全开
          };
          const todayOpenTowers = openTowerMap[todayWeekDay] || [];
          const isAllOpenDay = todayWeekDay === 4;

          // 辅助函数：判断是否已通关
          const isTowerCleared = (type, map) => {
            const key1 = `${type}008`;
            const key2 = Number(key1);
            return !!(map[key1] || map[key2]);
          };

          // 辅助函数：获取当前层数
          const getTowerLevel = (type, map) => {
            for (let i = 8; i >= 1; i--) {
              const key1 = `${type}00${i}`;
              const key2 = Number(key1);
              if (map[key1] || map[key2]) {
                if (i === 8) return 8;
                return i + 1;
              }
            }
            return 1;
          };

          const usedToday = Number(towerData.todayUseTickCnt || 0);
          const usedTotal = Number(towerData.useTickCnt || 0);
          let remainAttempts = Math.max(
            0,
            Math.min(10 - usedToday, 60 - usedTotal),
          );

          if (!todayOpenTowers.length) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 今日无开放的 BOSS，跳过`,
              type: "info",
            });
          } else if (remainAttempts <= 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 挑战次数已用完（今日 ${usedToday}/10，活动 ${usedTotal}/60），跳过`,
              type: "info",
            });
          } else {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 今日开放 BOSS ${todayOpenTowers.join(",")}，剩余挑战次数 ${remainAttempts}（今日 ${usedToday}/10，活动 ${usedTotal}/60）`,
              type: "info",
            });
          }

          let fatalError = false;
          let failCount = 0;

          while (!shouldStop.value && !fatalError && remainAttempts > 0) {
            // 选当前层数最低的未通关开放 BOSS（同层数取序号小的）
            let target = null;
            for (const type of todayOpenTowers) {
              if (isTowerCleared(type, levelRewardMap)) continue;
              if (
                target === null ||
                getTowerLevel(type, levelRewardMap) <
                  getTowerLevel(target, levelRewardMap)
              ) {
                target = type;
              }
            }
            if (target === null) break; // 今日开放的 BOSS 全部通关

            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} BOSS ${target} 第 ${getTowerLevel(target, levelRewardMap)} 层开始挑战（剩余次数 ${remainAttempts}）`,
              type: "info",
            });

            // 一局：towers_start 消耗一次挑战机会，然后连续 fight 直到通关或失败
            try {
              await tokenStore.sendMessageWithPromise(
                tokenId,
                "towers_start",
                { actId, towerType: target },
                5000
              );
              remainAttempts--;
              await new Promise((r) => setTimeout(r, 500));
            } catch (error) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 活动 ${actId} BOSS ${target} 开启挑战失败：${error.message}`,
                type: "warning",
              });
              break;
            }

            let sessionFinished = false;
            while (!shouldStop.value && !sessionFinished) {
              const currentLevel = getTowerLevel(target, levelRewardMap);
              let fightRes;
              try {
                fightRes = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "towers_fight",
                  { actId, towerType: target },
                  5000
                );
              } catch (error) {
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 战斗请求失败：${error.message}`,
                  type: "warning",
                });
                fatalError = true;
                sessionFinished = true;
                continue;
              }

              const curHP = fightRes?.battleData?.result?.accept?.ext?.curHP;

              if (curHP === 0) {
                failCount = 0;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 第 ${currentLevel} 层挑战成功`,
                  type: "success",
                });

                // 刷新通关进度
                try {
                  const refreshRes = await tokenStore.sendMessageWithPromise(
                    tokenId,
                    "towers_getinfo",
                    { actId },
                    5000
                  );
                  const refreshData = refreshRes?.actId
                    ? refreshRes
                    : refreshRes?.towerData && refreshRes.towerData.actId
                      ? refreshRes.towerData
                      : refreshRes;
                  if (refreshData?.levelRewardMap) {
                    levelRewardMap = refreshData.levelRewardMap;
                  }
                } catch (_) {}

                if (isTowerCleared(target, levelRewardMap)) {
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 活动 ${actId} BOSS ${target} 全部通关`,
                    type: "success",
                  });
                  sessionFinished = true;
                } else {
                  await new Promise((r) => setTimeout(r, 1000));
                }
              } else {
                failCount++;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 活动 ${actId} BOSS ${target} 第 ${currentLevel} 层挑战失败`,
                  type: "warning",
                });
                // 本局结束，重新挑层数最低的 BOSS；
                // 非周四（只开放 1 个 BOSS）沿用原逻辑：连续 3 次失败视为打不动，收工
                if (!isAllOpenDay && failCount >= 3) {
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 活动 ${actId} 连续 3 次挑战失败，结束闯关`,
                    type: "error",
                  });
                  fatalError = true;
                }
                sessionFinished = true;
              }
            }
          }

          if (!fatalError && remainAttempts <= 0 && !shouldStop.value) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 活动 ${actId} 挑战次数已用完，结束闯关`,
              type: "info",
            });
          }
          if (!fatalError && todayOpenTowers.length && !shouldStop.value) {
            const allCleared = todayOpenTowers.every((type) =>
              isTowerCleared(type, levelRewardMap)
            );
            if (allCleared) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 活动 ${actId} 今日开放的 BOSS 均已通关`,
                type: "info",
              });
            }
          }
        } // 旧结构挑战结束

        // 闯关完成后结算全部道具：先领取免费补给，再发射现有道具，
        // 然后领取累计档次奖励；档次奖励若产生新道具则继续循环。
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 闯关结束，开始结算全部道具与活动奖励`,
          type: "info",
        });
        const baseActId = Number(actId);
        const rewardActId = baseActId % 10 === 1 ? baseActId + 1 : baseActId;
        await settleSkinChallengeItems(tokenId, token.name, rewardActId);
        } // 逐活动循环结束

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 换皮闯关结束 ===`,
          type: "success",
        });

      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";

        let errorMessage = error.message;
        if (errorMessage && errorMessage.includes("200330")) {
           errorMessage = "存在未完成的挑战，需要手动处理";
        }

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 换皮闯关失败: ${errorMessage}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
  };

  /**
   * 批量使用道具
   */
  const batchUseItems = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始使用道具: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 1. 获取活动信息
        const infoRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "mergebox_getinfo",
          { actType: 1 },
          5000
        );

        // 获取怪异塔信息以读取剩余道具数量
        const towerInfoRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_getinfo",
          {},
          5000
        );

        if (!infoRes || !infoRes.mergeBox) {
          throw new Error("获取活动信息失败");
        }

        let costTotalCnt = infoRes.mergeBox.costTotalCnt || 0;
        let lotteryLeftCnt = towerInfoRes?.evoTower?.lotteryLeftCnt || 0;

        if (lotteryLeftCnt <= 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 没有剩余道具可使用`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "completed";
          return;
        }

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 开始使用道具，剩余：${lotteryLeftCnt}，已用：${costTotalCnt}`,
          type: "info",
        });

        let processedCount = 0;

        while (lotteryLeftCnt > 0 && !shouldStop.value) {
          let pos = {};
          if (costTotalCnt < 2) {
            pos = { gridX: 4, gridY: 5 };
          } else if (costTotalCnt < 102) {
            pos = { gridX: 7, gridY: 3 };
          } else {
            pos = { gridX: 6, gridY: 3 };
          }

          // 2. 使用道具
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "mergebox_openbox",
            {
              actType: 1,
              pos: pos
            },
            5000
          );

          costTotalCnt++;
          lotteryLeftCnt--;
          processedCount++;

          await new Promise((res) => setTimeout(res, 500));
        }

        // 领取累计奖励
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "mergebox_claimcostprogress",
          { actType: 1 },
          5000
        ).catch(() => {});
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 尝试领取累计使用奖励`,
          type: "info",
        });

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 使用道具结束，共使用 ${processedCount} 次 ===`,
          type: "success",
        });

      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 使用道具失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量使用道具结束");
  };

  /**
   * 批量使用怪异塔道具并合成。
   *
   * 每轮先把当前能够使用的道具尽量用完，再执行合成。合成结束后必须
   * 重新读取服务端剩余道具数：仍有道具就进入下一轮，为 0 才正常结束。
   */
  const batchWeirdTowerItemMerge = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始怪异塔道具合成: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 合成前先领取怪异塔俱乐部目标奖励。
        try {
          const evoTowerInfo = await tokenStore.sendMessageWithPromise(
            tokenId,
            "evotower_getinfo",
            {},
            5000,
          );
          await claimEvoTowerClubTaskRewards(tokenId, token.name, evoTowerInfo);
        } catch (_) {
          // 未开启怪异塔等情况不影响后续合成。
        }

        let initialRewardsHandled = false;
        let settlementRound = 0;
        let totalUsedCount = 0;
        let totalMergeCount = 0;
        const MAX_SETTLEMENT_ROUNDS = 30;

        while (settlementRound < MAX_SETTLEMENT_ROUNDS && !shouldStop.value) {
          settlementRound++;
          let usedCount = 0;

          // 先使用当前全部可用道具。格子已满等情况会转入合成，合成后再试。
          const useInfoRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "mergebox_getinfo",
            { actType: 1 },
            5000,
          );
          const useTowerInfoRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "evotower_getinfo",
            {},
            5000,
          );
          let costTotalCnt = Number(useInfoRes?.mergeBox?.costTotalCnt || 0);
          let lotteryLeftCnt = Number(
            useTowerInfoRes?.evoTower?.lotteryLeftCnt || 0,
          );

          while (lotteryLeftCnt > 0 && !shouldStop.value) {
            const pos = costTotalCnt < 2
              ? { gridX: 4, gridY: 5 }
              : costTotalCnt < 102
                ? { gridX: 7, gridY: 3 }
                : { gridX: 6, gridY: 3 };
            try {
              await tokenStore.sendMessageWithPromise(
                tokenId,
                "mergebox_openbox",
                { actType: 1, pos },
                5000,
              );
            } catch (error) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 当前道具暂时无法继续使用，先尝试合成`,
                type: "info",
              });
              break;
            }
            costTotalCnt++;
            lotteryLeftCnt--;
            usedCount++;
            totalUsedCount++;
            await wait(500);
          }

          if (usedCount > 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 第 ${settlementRound} 轮使用怪异塔道具 ${usedCount} 个`,
              type: "success",
            });
            try {
              await tokenStore.sendMessageWithPromise(
                tokenId,
                "mergebox_claimcostprogress",
                { actType: 1 },
                5000,
              );
            } catch (_) {
              // 当前没有累计使用奖励属于正常状态。
            }
          }

          let loopCount = 0;
          let mergeCount = 0;
          const MAX_MERGE_LOOPS = 20;

          while (loopCount < MAX_MERGE_LOOPS && !shouldStop.value) {
            loopCount++;

          // 获取当前信息
          const infoRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "mergebox_getinfo",
            { actType: 1 },
            5000
          );

          if (!infoRes || !infoRes.mergeBox) {
            addLog({
               time: new Date().toLocaleTimeString(),
               message: `${token.name} 返回数据缺少 mergeBox`,
               type: "warning",
             });
             break;
          }

          if (!initialRewardsHandled) {
            initialRewardsHandled = true;
            // 每 3 小时生成的合成道具（最多存 10 个）。
            if (Number(infoRes.mergeBox.freeEnergy || 0) > 0) {
              try {
                await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "mergebox_claimfreeenergy",
                  { actType: 1 },
                  5000,
                );
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 已领取怪异塔合成定时道具`,
                  type: "success",
                });
                await wait(300);
              } catch (_) {
                // 状态可能已由其他客户端更新，继续执行合成。
              }
            }

            // 领取当前已经达到条件的累计消耗奖励。
            try {
              await tokenStore.sendMessageWithPromise(
                tokenId,
                "mergebox_claimcostprogress",
                { actType: 1 },
                5000,
              );
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 已领取怪异塔合成累计消耗奖励`,
                type: "success",
              });
              await wait(300);
            } catch (_) {
              // 当前没有可领取奖励属于正常状态。
            }
          }

          // 领取合成奖励
          if (infoRes.mergeBox.taskMap) {
            const taskMap = infoRes.mergeBox.taskMap;
            const taskClaimMap = infoRes.mergeBox.taskClaimMap || {};

            const rewardMapping = {
              2: { name: "短裙手套", reward: "10随机红色碎片" },
              3: { name: "拽拽菜篮", reward: "2黄金鱼竿" },
              4: { name: "狂野菜板", reward: "2招募令" },
              5: { name: "大胃锅", reward: "2珍珠" },
              6: { name: "幽影茶壶", reward: "5皮肤币" },
              7: { name: "愤怒面包机", reward: "2珍珠" },
              8: { name: "惊讶榨汁机", reward: "1四圣宝珠碎片" },
              9: { name: "动感电饭锅", reward: "5000白玉" },
              10: { name: "迅捷烤炉", reward: "12珍珠" },
              11: { name: "至尊打蛋机", reward: "15彩玉" },
              12: { name: "完美烤炉", reward: "24珍珠" }
            };

            for (const taskId in taskMap) {
              if (shouldStop.value) break;
              if (taskMap[taskId] !== 0 && !taskClaimMap[taskId]) {
                 await tokenStore.sendMessageWithPromise(
                   tokenId,
                   "mergebox_claimmergeprogress",
                   { actType: 1, taskId: parseInt(taskId) },
                   2000
                 ).catch(() => {});

                 const idStr = String(taskId);
                 const lastTwo = parseInt(idStr.slice(-2));
                 const taskInfo = rewardMapping[lastTwo];
                 const taskDesc = taskInfo 
                    ? `${lastTwo}级 ${taskInfo.reward ? " 奖励" + taskInfo.reward : ""}` 
                    : `任务${taskId}`;
                 
                 addLog({
                   time: new Date().toLocaleTimeString(),
                   message: `${token.name} 领取合成奖励: ${taskDesc}`,
                   type: "success",
                 });
                 await new Promise((res) => setTimeout(res, 500));
              }
            }
          }

          // 解析 gridMap
          const gridMap = infoRes.mergeBox.gridMap || {};
          const items = [];

          // 收集所有 gridConfId === 0 的物品
          for (const xStr in gridMap) {
            for (const yStr in gridMap[xStr]) {
              const item = gridMap[xStr][yStr];
              if (item.gridConfId == 0 && item.gridItemId > 0 && !item.isLock) {
                items.push({
                  x: parseInt(xStr),
                  y: parseInt(yStr),
                  id: item.gridItemId
                });
              }
            }
          }

          // 按 gridItemId 分组
          const groupedItems = {};
          items.forEach(item => {
            if (!groupedItems[item.id]) {
              groupedItems[item.id] = [];
            }
            groupedItems[item.id].push(item);
          });

          // 检查是否有可合成项
          let hasPotentialMerge = false;
          for (const id in groupedItems) {
            if (groupedItems[id].length >= 2) {
              hasPotentialMerge = true;
              break;
            }
          }

          if (!hasPotentialMerge) {
            if (loopCount === 1) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 当前没有可合成的物品`,
                type: "info",
              });
            }
            break;
          }

          const isLevel8OrAbove = infoRes.mergeBox.taskMap && infoRes.mergeBox.taskMap["251212208"] && infoRes.mergeBox.taskMap["251212208"] !== 0;

          if (isLevel8OrAbove) {
            // 8级以上使用智能合成
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "mergebox_automergeitem",
              { actType: 1 },
              10000 
            );
            mergeCount++;
            totalMergeCount++;
            await new Promise((res) => setTimeout(res, 1500));
          } else {
            // 8级以下手动合成
            for (const id in groupedItems) {
              if (shouldStop.value) break;
              const group = groupedItems[id];
              // 两两合成
              while (group.length >= 2) {
                if (shouldStop.value) break;
                const source = group.shift();
                const target = group.shift();

                try {
                  await tokenStore.sendMessageWithPromise(
                    tokenId,
                    "mergebox_mergeitem",
                    {
                      actType: 1,
                      sourcePos: { gridX: source.x, gridY: source.y },
                      targetPos: { gridX: target.x, gridY: target.y }
                    },
                    1000
                  );
                  mergeCount++;
                  totalMergeCount++;
                } catch (_) {
                  // 单个物品可能已被服务端合并，重新获取数据后继续。
                }
                await new Promise((res) => setTimeout(res, 300));
              }
            }
          }
          
            // 继续本轮合成，直到当前没有可合成项。
            await new Promise((res) => setTimeout(res, 500));
          }

          // 合成后重新查询服务端道具数，不能根据本轮是否产生道具来推断。
          const latestTowerInfo = await tokenStore.sendMessageWithPromise(
            tokenId,
            "evotower_getinfo",
            {},
            5000,
          );
          const latestLotteryLeftCnt = Number(
            latestTowerInfo?.evoTower?.lotteryLeftCnt || 0,
          );
          if (latestLotteryLeftCnt <= 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 已无怪异塔道具可使用，结束处理`,
              type: "info",
            });
            break;
          }

          if (usedCount === 0 && mergeCount === 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 仍有 ${latestLotteryLeftCnt} 个道具，但当前无法使用且无物品可合成，停止以避免重复操作`,
              type: "warning",
            });
            break;
          }

          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 合成后仍有 ${latestLotteryLeftCnt} 个道具，继续使用并合成`,
            type: "info",
          });
          await wait(500);
        }

        if (settlementRound >= MAX_SETTLEMENT_ROUNDS && !shouldStop.value) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 已达到安全轮次上限，停止怪异塔道具合成`,
            type: "warning",
          });
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 怪异塔道具合成完成：使用 ${totalUsedCount} 个，合成 ${totalMergeCount} 次 ===`,
          type: "success",
        });

      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 怪异塔道具合成失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量怪异塔道具合成结束");
  };

  // 兼容旧定时任务和模板；新界面只展示合并后的入口。
  const batchMergeItems = batchWeirdTowerItemMerge;

  // 周年系列（咸来入境/祝福）活动编号：周期周五日期前缀 + 序号
  const ANNI_WARORDER_SUFFIX = 9; // 咸来入境任务
  const ANNI_PHOTO_SUFFIX = 8; // 胶卷/出片
  const ANNI_SHOP_SUFFIX = 6; // 周年商店
  const ANNI_RECHARGE_SUFFIX = 7; // 累计充值

  // 最近一次成功读取的咸来入境活动号（会话内缓存：活动没结束就一直复用，结束后回探换新）
  let cachedAnniversaryAct = null;

  /**
   * 周年活动可能跨周期：getTowerActId() 只返回“本周五”的周期号，
   * 活动在上一期还没结束时会拿不到（服务器 200020）。
   * 这里按最近 4 个周五倒序回探，取第一个能读到任务表的周期。
   */
  const buildCyclePrefixes = (weeks = 4) => {
    const prefixes = [];
    const now = new Date();
    for (let i = 0; i < weeks; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() - i * 7);
      const diff = (d.getDay() - 5 + 7) % 7; // 回退到该周周五
      d.setDate(d.getDate() - diff);
      const prefix = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      if (!prefixes.includes(prefix)) prefixes.push(prefix);
    }
    const towerPrefix = String(Math.floor(Number(getTowerActId()) / 10));
    if (!prefixes.includes(towerPrefix)) prefixes.unshift(towerPrefix);
    return prefixes;
  };

  /**
   * 探测咸来入境活动（activity_warorderget 成功即视为该期在用）。
   * 顺序：先试上次成功的活动号（同一期内直接命中，省请求）；
   * 失效（活动结束/换期）后，从最近一个周五往前回探，第一个能读到任务表的就是当前活动。
   * 返回 { prefix, warActId, info } 或 null。
   */
  const discoverAnniversaryAct = async (send) => {
    const readInfo = async (warActId) => {
      const res = await send("activity_warorderget", { actId: warActId }, 6000);
      return (
        res?.activity?.warOrderActivityInfo?.[warActId] ??
        res?.activity?.warOrderActivityInfo?.[String(warActId)] ??
        null
      );
    };

    // 1) 上次成功的活动号优先（活动没结束时一直是同一个 actId）
    if (cachedAnniversaryAct) {
      const { prefix, warActId } = cachedAnniversaryAct;
      try {
        const info = await readInfo(warActId);
        if (info) return { prefix, warActId, info };
      } catch (_) {
        // 活动已结束/换期，继续回探
      }
    }

    // 2) 从最新周期往前回探（新活动优先，旧活动仍在进行时向后兜底）
    for (const prefix of buildCyclePrefixes()) {
      const warActId = Number(prefix) * 10 + ANNI_WARORDER_SUFFIX;
      try {
        const info = await readInfo(warActId);
        if (info) {
          cachedAnniversaryAct = { prefix, warActId };
          return { prefix, warActId, info };
        }
      } catch (_) {
        // 该周期没有此活动（服务器会拒），继续探上一期
      }
    }
    cachedAnniversaryAct = null;
    return null;
  };

  /**
   * 周年祝福及领取（2026-10 抓包）：
   * 协议 celebrate_getcelebrateinfo / celebrate_sign / celebrate_claimfullserver {idList}
   *      / celebrate_claimpersonal {idList} / celebrate_share {id}
   * 进度奖励 id 1~3 = 60万/120万/180万全服进度；庆典任务（累计祝福N次）双份奖励 = 普通领取 + 分享。
   * 周年商店免费 = activity_commonbuygoods {goodsId: 活动ID*10+1}，活动ID=周期周五日期前缀+序号。
   */
  const anniversaryWish = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const extractCelebrateInfo = (res) => res?.celebrateInfoResp ?? res;
    const log = (tokenName, text, type = "info") =>
      addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} ${text}`, type });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        log(token.name, "=== 开始周年祝福及领取 ===");

        await ensureConnection(tokenId);
        const send = (cmd, params, timeout = 5000) =>
          tokenStore.sendMessageWithPromise(tokenId, cmd, params, timeout);

        // 1) 点生日祝福（每日一次；今日已签服务器会拒绝，属正常业务语义）
        const now = new Date();
        const todayKey = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
        let info = extractCelebrateInfo(
          await send("celebrate_getcelebrateinfo", {}),
        );
        const signedMap = info?.signCelebrate?.personalSignMap || {};
        if (signedMap[todayKey] || signedMap[Number(todayKey)]) {
          log(token.name, "今日已送过生日祝福，跳过点祝福");
        } else {
          try {
            const signRes = extractCelebrateInfo(await send("celebrate_sign", {}));
            const totalCnt = Number(signRes?.fullServerSignCnt);
            log(
              token.name,
              `生日祝福已送出${Number.isFinite(totalCnt) ? `（全服累计 ${totalCnt} 次）` : ""}`,
              "success",
            );
          } catch (_) {
            log(token.name, "点生日祝福失败（可能今日已签过）", "warning");
          }
        }

        // 刷新最新进度
        info = extractCelebrateInfo(await send("celebrate_getcelebrateinfo", {}));
        const signCelebrate = info?.signCelebrate || {};
        const fullServerClaimed = signCelebrate.fullServerClaimMap || {};

        // 2) 领取祝福进度奖励（从低到高逐档领：已领的按 fullServerClaimMap 跳过，
        //    某档未达标说明后续档位必然也未达标 → 直接停止，不再继续请求）
        for (let id = 1; id <= 50; id++) {
          if (shouldStop.value) break;
          if (fullServerClaimed[id] || fullServerClaimed[String(id)]) continue;
          try {
            await send("celebrate_claimfullserver", { idList: [id] });
            log(token.name, `领取全服祝福进度奖励 第${id}档 成功`, "success");
            await new Promise((r) => setTimeout(r, 300));
          } catch (_) {
            // 该档未达标（或本期无此档），后续档位必然也未达标，停止领取
            break;
          }
        }

        // 3) 庆典任务（累计祝福N次）双份奖励：普通领取 + 分享领取。
        //    同样从低到高：未持有的档位（claimCnt/领取时间均为空）领取失败即说明未达标，直接停止。
        const personalClaimMap = signCelebrate.personalClaimMap || {};
        for (let id = 1; id <= 9; id++) {
          if (shouldStop.value) break;
          const state = personalClaimMap[id] || personalClaimMap[String(id)] || {};
          const alreadyClaimedCnt = Number(state.claimCnt || 0);
          if (alreadyClaimedCnt >= 2) continue; // 双份奖励已领完

          let claimedOnce = false;
          try {
            await send("celebrate_claimpersonal", { idList: [id] });
            claimedOnce = true;
            log(token.name, `领取庆典任务奖励 第${id}项 成功`, "success");
          } catch (_) {
            // 未达标或今日已领过
          }
          const touched = alreadyClaimedCnt > 0 || Number(state.signClaimTime || 0) > 0;
          if (!claimedOnce && !touched) {
            // 该档从未领取且领取失败 = 未达标 → 后续档位必然也未达标，停止
            break;
          }

          try {
            await send("celebrate_share", { id });
            log(token.name, `领取庆典任务分享奖励 第${id}项 成功`, "success");
          } catch (_) {
            // 无分享奖励/已领，静默
          }
          await new Promise((r) => setTimeout(r, 250));
        }

        // 4) 周年商店免费福袋（只有 1 个）：活动ID = 周期日期前缀 + 商店序号，免费货号 = 活动ID*10+1。
        //    本期商店 = 2610166 → goodsId 26101661。以后换期只改这里的商店序号。
        const actPrefix = Math.floor(Number(getTowerActId()) / 10);
        const ANNIV_SHOP_SUFFIX = 6;
        const annivShopActId = actPrefix * 10 + ANNIV_SHOP_SUFFIX;
        const freeGoodsId = annivShopActId * 10 + 1;
        try {
          await send("activity_commonbuygoods", { goodsId: freeGoodsId });
          log(token.name, `领取周年商店免费福袋（活动${annivShopActId}）成功`, "success");
        } catch (_) {
          // 今日已领或无免费项，静默
        }

        // 5) 累计充值免费奖励：common_claimtotalreward {activityId, configId}
        //    累计充值活动 = 日期前缀 + 序号 7（本期 2610167），configId = 活动ID*100 + 档位序号。
        //    从低档往上领：已领的按 activity_get 的 record 跳过，未达标即停（后续档位必然也未达标）。
        const RECHARGE_ACT_SUFFIX = 7;
        const rechargeActId = actPrefix * 10 + RECHARGE_ACT_SUFFIX;
        let rechargeRecord = {};
        try {
          const activityRes = await send("activity_get", {}, 10000);
          const activityBody = activityRes?.activity ?? activityRes?.body?.activity ?? activityRes;
          rechargeRecord =
            activityBody?.commonActivityInfo?.[rechargeActId]?.record ??
            activityBody?.commonActivityInfo?.[String(rechargeActId)]?.record ??
            {};
        } catch (_) {
          // 活动总览读取失败时仍可尝试领取（已领会由服务器拒绝）
        }
        for (let tier = 1; tier <= 20; tier++) {
          if (shouldStop.value) break;
          const configId = rechargeActId * 100 + tier;
          if (rechargeRecord[configId] || rechargeRecord[String(configId)]) continue;
          try {
            await send("common_claimtotalreward", { activityId: rechargeActId, configId });
            log(token.name, `领取累计充值第${tier}档免费奖励 成功`, "success");
            await new Promise((r) => setTimeout(r, 300));
          } catch (_) {
            // 该档未达标（或本期无此档），后续档位必然也未达标，停止
            break;
          }
        }

        // 汇总
        const finalInfo = extractCelebrateInfo(
          await send("celebrate_getcelebrateinfo", {}),
        );
        log(
          token.name,
          `周年祝福及领取完成（全服累计祝福 ${Number(finalInfo?.fullServerSignCnt) || "?"} 次）`,
          "success",
        );

        tokenStatus.value[tokenId] = "completed";
        log(token.name, "=== 周年祝福及领取结束 ===", "success");
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        log(token.name, `周年祝福及领取失败: ${error.message}`, "error");
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        log(token.name, "断开连接");
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("周年祝福及领取结束");
  };

  /**
   * 周年任务领取（2026-10-17 抓包）：
   * 1) 周年任务（胶卷任务，actId = 日期前缀+9）：activity_warorderget {actId} 读进度
   *    （complete/taskClaimed），对进度 ≥1 且未领的任务逐个
   *    activity_warordertaskclaim {actId, missionId}；未达标的任务由服务器拒绝，
   *    记 warning 后继续下一项（任务之间相互独立，不适用"不达标即停"）。
   *    任务奖励主要是胶卷（本期道具 5290）。
   * 2) 放入胶卷 + 出片奖励（actId = 日期前缀+8）：
   *    activity_get 的 photoActivityInfo[actId] = {num, pieceId}（num=当前胶卷放入数，满 10 出片）；
   *    activity_photo {activityId, num: 本次放入数, pieceId} 放胶卷；
   *    满 10 后 activity_claimphotoreward {activityId, pieceId} 领出片奖励并翻到下一张；
   *    出片奖励若带连卡（role.linkCard，readNum=0）则顺手 linkcard_readcard 阅读。
   *    胶卷用完即停，不满一张的剩余格数留着（不硬凑）。
   */
  const anniversaryTasks = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const log = (tokenName, text, type = "info") =>
      addLog({ time: new Date().toLocaleTimeString(), message: `${tokenName} ${text}`, type });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const formatRewards = (rewards) =>
      (rewards || [])
        .map((it) =>
          Number(it.type) === 2
            ? `钻石×${it.value}`
            : `${it.itemId}×${it.value}`,
        )
        .join("，");

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        log(token.name, "=== 开始咸来入境任务领取 ===");

        await ensureConnection(tokenId);
        const send = (cmd, params, timeout = 8000) =>
          tokenStore.sendMessageWithPromise(tokenId, cmd, params, timeout);

        // 咸来入境活动可能在上一期（服务器 200020），自动回探最近几个周期
        const found = await discoverAnniversaryAct(send);
        if (!found) {
          log(token.name, "未找到咸来入境活动（最近 4 期都没有任务表），跳过", "warning");
          tokenStatus.value[tokenId] = "completed";
          return;
        }
        const warActId = found.warActId;
        const photoActId = Number(found.prefix) * 10 + ANNI_PHOTO_SUFFIX;
        log(token.name, `咸来入境活动：${found.prefix}（任务 ${warActId} / 出片 ${photoActId}）`);
        const FILM_ITEM_ID = 5290; // 胶卷
        const FILMS_PER_PIECE = 10; // 每张胶卷 10 格

        // ---- 1) 领取咸来入境任务奖励 ----
        let filmCount = 0;
        try {
          const orderInfo = found.info || {};
          const complete = orderInfo.complete || {};
          const taskClaimed = orderInfo.taskClaimed || {};
          const missionIds = Object.keys(complete)
            .map(Number)
            .filter((id) => Number.isFinite(id) && id > 0)
            .sort((a, b) => a - b);

          let claimedCount = 0;
          for (const missionId of missionIds) {
            if (shouldStop.value) break;
            if (taskClaimed[missionId] || taskClaimed[String(missionId)]) continue;
            if (Number(complete[missionId] || 0) < 1) continue; // 进度为 0 不发请求
            try {
              const claimRes = await send("activity_warordertaskclaim", {
                actId: warActId,
                missionId,
              });
              claimedCount++;
              const rewards = formatRewards(claimRes?.reward);
              log(
                token.name,
                `领取咸来入境任务 ${missionId} 成功${rewards ? `：${rewards}` : ""}`,
                "success",
              );
              const filmQty = (claimRes?.role?.items || {})[FILM_ITEM_ID]?.quantity;
              if (Number.isFinite(Number(filmQty))) filmCount = Number(filmQty);
              await sleep(300);
            } catch (_) {
              log(token.name, `咸来入境任务 ${missionId} 暂不可领（未达标或已领）`, "warning");
            }
          }
          log(token.name, `咸来入境任务领取完成：本次领取 ${claimedCount} 项`, claimedCount > 0 ? "success" : "info");
        } catch (error) {
          log(token.name, `读取咸来入境任务失败: ${error.message}`, "warning");
        }

        // ---- 2) 放入胶卷 + 领取出片奖励 ----
        try {
          if (!filmCount) {
            const roleRes = await send("role_getroleinfo", {});
            const roleInfo = roleRes?.roleInfo || roleRes?.role || roleRes || {};
            filmCount = Number(roleInfo?.items?.[FILM_ITEM_ID]?.quantity || 0);
          }

          if (!(filmCount > 0)) {
            log(token.name, "没有胶卷，跳过放入胶卷");
          } else {
            const activityRes = await send("activity_get", {}, 10000);
            const activityBody =
              activityRes?.activity ?? activityRes?.body?.activity ?? activityRes;
            const photoState =
              activityBody?.photoActivityInfo?.[photoActId] ??
              activityBody?.photoActivityInfo?.[String(photoActId)] ??
              {};
            let num = Number(photoState.num || 0);
            let pieceId = Number(photoState.pieceId || 1);
            log(
              token.name,
              `当前第 ${pieceId} 张胶卷 ${num}/${FILMS_PER_PIECE}，持有胶卷 ${filmCount} 张`,
            );

            while (!shouldStop.value && filmCount > 0) {
              const add = Math.min(filmCount, FILMS_PER_PIECE - num);
              if (add > 0) {
                const photoRes = await send("activity_photo", {
                  activityId: photoActId,
                  num: add,
                  pieceId,
                });
                const state =
                  photoRes?.activity?.photoActivityInfo?.[photoActId] ??
                  photoRes?.activity?.photoActivityInfo?.[String(photoActId)] ?? {};
                num = Number(state.num ?? num + add);
                pieceId = Number(state.pieceId ?? pieceId);
                const filmQty = (photoRes?.role?.items || {})[FILM_ITEM_ID];
                if (filmQty === undefined || filmQty === null) {
                  filmCount -= add;
                } else {
                  filmCount = Number(filmQty.quantity ?? filmQty) || 0;
                }
                log(
                  token.name,
                  `放入胶卷 ${add} 张（第 ${pieceId} 张进度 ${num}/${FILMS_PER_PIECE}，剩余 ${filmCount}）`,
                );
                await sleep(300);
              }

              if (num < FILMS_PER_PIECE) break; // 胶卷用完且不满一张，留着不硬凑

              try {
                const claimRes = await send("activity_claimphotoreward", {
                  activityId: photoActId,
                  pieceId,
                });
                const rewards = formatRewards(claimRes?.reward);
                log(
                  token.name,
                  `第 ${pieceId} 张出片奖励领取成功${rewards ? `：${rewards}` : ""}`,
                  "success",
                );
                // 出片奖励可能带连卡（linkCard），未读的顺手读掉
                const linkCards = claimRes?.role?.linkCard || {};
                for (const cardId of Object.keys(linkCards)) {
                  const card = linkCards[cardId] || {};
                  if (Number(card.readNum || 0) === 0) {
                    try {
                      await send("linkcard_readcard", {
                        cardId: Number(cardId),
                        readNum: 1,
                      });
                      log(token.name, `阅读连卡 ${cardId} 成功`);
                    } catch (_) {
                      // 读卡失败不阻断主流程
                    }
                  }
                }
                const state =
                  claimRes?.activity?.photoActivityInfo?.[photoActId] ??
                  claimRes?.activity?.photoActivityInfo?.[String(photoActId)] ?? {};
                num = Number(state.num ?? 0);
                pieceId = Number(state.pieceId ?? pieceId + 1);
                await sleep(300);
              } catch (error) {
                log(
                  token.name,
                  `第 ${pieceId} 张出片奖励领取失败: ${error.message}`,
                  "warning",
                );
                break;
              }
            }

            log(
              token.name,
              filmCount > 0
                ? `胶卷投放结束（剩余 ${filmCount} 张未用完）`
                : "胶卷已全部用完",
              "success",
            );
          }
        } catch (error) {
          log(token.name, `放入胶卷失败: ${error.message}`, "warning");
        }

        tokenStatus.value[tokenId] = "completed";
        log(token.name, "=== 咸来入境任务领取结束 ===", "success");
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        log(token.name, `咸来入境任务领取失败: ${error.message}`, "error");
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        log(token.name, "断开连接");
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("咸来入境任务领取结束");
  };

  return {
    climbTower,
    climbWeirdTower,
    skinChallenge,
    anniversaryWish,
    anniversaryTasks,
    batchUseItems,
    batchMergeItems,
    batchWeirdTowerItemMerge,
  };
}

/**
 * 批量使用道具
 * @param {Object} deps
 */
function batchUseItems(deps) {
  // logic to be implemented inside createTasksTower or moved here if refactored
  // But based on the file structure, I should add it inside createTasksTower
}
