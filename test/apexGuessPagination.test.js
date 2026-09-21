import test from "node:test";
import assert from "node:assert/strict";
import { getGuessedApexTeams, iterateApexGuessPages } from "../src/utils/batch/apexGuessPagination.js";
import { createTasksApexGuess } from "../src/utils/batch/tasksApexGuess.js";

const pair = (index) => [
  { teamId: `L${index}`, name: `左${index}`, cheerCnt: 97 },
  { teamId: `R${index}`, name: `右${index}`, cheerCnt: 3 },
];
async function collect(options) {
  const matches = [];
  for await (const page of iterateApexGuessPages(options)) matches.push(...page);
  return matches;
}

for (const count of [1, 2, 4, 8, 16, 32, 37]) {
  test(`按真实分页读全${count}场，不受5场或32场限制`, async () => {
    const matches = Array.from({ length: count }, (_, i) => pair(i));
    const offsets = [];
    const result = await collect({ scheduleId: 81, send: async (cmd, params) => {
      assert.equal(cmd, "apex_getguesslist");
      assert.equal(params.scheduleId, 81);
      offsets.push(params.idx);
      // 非末页刻意省略last，模拟BON省略false的实际情况。
      return { apexGuessList: matches.slice(params.idx, params.idx + 5),
        ...(params.idx + 5 >= count ? { last: true } : {}) };
    } });
    assert.deepEqual(result, matches);
    assert.deepEqual(offsets, Array.from({ length: Math.ceil(count / 5) }, (_, i) => i * 5));
  });
}

test("短页不意味着末页；false/0继续，true/1才是末页", async () => {
  const offsets = [];
  const pages = [
    { apexGuessList: [pair(0), pair(1)], last: false },
    { apexGuessList: [pair(2)], last: 0 },
    { apexGuessList: [pair(3)], last: 1 },
  ];
  const result = await collect({ scheduleId: 1, send: async (cmd, params) => {
    offsets.push(params.idx); return pages.shift();
  } });
  assert.equal(result.length, 4);
  assert.deepEqual(offsets, [0, 2, 3]);
});

test("空列表结束；明确末页允许省略空数组，非法响应不能当读完", async () => {
  for (const response of [{ apexGuessList: [] }, { last: true }]) {
    assert.deepEqual(await collect({ scheduleId: 1, send: async () => response }), []);
  }
  for (const response of [{}, { last: "false", apexGuessList: [pair(1)] },
    { apexGuessList: {} }, { apexGuessList: [[{}]] }]) {
    await assert.rejects(collect({ scheduleId: 1, send: async () => response }));
  }
});

test("读取下一页失败向上传递，不误报完整；重复页停止避免死循环", async () => {
  let requests = 0;
  await assert.rejects(collect({ scheduleId: 1, send: async () => {
    if (requests++ > 0) throw new Error("网络超时");
    return { apexGuessList: [pair(1)] };
  } }), /网络超时/);
  assert.equal(requests, 2);
  requests = 0;
  await assert.rejects(collect({ scheduleId: 1, send: async () => {
    requests++; return { apexGuessList: [pair(1)] };
  } }), /分页重复/);
  assert.equal(requests, 2);
});

test("已竞猜记录按赛程取队伍数组，支持对象/Map，不能跨赛程误判", () => {
  for (const map of [{ 81: ["L1", "R2"], 82: ["L3"] }, new Map([[81, ["L1", "R2"]], [82, ["L3"]]])]) {
    assert.deepEqual([...getGuessedApexTeams(map, 81)], ["L1", "R2"]);
    assert.deepEqual([...getGuessedApexTeams(map, 83)], []);
    assert.equal(getGuessedApexTeams(map, 82).has("L1"), false);
  }
  assert.throws(() => getGuessedApexTeams({ 81: {} }, 81), /格式异常/);
});

function taskFixture({ count = 32, already = [], pageError = false, guessError = false, stopAfter = Infinity,
  now = () => new Date("2026-08-31T07:23:00+08:00"), afterGuess = () => {}, afterConnect = () => {},
  rewardMap = {}, claimError, afterClaim = () => {}, roleErrorAt = 0,
} = {}) {
  const logs = [], guesses = [], offsets = [], scheduleIds = [];
  const claims = [];
  let roleReads = 0;
  const statuses = { value: {} }, stopped = { value: false };
  let firstSchedule, closed = 0, released = 0;
  const deps = {
    selectedTokens: { value: ["A"] }, tokens: { value: [{ id: "A", name: "测试" }] },
    tokenStatus: statuses, isRunning: { value: false }, shouldStop: stopped,
    batchSettings: { commandDelay: 0, maxActive: 1 }, connectionQueue: { active: 1 },
    now, currentRunningTokenId: { value: null },
    ensureConnection: async () => afterConnect(), releaseConnectionSlot: () => released++,
    addLog: (log) => logs.push(log), message: { success: () => {} },
    tokenStore: {
      closeWebSocketConnection: () => closed++,
      sendMessageWithPromise: async (id, cmd, params) => {
        assert.equal(id, "A");
        if (cmd === "apex_getroleinfo") {
          roleReads++;
          if (roleReads === roleErrorAt) throw new Error("角色状态读取超时");
          return { apexRoleInfo: { guessMap: Object.fromEntries(Array.from({ length: 312 }, (_, i) => [i + 1, already])), guessClaimMap: structuredClone(rewardMap) } };
        }
        if (cmd === "apex_guessclaim") {
          claims.push(params);
          if (params.teamId === claimError) throw new Error("真实领取失败");
          rewardMap[params.scheduleId][params.teamId] = true;
          afterClaim(stopped);
          return {};
        }
        if (cmd === "apex_getguesslist") {
          scheduleIds.push(params.scheduleId);
          firstSchedule ??= params.scheduleId;
          if (params.scheduleId !== firstSchedule) return { last: true };
          offsets.push(params.idx);
          if (pageError && params.idx >= 5) throw new Error("第2页读取失败");
          return { apexGuessList: Array.from({ length: count }, (_, i) => pair(i)).slice(params.idx, params.idx + 5),
            ...(params.idx + 5 >= count ? { last: true } : {}) };
        }
        assert.equal(cmd, "apex_guess");
        guesses.push(params.teamId);
        afterGuess(guesses.length);
        if (guesses.length >= stopAfter) stopped.value = true;
        if (guessError) throw new Error("真实竞猜失败");
        return {};
      },
    },
  };
  return { logs, guesses, claims, offsets, statuses, scheduleIds, run: async () => {
    await createTasksApexGuess(deps).batchApexGuess();
    assert.equal(closed, released); assert.ok(closed > 0);
  } };
}

test("批量任务64强完整竞猜32场，日志显示实际读取总场数", async () => {
  const f = taskFixture(); await f.run();
  assert.equal(f.guesses.length, 32);
  assert.equal(new Set(f.guesses).size, 32);
  assert.deepEqual(f.offsets, [0, 5, 10, 15, 20, 25, 30]);
  assert.equal(f.statuses.value.A, "completed");
  assert.ok(f.logs.some((log) => log.message.includes("读取32场，成功32")));
  assert.deepEqual(f.scheduleIds, [72, 72, 72, 72, 72, 72, 72]);
  assert.ok(f.logs.some((log) => log.message.includes("竞猜失败0场，赛程读取失败0个")));
});

test("32强16场，已在客户端猜过左右队伍的场次只跳过该场", async () => {
  const f = taskFixture({ count: 16, already: ["L0", "R5"], now: () => new Date("2026-08-31T20:00:00+08:00") }); await f.run();
  assert.equal(f.guesses.length, 14);
  assert.equal(f.guesses.includes("L0"), false);
  assert.equal(f.guesses.includes("L5"), false);
  assert.ok(f.logs.some((log) => log.message.includes("读取16场，成功14，跳过2")));
  assert.deepEqual([...new Set(f.scheduleIds)], [73]);
});

test("分页异常、竞猜失败、用户停止均不标成全部成功", async () => {
  for (const options of [{ pageError: true }, { count: 1, guessError: true }, { stopAfter: 1 }]) {
    const f = taskFixture(options); await f.run();
    assert.equal(f.statuses.value.A, "failed");
    if (options.stopAfter) assert.equal(f.guesses.length, 1);
    if (options.pageError) assert.equal(f.guesses.length, 5);
    if (options.pageError) assert.ok(f.logs.some((log) => log.message.includes("竞猜失败0场，赛程读取失败1个")));
    if (options.guessError) assert.ok(f.logs.some((log) => log.message.includes("竞猜失败1场，赛程读取失败0个")));
  }
});

test("非竞猜期不请求列表、不竞猜；不能探测后续或非淘汰赛赛程", async () => {
  const f = taskFixture({ now: () => new Date("2026-09-02T08:00:00+08:00") });
  await f.run();
  assert.deepEqual(f.scheduleIds, []);
  assert.deepEqual(f.guesses, []);
  assert.equal(f.statuses.value.A, "completed");
});

test("等待连接时已开战不执行；执行过程中开战立即停止余下场次", async () => {
  let time = new Date("2026-08-31T18:59:59+08:00");
  const changeTime = () => { time = new Date("2026-08-31T19:00:00+08:00"); };
  const queued = taskFixture({ now: () => time, afterConnect: changeTime });
  await queued.run();
  assert.equal(queued.guesses.length, 0);
  time = new Date("2026-08-31T18:59:59+08:00");
  const running = taskFixture({ now: () => time, afterGuess: changeTime });
  await running.run();
  assert.equal(running.guesses.length, 1);
  assert.ok(running.logs.some((log) => log.message.includes("执行中关闭1个赛程")));
  assert.ok(running.logs.some((log) => log.message.includes("竞猜失败0场，赛程读取失败0个")));
});

test("非竞猜期间仍领取服务器未领奖励，重复执行不重复领取", async () => {
  const f = taskFixture({ now: () => new Date("2026-09-02T08:00:00+08:00"),
    rewardMap: { 72: { L0: false, L1: true, _meta: false }, 73: { R0: 0 } } });
  await f.run();
  assert.deepEqual(f.claims, [{ scheduleId: 72, teamId: "L0" }, { scheduleId: 73, teamId: "R0" }]);
  assert.deepEqual(f.guesses, []);
  assert.deepEqual(f.scheduleIds, []);
  assert.equal(f.statuses.value.A, "completed");
  await f.run();
  assert.equal(f.claims.length, 2);
  assert.ok(f.logs.some((l) => l.message.includes("奖励领取2份")));
});

test("开放竞猜照常执行，重新读取状态后领取刚结算的旧赛程奖励", async () => {
  const rewardMap = {};
  const f = taskFixture({ count: 2, rewardMap, afterGuess: () => { rewardMap[46] = { oldWinner: false }; } });
  await f.run();
  assert.equal(f.guesses.length, 2);
  assert.deepEqual(f.claims, [{ scheduleId: 46, teamId: "oldWinner" }]);
  assert.equal(f.statuses.value.A, "completed");
});

test("领取某份奖励失败不吞错，也不阻碍其他奖励", async () => {
  const f = taskFixture({ count: 1, rewardMap: { 46: { bad: false, good: false } }, claimError: "bad" });
  await f.run();
  assert.equal(f.guesses.length, 1);
  assert.equal(f.claims.length, 2);
  assert.equal(f.statuses.value.A, "failed");
  assert.ok(f.logs.some((l) => l.message.includes("真实领取失败") && l.type === "error"));
  assert.ok(f.logs.some((l) => l.message.includes("奖励领取1份，奖励检查/领取失败1次")));
});

test("奖励状态读取失败不领取、不报成功；用户停止不继续领取", async () => {
  const failed = taskFixture({ count: 1, rewardMap: { 46: { A: false } }, roleErrorAt: 2 });
  await failed.run();
  assert.equal(failed.claims.length, 0);
  assert.equal(failed.statuses.value.A, "failed");
  const stopped = taskFixture({ count: 1, rewardMap: { 46: { A: false, B: false } },
    afterClaim: (flag) => { flag.value = true; } });
  await stopped.run();
  assert.equal(stopped.claims.length, 1);
  assert.equal(stopped.statuses.value.A, "failed");
});

test("竞猜读取失败或赛程配置过期，仍可领取服务器明确可领的奖励", async () => {
  for (const options of [{ pageError: true }, { now: () => new Date("2027-06-03T07:00:00+08:00") }]) {
    const f = taskFixture({ ...options, rewardMap: { 46: { A: false } } });
    await f.run();
    assert.equal(f.claims.length, 1);
    assert.equal(f.statuses.value.A, "failed");
  }
});
