import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildClubTeamSetParams,
  buildCampMemberAttackStats,
  buildCampSuccessfulAttackReports,
  buildCampTargetDefenseStats,
  extractCampAccountMeta,
  getCurrentAttackProgress,
  getCampReportScoreSummary,
  getCampRemainingQuota,
  getClaimableCampTaskIds,
  getMemberDifficultyState,
  getUnclaimedCampTalentLevels,
  groupCampAccounts,
  identityForNode,
  listOwnCampTargets,
  listOpponentTargets,
  normalizeRegionPriority,
  runCampAttackForAccount,
  runCampAirdropAttackForAccount,
  runCampBonfireLottery,
  runCampMemberAttackStats,
  runCampReputationAndTasks,
  simulateCampTarget,
  shouldReserveCampAttemptsForAirdrop,
} from "../src/utils/batch/clubWarCamp.js";

test("成员攻打统计只计算今天并去重，未挑战成员补零后按剩余成功次数排序", () => {
  const now = new Date(2026, 8, 2, 12, 0, 0);
  const today = Math.floor(new Date(2026, 8, 2, 8, 0, 0).getTime() / 1000);
  const yesterday = Math.floor(new Date(2026, 8, 1, 20, 0, 0).getTime() / 1000);
  const stats = buildCampMemberAttackStats({
    now,
    members: {
      1: { roleId: 101, name: "甲" },
      2: { roleId: 102, name: "乙" },
      3: { roleId: 103, name: "丙" },
    },
    records: [
      { roleId: 101, isWin: false, created: today, recordName: "win-1" },
      { roleId: 101, isWin: false, created: today, recordName: "win-1" },
      { roleId: 101, isWin: true, created: today + 1, recordName: "loss-1" },
      { roleId: 102, isWin: true, created: today + 2, recordName: "loss-2" },
      { roleId: 102, isWin: false, created: yesterday, recordName: "old" },
    ],
  });
  assert.deepEqual(stats, [
    { roleId: 103, name: "丙", headImg: "", attacks: 0, successes: 0, failures: 0, remainingSuccesses: 3 },
    { roleId: 102, name: "乙", headImg: "", attacks: 1, successes: 0, failures: 1, remainingSuccesses: 3 },
    { roleId: 101, name: "甲", headImg: "", attacks: 2, successes: 1, failures: 1, remainingSuccesses: 2 },
  ]);
});

test("剩余可成功次数同时受3次成功上限和10次攻打上限约束", () => {
  const now = new Date(2026, 8, 2, 12, 0, 0);
  const created = Math.floor(now.getTime() / 1000);
  const makeRecords = (roleId, count) => Array.from({ length: count }, (_, index) => ({
    roleId,
    isWin: index === 0 ? false : true,
    created: created + index,
    recordName: `${roleId}-${index}`,
  }));
  const stats = buildCampMemberAttackStats({
    now,
    members: {
      1: { roleId: 104, name: "九次" },
      2: { roleId: 105, name: "十次" },
    },
    records: [...makeRecords(104, 9), ...makeRecords(105, 10)],
  });
  assert.equal(stats.find((item) => item.roleId === 104).remainingSuccesses, 1);
  assert.equal(stats.find((item) => item.roleId === 105).remainingSuccesses, 0);
});

test("成员攻打情况读取全部当前对手目标并输出完整俱乐部成员", async () => {
  const now = new Date(2026, 8, 2, 12, 0, 0);
  const created = Math.floor(now.getTime() / 1000);
  const calls = [];
  const logs = [];
  const result = await runCampMemberAttackStats({
    now,
    addLog: (message) => logs.push(message),
    send: async (cmd, params) => {
      calls.push({ cmd, params });
      if (cmd === "club_getinfo") return {
        club: {
          legionId: 88,
          name: "我方",
          score: 19,
          totalScore: 706,
          members: {
            1: { roleId: 101, name: "甲" },
            2: { roleId: 102, name: "乙" },
          },
          defenders: {
            1: { roleId: 101, name: "甲", challengeCnt: 2, failCnt: 1 },
            2: { roleId: 102, name: "乙", challengeCnt: 0, failCnt: 0 },
          },
          oppoMap: {
            3: { legionId: 99, name: "敌方", score: 389, totalScore: 1966, defenders: {
              1: { roleId: 201, name: "目标一" },
              2: { roleId: 202, name: "目标二", defeated: true },
            } },
          },
        },
      };
      if (cmd === "club_getdefenserecord" && params.targetId === 201) {
        return { records: [{ roleId: 101, isWin: false, created, recordName: "a" }] };
      }
      if (cmd === "club_getdefenserecord" && params.targetId === 202) {
        return { records: [{ roleId: 102, isWin: true, created, recordName: "b" }] };
      }
      if (cmd === "club_getdefenserecord" && params.targetId === 101) {
        return { records: [{ roleId: 201, isWin: false, created, recordName: "c" }] };
      }
      if (cmd === "club_getdefenserecord" && params.targetId === 102) return { records: [] };
      if (cmd === "club_getgrouprank") return {
        rankList: [
          { legionId: 88, name: "我方", rank: 1, score: 706 },
          { legionId: 99, name: "敌方", rank: 2, score: 1966 },
        ],
        selfRank: { legionId: 88, rank: 1, score: 706 },
        oppoLegionId: 99,
      };
      throw new Error(`${cmd}:${JSON.stringify(params)}`);
    },
  });
  assert.deepEqual(calls, [
    { cmd: "club_getinfo", params: {} },
    { cmd: "club_getdefenserecord", params: { targetId: 201 } },
    { cmd: "club_getdefenserecord", params: { targetId: 202 } },
    { cmd: "club_getdefenserecord", params: { targetId: 101 } },
    { cmd: "club_getdefenserecord", params: { targetId: 102 } },
    { cmd: "club_getgrouprank", params: {} },
  ]);
  assert.equal(result.targetCount, 2);
  assert.equal(result.stats.length, 2);
  assert.equal(result.report.clubName, result.clubName);
  assert.equal(result.report.opponentMembers.length, 2);
  assert.equal(result.report.ownMembers.find((member) => member.roleId === 101).defenseWins, 0);
  assert.equal(result.report.ownMembers.find((member) => member.roleId === 101).defenseLosses, 1);
  assert.equal(result.report.opponentMembers.find((member) => member.roleId === 201).successes, 1);
  assert.deepEqual({
    ownTodayScore: result.report.ownTodayScore,
    opponentTodayScore: result.report.opponentTodayScore,
    ownWeekScore: result.report.ownWeekScore,
    opponentWeekScore: result.report.opponentWeekScore,
    ownAlive: result.report.ownAlive,
    opponentAlive: result.report.opponentAlive,
  }, {
    ownTodayScore: 19,
    opponentTodayScore: 389,
    ownWeekScore: 706,
    opponentWeekScore: 1966,
    ownAlive: 2,
    opponentAlive: 2,
  });
  assert.deepEqual(result.report.opponentMembers.map((member) => ({
    nodeId: member.nodeId,
    region: member.region,
    challengeCnt: member.challengeCnt,
    defenseWins: member.defenseWins,
    defenseLosses: member.defenseLosses,
  })), [
    { nodeId: 1, region: 1, challengeCnt: 1, defenseWins: 0, defenseLosses: 1 },
    { nodeId: 2, region: 1, challengeCnt: 1, defenseWins: 1, defenseLosses: 0 },
  ]);
  assert.ok(logs.some((line) => line.includes("甲：攻打 1 次，成功 1 次")));
  assert.ok(logs.some((line) => line.includes("乙：攻打 1 次，成功 0 次，失败 1 次")));
});

test("切磋Promise只接受真正的fight_startpvpresp业务响应", () => {
  const source = readFileSync(new URL("../src/utils/xyzwWebSocket.js", import.meta.url), "utf8");
  assert.match(source, /fight_startpvp:\s*"fight_startpvpresp"/);
  assert.match(source, /responseCmd\s*!==\s*expectedResponseCmd/);
});

test("篝火材料足够时反复抽奖直到不足一次", async () => {
  let material = 25;
  const calls = [];
  const result = await runCampBonfireLottery({
    send: async (cmd, params) => {
      calls.push({ cmd, params });
      if (cmd === "club_getinfo") return { siege: { boxId: 1 } };
      if (cmd === "role_getroleinfo") {
        return { role: { items: { 41004: { quantity: material } } } };
      }
      if (cmd === "club_draw") {
        material -= 10;
        return {};
      }
      throw new Error(cmd);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, { draws: 2, remainingMaterial: 5 });
  assert.equal(calls.filter(({ cmd }) => cmd === "club_draw").length, 2);
  assert.ok(calls.filter(({ cmd }) => cmd === "club_getinfo").length >= 3);
});

test("篝火材料不足时安静完成且不发送抽奖请求", async () => {
  const calls = [];
  const result = await runCampBonfireLottery({
    send: async (cmd) => {
      calls.push(cmd);
      if (cmd === "club_getinfo") return { siege: { boxId: 1 } };
      if (cmd === "role_getroleinfo") {
        return { role: { items: { 41004: { quantity: 9 } } } };
      }
      throw new Error(cmd);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, { draws: 0, remainingMaterial: 9 });
  assert.deepEqual(calls, ["club_getinfo", "role_getroleinfo"]);
});

test("空投按服务器实际次数连续攻打，到3次成功后停止", async () => {
  let attackCnt = 6;
  let aSuccessCnt = 1;
  const calls = [];
  const result = await runCampAirdropAttackForAccount({
    roleId: 300,
    send: async (cmd, params) => {
      calls.push({ cmd, params });
      if (cmd === "club_getinfo") {
        return { siege: { attackMap: { 300: { attackCnt, aSuccessCnt } } } };
      }
      if (cmd === "role_getroleinfo") {
        return { role: { lordWeaponId: 9, petData: { petUId: "p" }, battleTeam: { 0: { heroId: 101 } } } };
      }
      if (cmd === "club_attackmonster") {
        attackCnt++;
        aSuccessCnt++;
        return { siege: { attackMap: { 300: { attackCnt, aSuccessCnt } } } };
      }
      throw new Error(cmd);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 2, successes: 2 });
  assert.equal(calls.filter((call) => call.cmd === "club_attackmonster").length, 2);
  assert.deepEqual(calls.find((call) => call.cmd === "club_attackmonster")?.params, {
    useItem: false,
    teamSetParams: { lordWeaponId: 9, petUId: "p", battleTeam: { 0: 101 } },
  });
});

test("空投已达到3次成功时直接算完成且不发送攻打请求", async () => {
  const calls = [];
  const result = await runCampAirdropAttackForAccount({
    send: async (cmd) => {
      calls.push(cmd);
      if (cmd === "club_getinfo") {
        return { siege: { attackMap: {
          300: { attackCnt: 3, aSuccessCnt: 3 },
          999: { attackCnt: 8, aSuccessCnt: 3 },
        } } };
      }
      if (cmd === "role_getroleinfo") return { role: { roleId: 300 } };
      throw new Error(cmd);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 0, successes: 0 });
  assert.deepEqual(calls, ["role_getroleinfo", "club_getinfo"]);
});

test("空投次数未即时刷新时按真实战斗结果推进，避免误报次数未变化", async () => {
  const calls = [];
  const results = [true, false, true, true];
  const result = await runCampAirdropAttackForAccount({
    roleId: 300,
    send: async (cmd) => {
      calls.push(cmd);
      if (cmd === "club_getinfo") {
        return { siege: { attackMap: { 300: { attackCnt: 0, aSuccessCnt: 0 } } } };
      }
      if (cmd === "role_getroleinfo") {
        return { role: { roleId: 300, battleTeam: { 0: { heroId: 101 } } } };
      }
      if (cmd === "club_attackmonster") {
        return { battleData: { result: { isWin: results.shift() } } };
      }
      throw new Error(cmd);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 4, successes: 3 });
  assert.equal(calls.filter((cmd) => cmd === "club_attackmonster").length, 4);
  assert.equal(calls.filter((cmd) => cmd === "club_getinfo").length, 5);
});

test("空投连续请求遇到13000090时等待后重试", async () => {
  let attackRequests = 0;
  let attackCnt = 0;
  let successCnt = 0;
  const waits = [];
  const result = await runCampAirdropAttackForAccount({
    roleId: 300,
    send: async (cmd) => {
      if (cmd === "club_getinfo") {
        return { siege: { attackMap: { 300: {
          attackCnt,
          aSuccessCnt: successCnt,
        } } } };
      }
      if (cmd === "role_getroleinfo") {
        return { role: { roleId: 300, battleTeam: { 0: { heroId: 101 } } } };
      }
      if (cmd === "club_attackmonster") {
        attackRequests++;
        if (attackRequests === 2) throw new Error("服务器错误：13000090 - 未知错误");
        attackCnt++;
        successCnt++;
        return { battleData: { result: { isWin: true } } };
      }
      throw new Error(cmd);
    },
    addLog: () => {},
    delay: async (ms) => { if (ms) waits.push(ms); },
  });
  assert.deepEqual(result, { performed: 3, successes: 3 });
  assert.equal(attackRequests, 4);
  assert.deepEqual(waits, [2000]);
});

test("按真实挑战和防守失败次数计算普通、困难、炼狱", () => {
  assert.deepEqual(getMemberDifficultyState({ challengeCnt: 0, failCnt: 0 }), { difficulty: 1, remainingHp: 3 });
  assert.deepEqual(getMemberDifficultyState({ challengeCnt: 3, failCnt: 0 }), { difficulty: 2, remainingHp: 1 });
  assert.deepEqual(getMemberDifficultyState({ challengeCnt: 6, failCnt: 2 }), { difficulty: 3, remainingHp: 1 });
  assert.deepEqual(getMemberDifficultyState({ defeated: true }), { difficulty: 3, remainingHp: 0 });
});

test("目标难度只聚合今天该目标被挑战成功次数", () => {
  const now = new Date(2026, 8, 3, 12, 0, 0);
  const today = Math.floor(new Date(2026, 8, 3, 8, 0, 0).getTime() / 1000);
  const yesterday = Math.floor(new Date(2026, 8, 2, 8, 0, 0).getTime() / 1000);
  const totals = buildCampTargetDefenseStats({ now, records: [
    { targetId: 201, roleId: 1, isWin: false, created: today, recordName: "a" },
    { targetId: 201, roleId: 2, isWin: false, created: today + 1, recordName: "b" },
    { targetId: 201, roleId: 3, isWin: true, created: today + 2, recordName: "c" },
    { targetId: 201, roleId: 4, isWin: false, created: yesterday, recordName: "old" },
  ] });
  assert.deepEqual(totals.get(201), { challengeCnt: 3, failCnt: 1 });
  assert.deepEqual(getMemberDifficultyState(totals.get(201)), { difficulty: 1, remainingHp: 1 });
});

test("成功战报按目标身份及成功发生时的难度聚合", () => {
  const now = new Date(2026, 8, 3, 12, 0, 0);
  const created = Math.floor(new Date(2026, 8, 3, 8, 0, 0).getTime() / 1000);
  const records = [
    { targetId: 201, roleId: 1, isWin: false, created, recordName: "a1" },
    { targetId: 201, roleId: 2, isWin: false, created: created + 1, recordName: "a2" },
    { targetId: 201, roleId: 3, isWin: false, created: created + 2, recordName: "a3" },
    { targetId: 201, roleId: 1, isWin: false, created: created + 3, recordName: "a4" },
    { targetId: 201, roleId: 1, isWin: false, created: created + 4, recordName: "a5" },
    { targetId: 202, roleId: 1, isWin: false, created: created + 5, recordName: "b1" },
    { targetId: 202, roleId: 1, isWin: true, created: created + 6, recordName: "b2" },
  ];
  const reports = buildCampSuccessfulAttackReports({ now, records, targets: [
    { nodeId: 3, member: { roleId: 201 } },
    { nodeId: 2, member: { roleId: 202 } },
  ] });
  assert.equal(reports.get(1), "金普通*1，金困难*1，金炼狱*1，银普通*1");
  assert.equal(reports.get(2), "金普通*1");
  assert.equal(reports.get(3), "金普通*1");
});

test("区域优先级去重并补齐未填写区域", () => {
  assert.deepEqual(normalizeRegionPriority("331"), [3, 1, 2]);
  assert.deepEqual(normalizeRegionPriority("21"), [2, 1, 3]);
});

test("每个区域按固定内部格位区分统帅骁将先锋", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 8, 10].map(identityForNode), [3, 2, 1, 2, 3, 2, 3]);
  assert.equal(identityForNode(13), 1);
  assert.equal(identityForNode(24), 2);
  assert.equal(identityForNode(30), 3);
});

test("读取当天对手并按节点排序", () => {
  const club = { oppoMap: { 2: { defenders: { 3: { roleId: 3 }, 1: { roleId: 1 } } } } };
  assert.deepEqual(listOpponentTargets(club, new Date("2026-09-01T12:00:00+08:00")).map((item) => item.nodeId), [1, 3]);
});

test("从club_getinfo中识别我方营地布阵，不会误取敌方defenders", () => {
  const state = {
    club: {
      members: {
        1: { roleId: 101, name: "甲" },
        2: { roleId: 102, name: "乙" },
      },
      defenders: {
        2: { roleId: 102, name: "乙", challengeCnt: 1, failCnt: 1 },
        1: { roleId: 101, name: "甲", challengeCnt: 2, failCnt: 0 },
      },
      oppoMap: {
        3: { defenders: { 1: { roleId: 201, challengeCnt: 3, failCnt: 1 } } },
      },
    },
  };
  assert.deepEqual(listOwnCampTargets(state).map(({ nodeId, member }) =>
    [nodeId, member.roleId]), [[1, 101], [2, 102]]);
});

test("我方布阵优先使用signUpMap真实格位，不把club.members序号当格位", () => {
  const state = {
    club: {
      members: {
        1: { roleId: 101, name: "甲" },
        2: { roleId: 102, name: "乙" },
      },
      oppoMap: { 4: { defenders: { 1: { roleId: 201 } } } },
    },
    siege: { signUpMap: { 101: 30, 102: 3 } },
  };
  assert.deepEqual(listOwnCampTargets(state, new Date("2026-09-03T12:00:00+08:00"))
    .map(({ nodeId, member }) => [nodeId, member.roleId, member.name]), [
    [3, 102, "乙"],
    [30, 101, "甲"],
  ]);
});

test("正式服没有独立defenders时从club.members的固定格位恢复我方布阵", () => {
  const state = {
    club: {
      members: {
        1: { roleId: 101, name: "一号" },
        3: { roleId: 103, name: "三号" },
        21: { roleId: 121, name: "二十一号" },
      },
      oppoMap: { 4: { defenders: { 1: { roleId: 201 } } } },
    },
    siege: { signUpMap: {} },
  };
  assert.deepEqual(listOwnCampTargets(state, new Date("2026-09-03T12:00:00+08:00"))
    .map(({ nodeId, member }) => [nodeId, member.roleId]), [
    [1, 101],
    [3, 103],
    [21, 121],
  ]);
});

test("营地分数优先读取双方今日字段，并可从排行榜结构补全本周总分", () => {
  const now = new Date("2026-09-03T12:00:00+08:00");
  assert.deepEqual(getCampReportScoreSummary({
    club: {
      legionId: 88,
      name: "我方",
      todayScore: 19,
      oppoMap: {
        4: { legionId: 99, name: "敌方", dayScore: 389, defenders: {} },
      },
      rankList: [
        { legionId: 99, name: "敌方", score: 1966 },
        { legionId: 88, name: "我方", score: 706 },
      ],
    },
  }, now), {
    ownTodayScore: 19,
    opponentTodayScore: 389,
    ownWeekScore: 706,
    opponentWeekScore: 1966,
    ownRank: 2,
    opponentRank: 1,
  });
});

test("今日分数有独立字段时，普通score字段作为排行榜本周总分", () => {
  const now = new Date("2026-09-03T12:00:00+08:00");
  assert.deepEqual(getCampReportScoreSummary({
    club: {
      legionId: 88,
      todayScore: 19,
      score: 706,
      oppoMap: {
        4: { legionId: 99, todayScore: 389, score: 1966, defenders: {} },
      },
    },
  }, now), {
    ownTodayScore: 19,
    opponentTodayScore: 389,
    ownWeekScore: 706,
    opponentWeekScore: 1966,
    ownRank: null,
    opponentRank: null,
  });
});

test("独立营地排行榜按当前对手身份匹配本周总分而非写死名次", () => {
  const now = new Date("2026-09-03T12:00:00+08:00");
  const state = {
    club: {
      legionId: 88,
      name: "我方",
      dayScore: 551,
      weekScore: 1832,
      oppoMap: { 4: { legionId: 99, name: "沧·漠", dayScore: 446, defenders: {} } },
    },
    campRank: { rankList: [
      { rank: 1, legionId: 88, name: "我方", score: 1832 },
      { rank: 2, legionId: 99, name: "沧·漠", score: 1514 },
    ] },
  };
  assert.equal(getCampReportScoreSummary(state, now).opponentWeekScore, 1514);
  assert.equal(getCampReportScoreSummary(state, now).ownRank, 1);
  assert.equal(getCampReportScoreSummary(state, now).opponentRank, 2);
});

test("排行榜条目的俱乐部身份嵌套时仍能读取总分和实际名次", () => {
  const now = new Date("2026-09-03T12:00:00+08:00");
  const summary = getCampReportScoreSummary({
    club: {
      legionId: 88,
      name: "我方",
      dayScore: 551,
      weekScore: 1832,
      oppoMap: { 4: { legionId: 99, name: "沧·漠", dayScore: 446, defenders: {} } },
    },
    campRank: {
      list: [
        { legion: { legionId: 88, name: "我方" }, rankData: { score: 1832 } },
        { legion: { legionId: 99, name: "沧·漠" }, rankData: { score: 1514 } },
      ],
    },
  }, now);
  assert.equal(summary.opponentWeekScore, 1514);
  assert.equal(summary.opponentRank, 2);
});

test("按club_getgrouprank真实_rawData结构读取双方排名和敌方周分", () => {
  const now = new Date("2026-09-03T12:00:00+08:00");
  const summary = getCampReportScoreSummary({
    club: {
      legionId: 5143632,
      name: "小熊团✨一团",
      weekScore: 1887,
      oppoMap: { 4: { legionId: 3485205, name: "沧✨溟", dayScore: 460, defenders: {} } },
    },
    campGroupRank: {
      _rawData: {
        rankList: [
          { legionId: 5143632, name: "小熊团✨一团", rank: 1, score: 1887 },
          { legionId: 3485205, name: "沧✨溟", rank: 2, score: 1528 },
        ],
        selfRank: { legionId: 5143632, rank: 1, score: 1887 },
        oppoLegionId: 3485205,
      },
    },
  }, now);
  assert.equal(summary.ownRank, 1);
  assert.equal(summary.opponentRank, 2);
  assert.equal(summary.opponentWeekScore, 1528);
});

test("取最新一天的实际攻打进度", () => {
  const siege = { attackMap: { 100: { attackCnt: 2, aSuccessCnt: 1 }, 200: { attackCnt: 6, aSuccessCnt: 3 } } };
  assert.deepEqual(getCurrentAttackProgress(siege), { attackCnt: 6, aSuccessCnt: 3 });
});

test("攻打进度按今天日期读取，不会误取键值更大的旧记录", () => {
  const now = new Date(2026, 8, 3, 12, 0, 0);
  const yesterday = Math.floor(new Date(2026, 8, 2, 12, 0, 0).getTime() / 1000);
  const today = Math.floor(now.getTime() / 1000);
  assert.deepEqual(getCurrentAttackProgress({ attackMap: {
    [yesterday + 999999]: { attackCnt: 10, aSuccessCnt: 3, created: yesterday },
    [today]: { attackCnt: 1, aSuccessCnt: 0, created: today },
  } }, now), { attackCnt: 1, aSuccessCnt: 0 });
});

test("攻打进度识别协议真实的YYMMDD日期键且不把它当角色ID", () => {
  const now = new Date(2026, 8, 3, 16, 0, 0);
  assert.deepEqual(getCurrentAttackProgress({ attackMap: {
    260902: { attackCnt: 8, aSuccessCnt: 3 },
    260903: { attackCnt: 6, aSuccessCnt: 3 },
  } }, now, 168246643), { attackCnt: 6, aSuccessCnt: 3 });
});

test("日期映射没有今天记录时严格按未攻打处理，不回退到昨天", () => {
  const now = new Date(2026, 8, 3, 16, 20, 0);
  assert.deepEqual(getCurrentAttackProgress({ attackMap: {
    260901: { attackCnt: 7, aSuccessCnt: 2 },
    260902: { attackCnt: 10, aSuccessCnt: 3 },
  } }, now, 168246644), { attackCnt: 0, aSuccessCnt: 0 });
});

test("按星期保存的攻打记录缺少当天键时视为今天尚未攻打", () => {
  const thursday = new Date(2026, 8, 3, 12, 0, 0);
  assert.equal(thursday.getDay(), 4);
  assert.deepEqual(getCurrentAttackProgress({ attackMap: {
    2: { attackCnt: 5, aSuccessCnt: 2 },
    3: { attackCnt: 8, aSuccessCnt: 3 },
  } }, thursday), { attackCnt: 0, aSuccessCnt: 0 });
});

test("按当前角色ID读取个人攻打进度，不会拿到其他成员的次数", () => {
  const siege = { attackMap: {
    10001: { attackCnt: 8, aSuccessCnt: 3 },
    10002: { attackCnt: 0, aSuccessCnt: 0 },
  } };
  assert.deepEqual(getCurrentAttackProgress(siege, new Date(), 10002), {
    attackCnt: 0,
    aSuccessCnt: 0,
  });
  assert.deepEqual(getCurrentAttackProgress(siege, new Date(), 10003), {
    attackCnt: 0,
    aSuccessCnt: 0,
  });
});

test("剩余攻打次数等于剩余成功次数时为攻打空投保留次数", () => {
  const progress = { attackCnt: 8, aSuccessCnt: 1 };
  assert.deepEqual(getCampRemainingQuota(progress), {
    remainingAttacks: 2,
    remainingSuccesses: 2,
  });
  assert.equal(shouldReserveCampAttemptsForAirdrop(progress), true);
  assert.equal(shouldReserveCampAttemptsForAirdrop({ attackCnt: 7, aSuccessCnt: 1 }), false);
  assert.equal(shouldReserveCampAttemptsForAirdrop({ attackCnt: 8, aSuccessCnt: 3 }), false);
});

test("普通营地攻打在保底条件满足时直接成功结束且不读取阵容", async () => {
  const calls = [];
  const result = await runCampAttackForAccount({
    tokenId: "a",
    roleId: 66,
    settings: { maxAttacks: 10 },
    send: async (cmd) => {
      calls.push(cmd);
      if (cmd === "club_getinfo") {
        return { club: {}, siege: { attackMap: { 66: { attackCnt: 8, aSuccessCnt: 1 } } } };
      }
      throw new Error(`不应发送 ${cmd}`);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 0, successes: 0, simulations: 0 });
  assert.deepEqual(calls, ["club_getinfo"]);
});

test("连续输5次立即停止并强制按0%胜率", async () => {
  let calls = 0;
  const sendPvp = async () => ({ battleData: { result: { isWin: calls++ === 0 } } });
  const result = await simulateCampTarget({ sendPvp, targetId: 1, count: 10 });
  assert.deepEqual(result, { attempts: 6, wins: 1, winRate: 0, earlyStopped: true });
});

test("从第一场开始连续输5次时只切磋5次并按0%胜率", async () => {
  let calls = 0;
  const result = await simulateCampTarget({
    sendPvp: async () => {
      calls++;
      return { battleData: { result: { isWin: false } } };
    },
    targetId: 1,
    count: 20,
  });
  assert.deepEqual(result, { attempts: 5, wins: 0, winRate: 0, earlyStopped: true });
  assert.equal(calls, 5);
});

test("切磋兼容协议将胜负解码为严格的1和0", async () => {
  const results = [1, 0];
  const result = await simulateCampTarget({
    sendPvp: async () => ({ body: { battleData: { result: { isWin: results.shift() } } } }),
    targetId: 1,
    count: 2,
  });
  assert.deepEqual(result, { attempts: 2, wins: 1, winRate: 0.5, earlyStopped: false });
});

test("真实战败回包省略isWin时按失败处理", async () => {
  const result = await simulateCampTarget({
    sendPvp: async () => ({
      battleData: {
        result: {
          sponsor: { teamInfo: [{ heroId: 1 }] },
          accept: { teamInfo: [{ heroId: 2 }] },
        },
      },
    }),
    targetId: 1,
    count: 1,
  });
  assert.deepEqual(result, { attempts: 1, wins: 0, winRate: 0, earlyStopped: false });
});

test("残缺战斗响应仍然报错而不误判为失败", async () => {
  await assert.rejects(
    () => simulateCampTarget({
      sendPvp: async () => ({ battleData: { result: {} } }),
      targetId: 1,
      count: 1,
    }),
    /切磋响应缺少战斗结果/,
  );
});

test("从俱乐部阵容响应生成正式攻打参数", () => {
  assert.deepEqual(buildClubTeamSetParams({ teamInfo: {
      weaponId: 8,
      petUId: "pet-1",
      team: { 0: { id: 101 }, 2: { heroId: 202 } },
    } }), {
      lordWeaponId: 8,
      petUId: "pet-1",
      battleTeam: { 0: 101, 2: 202 },
    });
});

test("同俱乐部按当前装备红淬从低到高排队", () => {
  const common = { legionResponse: { info: { id: 9, name: "甲", members: {} } }, clubResponse: {} };
  const accounts = [
      extractCampAccountMeta({ token: { id: "b", name: "乙" }, roleResponse: { role: { roleId: 2, legionId: 9, red: 30 } }, ...common }),
      extractCampAccountMeta({ token: { id: "a", name: "甲" }, roleResponse: { role: { roleId: 1, legionId: 9, red: 10 } }, ...common }),
  ];
  assert.deepEqual([...groupCampAccounts(accounts).values()][0].map((item) => item.tokenId), ["a", "b"]);
});

test("胜率达到40%后使用服务器当前计数和俱乐部阵容正式攻打", async () => {
  let refreshed = false;
  const calls = [];
  const clubState = () => ({
    club: { oppoMap: { 3: { defenders: { 21: {
      roleId: 88,
      name: "目标",
      challengeCnt: refreshed ? 1 : 0,
      failCnt: 0,
      defeated: false,
    } } } } },
    siege: { attackMap: { 66: { attackCnt: refreshed ? 1 : 0, aSuccessCnt: refreshed ? 1 : 0 } } },
  });
  const send = async (cmd, params) => {
    calls.push({ cmd, params });
    if (cmd === "club_getinfo") return clubState();
    if (cmd === "role_getroleinfo") return { role: { lordWeaponId: 9, petData: { petUId: "p" }, battleTeam: { 0: { heroId: 101 } } } };
    if (cmd === "fight_startpvp") return { battleData: { result: { isWin: true } } };
    if (cmd === "club_attack") {
      refreshed = true;
      return { battleData: { result: { isWin: true } } };
    }
    throw new Error(cmd);
  };
  const result = await runCampAttackForAccount({
    tokenId: "a",
    roleId: 66,
    settings: { maxAttacks: 1, regionPriority: "321", targetDifficulty: 1, sparringCount: 1 },
    send,
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 1, successes: 1, simulations: 1 });
  assert.deepEqual(calls.find((call) => call.cmd === "fight_startpvp")?.params, { targetId: 88 });
  assert.deepEqual(calls.find((call) => call.cmd === "club_attack")?.params, {
    nodeId: 21,
    targetId: 88,
    challengeCnt: 0,
    failCnt: 0,
    useItem: false,
    teamSetParams: { lordWeaponId: 9, petUId: "p", battleTeam: { 0: 101 } },
  });
  const attackIndex = calls.findIndex((call) => call.cmd === "club_attack");
  assert.equal(
    calls.slice(0, attackIndex).filter((call) => call.cmd === "club_getinfo").length,
    3,
    "初始读取、切磋前、切磋后各查询一次，正式攻打前不应再重复查询",
  );
});

test("同一目标正式攻打连续输3次后切换下一个目标重新切磋", async () => {
  let attackCnt = 0;
  let successCnt = 0;
  let firstChallengeCnt = 0;
  let firstFailCnt = 0;
  let secondChallengeCnt = 0;
  const calls = [];
  const state = () => ({
    club: { oppoMap: { 3: { defenders: {
      21: {
        roleId: 88,
        name: "布阵克制目标",
        challengeCnt: firstChallengeCnt,
        failCnt: firstFailCnt,
        defeated: false,
      },
      22: {
        roleId: 99,
        name: "下一目标",
        challengeCnt: secondChallengeCnt,
        failCnt: 0,
        defeated: false,
      },
    } } } },
    siege: { attackMap: { 66: { attackCnt, aSuccessCnt: successCnt } } },
  });
  const result = await runCampAttackForAccount({
    tokenId: "a",
    roleId: 66,
    settings: {
      maxAttacks: 4,
      regionPriority: "321",
      targetDifficulty: 1,
      sparringCount: 1,
      winRateThreshold: 40,
    },
    send: async (cmd, params) => {
      calls.push({ cmd, params });
      if (cmd === "club_getinfo") return state();
      if (cmd === "role_getroleinfo") {
        return { role: { lordWeaponId: 9, battleTeam: { 0: { heroId: 101 } } } };
      }
      if (cmd === "fight_startpvp") {
        return { battleData: { result: { isWin: true } } };
      }
      if (cmd === "club_attack") {
        attackCnt++;
        if (params.targetId === 88) {
          firstChallengeCnt++;
          firstFailCnt++;
          return { battleData: { result: { isWin: false } } };
        }
        secondChallengeCnt++;
        successCnt++;
        return { battleData: { result: { isWin: true } } };
      }
      throw new Error(cmd);
    },
    addLog: () => {},
  });

  assert.deepEqual(result, { performed: 4, successes: 1, simulations: 2 });
  assert.deepEqual(
    calls.filter(({ cmd }) => cmd === "club_attack").map(({ params }) => params.targetId),
    [88, 88, 88, 99],
  );
  assert.deepEqual(
    calls.filter(({ cmd }) => cmd === "fight_startpvp").map(({ params }) => params.targetId),
    [88, 99],
  );
});

test("使用前端配置的切磋胜率阈值选择正式攻打目标", async () => {
  let attacked = false;
  const pvpCalls = new Map();
  const calls = [];
  const send = async (cmd, params) => {
    calls.push({ cmd, params });
    if (cmd === "club_getinfo") return {
      club: { oppoMap: { 3: { defenders: {
        21: { roleId: 88, name: "五成目标", challengeCnt: 0, failCnt: 0, defeated: false },
        22: { roleId: 99, name: "全胜目标", challengeCnt: attacked ? 1 : 0, failCnt: 0, defeated: false },
      } } } },
      siege: { attackMap: { 66: {
        attackCnt: attacked ? 1 : 0,
        aSuccessCnt: attacked ? 1 : 0,
      } } },
    };
    if (cmd === "role_getroleinfo") {
      return { role: { lordWeaponId: 9, battleTeam: { 0: { heroId: 101 } } } };
    }
    if (cmd === "fight_startpvp") {
      const count = pvpCalls.get(params.targetId) || 0;
      pvpCalls.set(params.targetId, count + 1);
      return { battleData: { result: { isWin: params.targetId === 99 || count === 0 } } };
    }
    if (cmd === "club_attack") {
      attacked = true;
      return { battleData: { result: { isWin: true } } };
    }
    throw new Error(cmd);
  };
  const result = await runCampAttackForAccount({
    tokenId: "a",
    roleId: 66,
    settings: {
      maxAttacks: 1,
      regionPriority: "321",
      targetDifficulty: 1,
      sparringCount: 2,
      winRateThreshold: 60,
    },
    send,
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 1, successes: 1, simulations: 4 });
  assert.equal(calls.find((call) => call.cmd === "club_attack")?.params.targetId, 99);
});

test("胜率阈值为0时连续输5次仍按0%大于等于0%正式攻打", async () => {
  let attacked = false;
  const calls = [];
  const send = async (cmd, params) => {
    calls.push({ cmd, params });
    if (cmd === "club_getinfo") return {
      club: { oppoMap: { 3: { defenders: { 21: {
        roleId: 88,
        name: "连续失败目标",
        challengeCnt: attacked ? 1 : 0,
        failCnt: 0,
        defeated: false,
      } } } } },
      siege: { attackMap: { 66: {
        attackCnt: attacked ? 1 : 0,
        aSuccessCnt: attacked ? 1 : 0,
      } } },
    };
    if (cmd === "role_getroleinfo") {
      return { role: { lordWeaponId: 9, battleTeam: { 0: { heroId: 101 } } } };
    }
    if (cmd === "fight_startpvp") return { battleData: { result: { isWin: false } } };
    if (cmd === "club_attack") {
      attacked = true;
      return { battleData: { result: { isWin: true } } };
    }
    throw new Error(cmd);
  };
  const result = await runCampAttackForAccount({
    tokenId: "a",
    roleId: 66,
    settings: {
      maxAttacks: 1,
      regionPriority: "321",
      targetDifficulty: 1,
      sparringCount: 20,
      winRateThreshold: 0,
    },
    send,
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 1, successes: 1, simulations: 5 });
  assert.equal(calls.filter((call) => call.cmd === "fight_startpvp").length, 5);
  assert.deepEqual(calls.find((call) => call.cmd === "fight_startpvp")?.params, { targetId: 88 });
  assert.equal(calls.some((call) => call.cmd === "club_attack"), true);
});

test("目标难度严格匹配，选择困难时普通目标不切磋也不攻打", async () => {
  const calls = [];
  const send = async (cmd, params) => {
    calls.push({ cmd, params });
    if (cmd === "club_getinfo") return {
      club: { oppoMap: { 3: { defenders: { 21: {
        roleId: 88, challengeCnt: 0, failCnt: 0, defeated: false,
      } } } } },
      siege: { attackMap: { 66: { attackCnt: 0, aSuccessCnt: 0 } } },
    };
    if (cmd === "role_getroleinfo") {
      return { role: { lordWeaponId: 9, battleTeam: { 0: { heroId: 101 } } } };
    }
    throw new Error(`不应发送 ${cmd}`);
  };
  const result = await runCampAttackForAccount({
    tokenId: "a",
    roleId: 66,
    settings: { maxAttacks: 1, regionPriority: "321", targetDifficulty: 2, sparringCount: 10 },
    send,
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 0, successes: 0, simulations: 0 });
  assert.equal(calls.some((call) => call.cmd === "fight_startpvp"), false);
  assert.equal(calls.some((call) => call.cmd === "club_attack"), false);
});

test("切磋结束后难度被别人改变时取消正式攻打", async () => {
  let challengeCnt = 2;
  const calls = [];
  const send = async (cmd, params) => {
    calls.push({ cmd, params });
    if (cmd === "club_getinfo") return {
      club: { oppoMap: { 3: { defenders: { 21: {
        roleId: 88, challengeCnt, failCnt: 0, defeated: false,
      } } } } },
      siege: { attackMap: { 66: { attackCnt: 0, aSuccessCnt: 0 } } },
    };
    if (cmd === "role_getroleinfo") {
      return { role: { lordWeaponId: 9, battleTeam: { 0: { heroId: 101 } } } };
    }
    if (cmd === "fight_startpvp") {
      challengeCnt = 3;
      return { battleData: { result: { isWin: true } } };
    }
    throw new Error(`不应发送 ${cmd}`);
  };
  const result = await runCampAttackForAccount({
    tokenId: "a",
    roleId: 66,
    settings: { maxAttacks: 1, regionPriority: "321", targetDifficulty: 1, sparringCount: 1 },
    send,
    addLog: () => {},
  });
  assert.deepEqual(result, { performed: 0, successes: 0, simulations: 1 });
  assert.equal(calls.some((call) => call.cmd === "club_attack"), false);
});

test("准确识别可领取的声望等级奖励和营地任务", () => {
  const siege = {
    level: 3,
    levelReward: { 1: true, 3: true },
    taskProgress: { 1: 1, 2: 0, 3: 1, 4: 3 },
    taskClaimedMap: { 2: true },
  };
  assert.deepEqual(getUnclaimedCampTalentLevels(siege), [2]);
  assert.deepEqual(getClaimableCampTaskIds(siege), [1, 4]);
});

test("声望一键升级后领取等级奖励和已完成任务", async () => {
  let level = 0;
  let material = 1100;
  let levelClaimed = false;
  let taskClaimed = false;
  const calls = [];
  const state = () => ({
    siege: {
      level,
      levelReward: levelClaimed ? { 1: true } : {},
      taskProgress: { 4: 3 },
      taskClaimedMap: taskClaimed ? { 1: true } : {},
    },
  });
  const result = await runCampReputationAndTasks({
    send: async (cmd, params) => {
      calls.push({ cmd, params });
      if (cmd === "club_getinfo") return state();
      if (cmd === "role_getroleinfo") return { role: { items: { 41003: { quantity: material } } } };
      if (cmd === "club_upgradelevel") {
        level = 1;
        material = 100;
        return {};
      }
      if (cmd === "club_claimlevelreward") {
        levelClaimed = true;
        return {};
      }
      if (cmd === "club_taskclaim") {
        assert.deepEqual(params, { confId: 1 });
        taskClaimed = true;
        return {};
      }
      throw new Error(cmd);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, {
    upgradedFrom: 0,
    currentLevel: 1,
    claimedLevels: [1],
    claimedTasks: [1],
  });
  assert.equal(calls.filter(({ cmd }) => cmd === "club_upgradelevel").length, 1);
  assert.equal(calls.filter(({ cmd }) => cmd === "club_claimlevelreward").length, 1);
  assert.equal(calls.filter(({ cmd }) => cmd === "club_taskclaim").length, 1);
});

test("声望和任务均无可操作内容时安静完成", async () => {
  const calls = [];
  const result = await runCampReputationAndTasks({
    send: async (cmd, params) => {
      calls.push({ cmd, params });
      if (cmd === "club_getinfo") return {
        siege: {
          level: 1,
          levelReward: { 1: true },
          taskProgress: { 4: 3 },
          taskClaimedMap: { 1: true },
        },
      };
      if (cmd === "role_getroleinfo") return { role: { items: { 41003: { quantity: 0 } } } };
      throw new Error(`不应发送 ${cmd}`);
    },
    addLog: () => {},
  });
  assert.deepEqual(result, {
    upgradedFrom: 1,
    currentLevel: 1,
    claimedLevels: [],
    claimedTasks: [],
  });
  assert.deepEqual(calls.map(({ cmd }) => cmd), ["club_getinfo", "role_getroleinfo"]);
});
