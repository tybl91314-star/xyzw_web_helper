import test from "node:test";
import assert from "node:assert/strict";
import { getClaimableApexGuessRewards } from "../src/utils/batch/apexGuessRewards.js";

test("仅领取服务端实际存在的false/0记录，对象与Map一致", () => {
  for (const map of [
    { 72: { A: false, B: true, C: 0, D: 1, _internal: false } },
    new Map([[72, new Map([["A", false], ["B", true], ["C", 0], ["D", 1], ["_internal", false]])]]),
  ]) assert.deepEqual(getClaimableApexGuessRewards(map), [
    { scheduleId: 72, teamId: "A" }, { scheduleId: 72, teamId: "C" },
  ]);
});

test("空/省略记录不构造奖励；异常类型不当作未领取", () => {
  for (const map of [undefined, {}, new Map(), { 72: {} }]) assert.deepEqual(getClaimableApexGuessRewards(map), []);
  for (const map of [null, [], { abc: {} }, { 0: {} }, { 72: [] },
    ...[null, undefined, "false", "0", 2, {}, []].map((v) => ({ 72: { A: v } })),
  ]) assert.throws(() => getClaimableApexGuessRewards(map));
});
