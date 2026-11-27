import { claimApexTaskRewards } from "./apexTaskClaim.js";

/**
 * 逐鹿盐山助威（2026-11-09 / 2026-11-17 抓包）。
 *
 * 协议：
 *   apex_getroleinfo {}                     → apexRoleInfo {voteMap, voteItemCnt, taskClaimedMap, taskProgress}
 *   apex_taskclaim {confId}                 → {reward, apexRoleInfo{taskClaimedMap, voteItemCnt}}
 *   apex_getvotelist {groupId, idx, round}  → {apexVoteList [{teamId, name, cheerCnt, power, isOut, isWin}], last}
 *   apex_vote {teamId, round, voteCnt}      → {apexRoleInfo{voteMap, voteItemCnt, taskProgress}, newVoteCnt, reward}
 *
 * 关键结论：
 * - **当前轮次不能只看 voteMap**：2026-11-17 日志里 voteMap 只有 1~5，实际助威轮次是 7
 *   （客户端直接发 round:7 成功）。所以改为从 maxKey+1 起**逐轮向上升序探测**，
 *   以响应里的 `last:true`（服务器表示「没有更新的轮次」）判定当前轮次。
 * - groupId 客户端传的是 1（界面上「第1组」），旧版传 0 也能拿到列表；
 *   现在按 [1, 0, 2, 3] 依次试，锁定第一个能返回队伍的组号，避免组号写死。
 * - 助威目标取 cheerCnt 最大的队伍（票数第一），并列取左侧。
 * - voteCnt 支持一次投完所有道具（实测 195 个一次成功）。
 * - 领任务会发助威道具（confId 4 → 16001×5，confId 5 → 16001×10），
 *   必须「先领任务 → 读票数 → 投票 → 再领任务（7 = 本周助威1次）」。
 */

const VOTE_LIST_TIMEOUT = 10000;
const VOTE_TIMEOUT = 20000;
const ROLE_INFO_TIMEOUT = 20000;

const unwrap = (response) => response?.body ?? response;

/**
 * 助威道具（助威票）道具ID：apex_taskclaim 奖励发的是 itemId 16001。
 *
 * 2026-11-17 实测：领完任务 4（×5）+ 任务 5（×10）后 `apexRoleInfo.voteItemCnt = 15`，
 * 投出 15 个后归零——**活动计数才是权威来源**；而 `role.items` 里没有 16001 这条
 * （活动类道具不一定落到背包 map 里）。所以数量以 voteItemCnt 为准，
 * 背包只做交叉校验/诊断，读不到不再当作异常。
 */
const VOTE_ITEM_ID = 16001;

/** 从背包（role.items）里读指定道具数量；读不到背包返回 null，没有该道具返回 0 */
const countItemInBag = (bag, itemId) => {
  if (!bag) return null;
  if (Array.isArray(bag)) {
    const hit = bag.find(
      (it) => Number(it?.id ?? it?.itemId) === Number(itemId),
    );
    if (!hit) return 0;
    return toCount(hit.num ?? hit.count ?? hit.quantity);
  }
  if (typeof bag === "object") {
    const hit = bag[itemId] ?? bag[String(itemId)];
    if (hit == null) return 0;
    return toCount(
      typeof hit === "object" ? (hit.num ?? hit.count ?? hit.quantity) : hit,
    );
  }
  return null;
};

const pickBag = (data) =>
  data?.role?.items ??
  data?.roleInfo?.role?.items ??
  data?.roleInfo?.items ??
  data?.items ??
  null;

/** 拉一次背包，返回背包里助威道具的数量（读不到背包返回 null） */
const readBagVoteCount = async (send) => {
  try {
    const resp = await send("role_getroleinfo", {}, ROLE_INFO_TIMEOUT);
    const bag = pickBag(unwrap(resp));
    if (!bag) return null;
    return countItemInBag(bag, VOTE_ITEM_ID);
  } catch (error) {
    return null;
  }
};

export const getApexRoleInfo = (response) => {
  const data = unwrap(response);
  return data?.apexRoleInfo ?? null;
};

export const toCount = (value) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
};

/** 已助威轮次（voteMap 的 key）里的最大值，作为「当前轮次」的推断基准 */
export const getMaxVotedRound = (roleInfo) => {
  const keys = Object.keys(roleInfo?.voteMap || {})
    .map((key) => Number(key))
    .filter((key) => Number.isFinite(key) && key > 0);
  return keys.length ? Math.max(...keys) : 0;
};

/**
 * 从助威列表里挑票数最多的队伍。
 * 已淘汰/已出结果的队伍跳过（比赛结束不能再助威）。
 */
export const pickApexVoteTeam = (list) => {
  const teams = (Array.isArray(list) ? list : []).filter(
    (team) => team && team.teamId && !team.isOut && !team.isWin,
  );
  if (!teams.length) return null;
  return teams.reduce((best, team) =>
    toCount(team.cheerCnt) > toCount(best.cheerCnt) ? team : best,
  );
};

/** 组号候选：客户端实测用 1（界面上「第1组」），旧版用 0 也能取到列表 */
const VOTE_GROUP_IDS = Object.freeze([1, 0, 2, 3]);

const readVoteList = async (send, round, groupId) => {
  const resp = await send("apex_getvotelist", { groupId, idx: 0, round }, VOTE_LIST_TIMEOUT);
  const data = unwrap(resp);
  return {
    list: Array.isArray(data?.apexVoteList) ? data.apexVoteList : [],
    // last=true 表示服务器没有更后面的轮次了 → 该轮即当前轮
    last: data?.last === true,
  };
};

/**
 * 找到当前可助威的赛段。
 *
 * 轮次判定（2026-11-17 修正）：voteMap 只记录「投过的轮次」，可能中间缺轮
 * （实测 voteMap 1~5 而当前轮是 7），所以**从 maxKey+1 起向上升序探测**，
 * 以响应 `last:true` 作为「已到最新轮」的判据：
 * - 遇到 last:true → 该轮就是当前轮，直接采用（无可助威队伍则返回 finished）；
 * - last:false 且本轮有可投队伍 → 先记作兜底候选，继续往后找 last；
 * - 列表为空 → 该轮还没有对阵，继续往后；
 * - 全部探测完都没有 last 标记（老格式）→ 用第一个可投候选兜底。
 *
 * 组号：按 [1,0,2,3] 试，锁定第一个能返回队伍的 groupId，后续轮次沿用。
 *
 * @returns {Promise<{round:number, team:Object|null, list:Array, groupId:number, last:boolean, finished?:boolean}|null>}
 */
export async function findApexVoteRound({ send, roleInfo, maxProbe = 8, emptyStreakLimit = 3, log = () => {} }) {
  const base = getMaxVotedRound(roleInfo);
  const start = base > 0 ? base + 1 : 1;
  const end = Math.max(start + maxProbe, 12);
  let groupId = null;
  let fallback = null;
  let emptyStreak = 0;

  for (let round = start; round <= end; round += 1) {
    const groups = groupId == null ? VOTE_GROUP_IDS : [groupId];
    let hit = null;
    for (const gid of groups) {
      let resp;
      try {
        resp = await readVoteList(send, round, gid);
      } catch (error) {
        log(`第 ${round} 轮（第 ${gid} 组）助威列表读取失败：${error.message}`, "warning");
        continue;
      }
      if (!resp.list.length) continue;
      groupId = gid;
      hit = resp;
      break;
    }
    if (!hit) {
      // 连续几轮都没有对阵 = 已经打到最新轮且本轮尚未开放，没必要继续空请求
      emptyStreak += 1;
      if (emptyStreak >= emptyStreakLimit) {
        log(`第 ${round} 轮起连续 ${emptyStreak} 轮没有对阵，停止探测（可能本轮已结束或尚未开放）`, "info");
        break;
      }
      continue;
    }
    emptyStreak = 0;

    const team = pickApexVoteTeam(hit.list);
    if (hit.last) {
      // 已到最新轮：有队伍就投，没队伍说明本轮已打完/待开赛
      return {
        round,
        team,
        list: hit.list,
        groupId,
        last: true,
        finished: !team,
      };
    }
    if (!team) {
      log(`第 ${round} 轮（第 ${groupId} 组）队伍均已出结果，继续探测下一轮`, "info");
    } else {
      // 没有 last 标记时的兜底：保留「最靠后」的可投轮次（升序探测，天然覆盖为最新）
      fallback = { round, team, list: hit.list, groupId, last: false };
    }
  }
  return fallback;
}

/**
 * 完整流程：领取任务奖励 → 读取助威道具 → 助威票数最多的队伍（道具全用完）→ 再领一次任务。
 *
 * 第二次领取是必需的：助威本身会完成「本周助威1次」这类任务，
 * 只有投完票后才变成可领取（2026-11-09 用户截图确认）。
 *
 * @param {Object} options
 * @param {(cmd: string, params: Object, timeout?: number) => Promise<any>} options.send
 * @param {(text: string, type?: string) => void} [options.log]
 * @param {() => boolean} [options.shouldStop]
 * @param {() => Promise<void>} [options.delay] 每次协议之间的间隔
 * @param {number} [options.maxVoteBatches] 单轮最多补投几次（防止服务器截断后死循环）
 * @returns {Promise<{claimed:number, voted:number, skipped:boolean}>}
 */
export async function runApexVote({
  send,
  log = () => {},
  shouldStop = () => false,
  delay = async () => {},
  maxVoteBatches = 5,
}) {
  const assertRunning = () => {
    if (shouldStop()) throw new Error("任务已停止");
  };
  assertRunning();

  // 1) 先领一轮任务奖励（活跃度等已达成、且能发放助威道具的任务）
  const beforeClaim = await claimApexTaskRewards({
    send,
    log,
    claimDelay: 400,
  });
  assertRunning();

  let voted = 0;
  let skipped = false;
  try {
    voted = await voteAllApexItems({ send, log, shouldStop, delay, maxVoteBatches });
  } catch (error) {
    // 助威失败也要把「已达成但未领」的任务补领掉，再把异常抛给上层判定账号状态
    if (!shouldStop()) {
      try {
        await claimApexTaskRewards({ send, log, claimDelay: 400 });
      } catch (claimError) {
        log(`助威异常后补领任务也失败：${claimError.message}`, "warning");
      }
    }
    throw error;
  }
  skipped = voted < 0;
  assertRunning();

  // 2) 助威后再领一轮：此时「本周助威1次」这类任务才真正可领取
  log("助威结束，复查是否有新达成的任务可以领取", "info");
  const afterClaim = await claimApexTaskRewards({
    send,
    log,
    claimDelay: 400,
  });

  return {
    claimed: beforeClaim.claimed + afterClaim.claimed,
    voted: Math.max(0, voted),
    skipped,
  };
}

/**
 * 读取助威道具并全部投给票数最多的队伍。
 * @returns {Promise<number>} 实际投出的道具数；-1 表示没有可助威的赛段
 */
async function voteAllApexItems({ send, log, shouldStop, delay, maxVoteBatches }) {
  const assertRunning = () => {
    if (shouldStop()) throw new Error("任务已停止");
  };
  assertRunning();

  // 读取最新状态（必须在领任务之后，票数才是最新的）
  let roleResp;
  try {
    roleResp = await send("apex_getroleinfo", {}, ROLE_INFO_TIMEOUT);
  } catch (error) {
    throw new Error(`读取逐鹿盐山状态失败：${error.message}`);
  }
  const roleInfo = getApexRoleInfo(roleResp);
  if (!roleInfo) throw new Error("逐鹿盐山状态缺失（活动可能未开启）");

  // 助威数量以「活动计数 voteItemCnt」为准（2026-11-17 实测：领任务后票数记在活动侧，
  // 投完归零，而背包 role.items 里没有 16001 条目——活动类道具不落背包）。背包只做交叉校验。
  const fromActivity = toCount(roleInfo.voteItemCnt);
  const fromBag = await readBagVoteCount(send);

  let remaining;
  if (fromActivity > 0) {
    remaining = fromBag != null && fromBag > 0 ? Math.min(fromBag, fromActivity) : fromActivity;
  } else {
    remaining = fromBag != null && fromBag > 0 ? fromBag : 0;
  }

  if (remaining <= 0) {
    log("助威道具为 0，无需助威", "info");
    return 0;
  }

  // 找到当前可助威的赛段，选票数最多的队伍
  const found = await findApexVoteRound({ send, roleInfo, log });
  if (!found) {
    log("未找到可助威的赛段（可能本轮未开启或已结束），助威跳过", "warning");
    return -1;
  }
  const { round, team, groupId } = found;
  if (!team) {
    log(
      `第 ${round} 轮（第${groupId}组）是当前轮，但没有可助威的队伍（对阵已结束或待开赛），助威跳过`,
      "warning",
    );
    return -1;
  }
  log(`目标队伍「${team.name || team.teamId}」，全投 ${remaining} 个道具`, "info");

  let voted = 0;
  let pending = remaining; // 待投数量，始终等于「当前实际持有」
  let left = remaining;
  // 全部投出；若服务器单次有上限导致没投完，继续按剩余实际数量补投
  for (let batch = 1; batch <= maxVoteBatches && pending > 0; batch += 1) {
    assertRunning();
    let resp;
    try {
      resp = await send(
        "apex_vote",
        { teamId: team.teamId, round, voteCnt: pending },
        VOTE_TIMEOUT,
      );
    } catch (error) {
      if (batch >= maxVoteBatches) throw new Error(`助威失败：${error.message}`);
      // 数量对不上（背包与活动计数不一致 / 道具ID变动）：重新读实际持有再降量重试
      const recheck = await readBagVoteCount(send);
      const next =
        recheck != null && recheck > 0 && recheck < pending
          ? recheck
          : Math.floor(pending / 2);
      if (next <= 0 || next >= pending) {
        throw new Error(`助威失败：${error.message}`);
      }
      log(
        `助威 ${pending} 个被拒绝（${error.message}），按实际持有 ${next} 个重试`,
        "warning",
      );
      pending = next;
      await delay();
      continue;
    }

    const after = getApexRoleInfo(resp);
    // 剩余：活动计数优先；取不到时再看响应里的背包（resp 通常带 role.items）
    const bagLeft = countItemInBag(pickBag(unwrap(resp)), VOTE_ITEM_ID);
    const leftRaw = after?.voteItemCnt;
    let nextLeft = leftRaw != null ? toCount(leftRaw) : (bagLeft ?? 0);
    if (nextLeft <= 0 && bagLeft != null && bagLeft > 0) nextLeft = bagLeft;
    const consumed = Math.max(0, pending - nextLeft);
    // 票数展示：服务器返回的 newVoteCnt 若已包含本次票数就用它，否则按投前票数累加
    const beforeVotes = toCount(team.cheerCnt);
    const reportedVotes = toCount(after?.newVoteCnt);
    const totalVotes = reportedVotes > beforeVotes ? reportedVotes : beforeVotes + consumed;

    if (consumed === 0) {
      // 服务器没吃下这个数量：降量再试，避免死循环
      if (pending <= 1) {
        left = pending;
        break;
      }
      const half = Math.floor(pending / 2);
      log(`服务器未消耗道具，降为 ${half} 个重试`, "warning");
      pending = half;
      left = nextLeft;
      await delay();
      continue;
    }

    voted += consumed;
    log(
      `第 ${round} 轮向「${team.name || team.teamId}」投出 ${consumed} 个，该队票数变为 ${totalVotes}`,
      "success",
    );
    pending = nextLeft;
    left = nextLeft;
    if (pending > 0) {
      log(`仍有 ${pending} 个道具未投出，继续补投`, "warning");
      await delay();
    }
  }

  remaining = left;
  if (remaining <= 0) {
    // 收尾复核：活动计数可能滞后，直接再查一次背包里到底还剩多少助威道具
    const bagAfter = await readBagVoteCount(send);
    if (bagAfter != null && bagAfter > 0) {
      remaining = bagAfter;
      log(
        `助威后背包仍有 ${bagAfter} 个助威道具（活动计数为 0），未投出`,
        "warning",
      );
    }
  }
  if (remaining > 0) {
    log(`助威后仍剩余 ${remaining} 个道具（服务器单次有上限），已停止`, "warning");
  } else {
    log("助威道具已全部用完", "success");
  }
  return voted;
}
