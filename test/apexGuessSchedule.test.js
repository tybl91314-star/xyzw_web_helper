import test from "node:test";
import assert from "node:assert/strict";
import { APEX_GUESS_SCHEDULES, getOpenApexGuessSchedules } from "../src/utils/batch/apexGuessSchedule.js";

const idsAt = (date) => getOpenApexGuessSchedules(new Date(date)).map((s) => s.scheduleId);

test("截图时间只开放72，排除73/74/75和非淘汰赛87/88/89/90", () => {
  assert.deepEqual(idsAt("2026-08-31T07:23:49+08:00"), [72]);
  assert.deepEqual(idsAt("2026-08-31T20:00:00+08:00"), [73]);
  assert.deepEqual(idsAt("2026-09-01T07:00:00+08:00"), [74]);
  assert.deepEqual(idsAt("2026-09-01T20:00:00+08:00"), [75]);
  assert.deepEqual(idsAt("2026-09-02T07:00:00+08:00"), []);
  assert.deepEqual(idsAt("2026-09-03T07:00:00+08:00"), []);
});

test("同日下一轮必须等前一轮endTime，开战fightTime才关闭竞猜", () => {
  for (const [time, expected] of [
    ["2026-08-30T23:59:59+08:00", []],
    ["2026-08-31T00:00:00+08:00", [72]],
    ["2026-08-31T18:00:00+08:00", [72]], // 阵容锁定，不是竞猜截止
    ["2026-08-31T18:59:59+08:00", [72]],
    ["2026-08-31T19:00:00+08:00", []],
    ["2026-08-31T19:44:59+08:00", []],
    ["2026-08-31T19:45:00+08:00", [73]],
    ["2026-08-31T21:29:59+08:00", [73]],
    ["2026-08-31T21:30:00+08:00", []],
    ["2026-09-01T00:00:00+08:00", [74]],
  ]) assert.deepEqual(idsAt(time), expected, time);
});

test("4强、季军、决赛各自窗口；按北京时间而非运行设备时区", () => {
  assert.deepEqual(idsAt("2026-09-07T07:00:00+08:00"), [76]);
  assert.deepEqual(idsAt("2026-09-07T19:45:00+08:00"), [77]);
  assert.deepEqual(idsAt("2026-09-08T19:59:59+08:00"), [78]);
  assert.deepEqual(idsAt("2026-09-08T20:00:00+08:00"), []);
  assert.deepEqual(idsAt("2026-08-30T23:23:49Z"), [72]);
});

test("只保留12轮中的84个淘汰赛窗口，不用猜测下一轮配置", () => {
  assert.equal(APEX_GUESS_SCHEDULES.length, 84);
  assert.equal(new Set(APEX_GUESS_SCHEDULES.map((s) => s.scheduleId)).size, 84);
  assert.deepEqual(idsAt("2026-07-20T07:00:00+08:00"), [20]);
  assert.deepEqual(idsAt("2027-03-08T07:00:00+08:00"), [306]);
  assert.throws(() => idsAt("2027-06-03T07:00:00+08:00"), /更新赛程配置/);
  assert.throws(() => idsAt("invalid"), /无法确定/);
});
