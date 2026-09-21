import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readNightmareCompassState, runNightmareCompass } from "../src/utils/nightmareCompass.js";
import { createTasksNightmare } from "../src/utils/batch/tasksNightmare.js";
import { availableTasks } from "../src/utils/batch/constants.js";

// 来自客户端 GDRoleNightMare / GDNightmareWeek / NightMare_GetRoleInfoResp 的字段；
// 故意独立于生产常量构造服务器，避免实现与测试共用错误的阈值。
function server({ left = 0, score = 0, returned = 0, claimed = 0, batchDraw = 1 } = {}) {
  const state = {
    nightMareData: { bookScore: score, turnRewardTime: returned, bookRewardConfId: claimed, bookFlushTime: 1788000000 },
    weekAward: { turntableLeftCnt: left },
    nextBookFlushTime: 1790000000,
  };
  const calls = [];
  const send = async (command, params) => {
    calls.push(command);
    if (command === "nightmare_getroleinfo") {
      assert.deepEqual(params, { roleId: 123 });
      return structuredClone(state);
    }
    assert.deepEqual(params, {});
    const role = state.nightMareData;
    const week = state.weekAward;
    switch (command) {
      case "nightmare_clickturntable": {
        assert.ok(week.turntableLeftCnt > 0);
        const count = Math.min(batchDraw, week.turntableLeftCnt);
        week.turntableLeftCnt -= count;
        role.bookScore += count;
        break;
      }
      case "nightmare_claimturnrewardtimes": {
        const count = Math.floor((role.bookScore - role.turnRewardTime) / 5);
        assert.ok(count > 0);
        role.turnRewardTime += count * 5;
        week.turntableLeftCnt += count;
        break;
      }
      case "nightmare_claimbook": {
        const next = [10, 20, 30, 40, 50].filter((n) => role.bookScore >= n).length;
        assert.ok(next > role.bookRewardConfId);
        role.bookRewardConfId = next;
        break;
      }
      default: assert.fail(`未授权命令 ${command}`);
    }
    // 写响应可以是增量，执行器不能拿它覆盖完整状态。
    return { nightMare: { bookScore: role.bookScore } };
  };
  return { send, calls, state, run: (options = {}) => runNightmareCompass({ send, roleId: 123, ...options }) };
}

test("截图6次剩余、6/5返还进度：领取返还后继续寻宝直到耗尽", async () => {
  const s = server({ left: 6, score: 6 });
  assert.deepEqual(await s.run(), { draws: 8, extraTimes: 2, bookRewards: 1 });
  assert.equal(s.state.weekAward.turntableLeftCnt, 0);
  assert.equal(s.state.nightMareData.bookScore - s.state.nightMareData.turnRewardTime, 4);
  assert.equal(s.calls[1], "nightmare_claimturnrewardtimes");
  const count = s.calls.length;
  assert.deepEqual(await s.run(), { draws: 0, extraTimes: 0, bookRewards: 0 });
  assert.equal(s.calls.length, count + 1);
});

test("没有寻宝次数但进度足够，先领返还再寻宝；允许一次响应包含多次寻宝", async () => {
  const s = server({ score: 25, claimed: 2, batchDraw: 100 });
  assert.deepEqual(await s.run(), { draws: 6, extraTimes: 6, bookRewards: 1 });
});

test("无剩余次数仍领取当期累计奖励，达到50即领完5档", async () => {
  const s = server({ score: 106, returned: 105, claimed: 2 });
  assert.deepEqual(await s.run(), { draws: 0, extraTimes: 0, bookRewards: 3 });
  assert.deepEqual(s.calls, ["nightmare_getroleinfo", "nightmare_claimbook", "nightmare_getroleinfo"]);
});

test("最后一次寻宝达50，继续领累计奖励和每5次返还，不提前退出", async () => {
  const s = server({ left: 1, score: 49, returned: 45, claimed: 4 });
  assert.deepEqual(await s.run(), { draws: 2, extraTimes: 1, bookRewards: 1 });
  assert.equal(s.state.nightMareData.bookScore, 51);
});

test("中断后的再次执行按服务器真实状态续跑，不依赖本地领取标记", async () => {
  const s = server({ left: 3, score: 8, returned: 5 });
  let stopped = false;
  await assert.rejects(s.run({ send: async (...args) => {
    const reply = await s.send(...args);
    if (args[0] === "nightmare_clickturntable") stopped = true;
    return reply;
  }, shouldStop: () => stopped }), /任务已停止/);
  assert.equal(s.state.nightMareData.bookScore, 9);
  assert.deepEqual(await s.run(), { draws: 3, extraTimes: 1, bookRewards: 1 });
});

test("零值字段按客户端默认0，结构缺失和非法数值不能当完成", () => {
  assert.equal(readNightmareCompassState({ nightMareData: {}, weekAward: {} }).left, 0);
  assert.equal(readNightmareCompassState({ body: { nightMareData: {}, weekAward: {} } }).score, 0);
  for (const reply of [{}, { nightMareData: {} }, { nightMareData: {}, weekAward: [] },
    { nightMareData: { bookScore: null }, weekAward: {} },
    { nightMareData: { turnRewardTime: 5 }, weekAward: {} },
    { nightMareData: { bookRewardConfId: 1 }, weekAward: {} },
    { nightMareData: {}, weekAward: { turntableLeftCnt: -1 } }]) {
    assert.throws(() => readNightmareCompassState(reply), /十殿罗盘/);
  }
});

test("错误和超时保持失败，不盲目重试；成功回包但状态不推进也停止", async () => {
  for (const reply of [new Error("服务器错误：999999"), new Error("请求超时"), {}]) {
    const s = server({ left: 1 });
    let writes = 0;
    await assert.rejects(s.run({ send: async (command, params) => {
      if (command === "nightmare_getroleinfo") return s.send(command, params);
      writes++;
      if (reply instanceof Error) throw reply;
      return reply;
    } }));
    assert.equal(writes, 1);
  }
});

test("执行期间跨期停止；下一次执行读取新一期，不沿用旧进度", async () => {
  const s = server({ left: 1 });
  await assert.rejects(s.run({ send: async (command, params) => {
    const reply = await s.send(command, params);
    if (command === "nightmare_clickturntable") s.state.nightMareData.bookFlushTime++;
    return reply;
  } }), /跨期/);
  s.state.nightMareData.bookScore = 0;
  assert.deepEqual(await s.run(), { draws: 0, extraTimes: 0, bookRewards: 0 });
});

test("批量入口通过角色ID执行并释放连接，失败不标成功", async () => {
  for (const fail of [false, true]) {
    const s = server();
    const status = { value: {} };
    let closed = 0, released = 0;
    const tasks = createTasksNightmare({
      selectedTokens: { value: ["A"] }, tokens: { value: [{ id: "A", name: "测试" }] },
      tokenStatus: status, isRunning: { value: false }, shouldStop: { value: false },
      currentRunningTokenId: { value: null }, batchSettings: { commandDelay: 0 },
      ensureConnection: async () => {}, releaseConnectionSlot: () => released++,
      addLog: () => {}, message: { success: () => {} },
      tokenStore: { closeWebSocketConnection: () => closed++, sendMessageWithPromise: async (id, cmd, params) => {
        assert.equal(id, "A");
        if (fail) throw new Error("网络错误");
        return cmd === "role_getroleinfo" ? { role: { roleId: 123 } } : s.send(cmd, params);
      } },
    });
    await tasks.batchClaimNightmareCompass();
    assert.equal(status.value.A, fail ? "failed" : "completed");
    assert.equal(closed, 1);
    assert.equal(released, 1);
  }
});

test("手动和定时资源任务共用账号队列，并注册全部请求与响应", () => {
  assert.equal(availableTasks.find((t) => t.value === "batchClaimNightmareCompass")?.label, "十殿罗盘奖励领取");
  const vue = readFileSync(new URL("../src/views/BatchDailyTasks.vue", import.meta.url), "utf8");
  assert.match(vue, /@click="batchClaimNightmareCompass"/);
  assert.match(vue, /tasksNightmare = createQueuedTasks\(createTasksNightmare\)/);
  assert.match(vue, /\.\.\.tasksNightmare/);
  assert.match(vue, /name: "resource",[\s\S]*?"batchClaimNightmareCompass"/);
  const ws = readFileSync(new URL("../src/utils/xyzwWebSocket.js", import.meta.url), "utf8");
  for (const cmd of ["nightmare_getroleinfo", "nightmare_clickturntable", "nightmare_claimturnrewardtimes", "nightmare_claimbook"]) {
    assert.ok(ws.includes(`.register("${cmd}")`));
    assert.ok(ws.includes(`${cmd}resp: "${cmd}"`));
  }
});
