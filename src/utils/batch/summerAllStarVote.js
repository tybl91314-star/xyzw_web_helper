const NO_VOTE_ITEM_ERROR = /11900051/;

const unwrap = (response) => response?.body ?? response;

function getRoleItems(response) {
  const items = unwrap(response)?.role?.items;
  if (!items || typeof items !== "object") {
    throw new Error("角色背包数据缺失，无法核对全明星投票券");
  }
  return items;
}

function getQuantity(items, itemId) {
  const item = items?.[itemId] ?? items?.[String(itemId)];
  const quantity = Number(item?.quantity ?? item?.count ?? 0);
  return Number.isFinite(quantity) ? Math.max(0, quantity) : 0;
}

export function findConsumedVoteItem(beforeResponse, afterResponse) {
  const before = getRoleItems(beforeResponse);
  const after = getRoleItems(afterResponse);
  const candidates = Object.keys(before).filter((itemId) =>
    getQuantity(before, itemId) - getQuantity(after, itemId) === 1,
  );
  if (candidates.length !== 1) {
    throw new Error(
      candidates.length === 0
        ? "投票已成功，但未识别到消耗的投票券"
        : `投票已成功，但检测到多个可能的投票券：${candidates.join("、")}`,
    );
  }
  return {
    itemId: candidates[0],
    remaining: getQuantity(after, candidates[0]),
  };
}

export function getFirstAllStarCandidate(response) {
  const list = unwrap(response)?.roleActVoteInfoList;
  if (!Array.isArray(list)) throw new Error("全明星候选人列表响应格式异常");
  const candidate = list.find((item) => Number(item?.roleId) > 0);
  if (!candidate) throw new Error("当前没有可投票的全明星候选人");
  return candidate;
}

export function isNoVoteItemError(error) {
  return NO_VOTE_ITEM_ERROR.test(String(error?.message ?? error));
}

export async function runSummerAllStarVote({
  send,
  shouldStop = () => false,
  delay = async () => {},
  maxPerRequest = 100,
  onProgress = () => {},
}) {
  if (typeof send !== "function") throw new Error("投票发送器不可用");
  if (!Number.isInteger(maxPerRequest) || maxPerRequest <= 0) {
    throw new Error("单次投票上限配置无效");
  }

  const assertRunning = () => {
    if (shouldStop()) throw new Error("任务已停止");
  };
  assertRunning();

  // 游戏打开全明星页面时会先初始化投票数据，再读取三名全服候选人。
  const beforeRole = await send("role_getroleinfo", {});
  await send("activitysummer_getvoteinfo", {});
  const candidate = getFirstAllStarCandidate(await send(
    "activitysummer_getvoteshowuserlist",
    { searchType: 0, randomNum: 3 },
  ));
  const targetId = candidate.roleId;

  // 先投1票，再根据背包前后唯一减少1个的道具识别本期投票券。
  // 这样活动换期、道具ID变化时不需要修改程序。
  try {
    await send("activitysummer_usevoteitem", { useNum: 1, targetId });
  } catch (error) {
    if (isNoVoteItemError(error)) {
      return { targetId, targetName: candidate.name || String(targetId), total: 0, batches: [] };
    }
    throw error;
  }
  let total = 1;
  const batches = [1];
  onProgress({ targetId, count: 1, total });
  await delay();

  const afterProbeRole = await send("role_getroleinfo", {});
  const detected = findConsumedVoteItem(beforeRole, afterProbeRole);
  let remaining = detected.remaining;
  let guard = 0;

  while (remaining > 0) {
    assertRunning();
    if (++guard > 10000) throw new Error("投票次数异常，已停止以避免死循环");
    const count = Math.min(maxPerRequest, remaining);
    await send("activitysummer_usevoteitem", { useNum: count, targetId });
    total += count;
    remaining -= count;
    batches.push(count);
    onProgress({ targetId, count, total, remaining });
    if (remaining > 0) await delay();
  }

  // 以服务器背包作最终确认；不能仅按本地扣减就宣称全部投完。
  const finalRole = await send("role_getroleinfo", {});
  const serverRemaining = getQuantity(getRoleItems(finalRole), detected.itemId);
  if (serverRemaining !== 0) {
    throw new Error(`投票后服务器仍显示剩余 ${serverRemaining} 票`);
  }

  return {
    targetId,
    targetName: candidate.name || String(targetId),
    itemId: detected.itemId,
    total,
    batches,
  };
}
