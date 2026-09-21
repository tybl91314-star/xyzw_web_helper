import test from "node:test";
import assert from "node:assert/strict";
import { runPetFirstRed } from "../src/utils/batch/pet.js";

const quietContext = {
  shouldStop: () => false,
  addLog: () => {},
  delay: async () => {},
};

test("已有红色精炼词条时直接退出", async () => {
  const calls = [];
  const result = await runPetFirstRed({
    ...quietContext,
    send: async (cmd, params) => {
      calls.push(cmd);
      return { role: { petData: { pets: {
        "-1": { uId: "pet-1", level: 50, quenches: { 0: { color: 6 } } },
      } } } };
    },
  });
  assert.equal(result.found, true);
  assert.equal(result.alreadyHadRed, true);
  assert.deepEqual(calls, ["role_getroleinfo"]);
});

test("每轮总精炼次数达到阈值会重生、重新升到50级并继续找红", async () => {
  let level = 50;
  let cycleQuenches = 0;
  let totalQuenches = 0;
  let quenchItems = 1000;
  let resets = 0;
  let upgrades = 0;
  let quenchParams;

  const petSnapshot = () => ({
    uId: "pet-2",
    level,
    quenchConsume: cycleQuenches * 10,
    quenches: Object.fromEntries(Array.from(
      { length: 6 },
      (_, index) => [
        index,
        index < cycleQuenches
          ? { color: totalQuenches === 11 && index === 0 ? 6 : 1 }
          : null,
      ],
    )),
  });

  const result = await runPetFirstRed({
    ...quietContext,
    maxQuenchesPerCycle: 10,
    maxQuenchItemUse: 500,
    send: async (cmd, params) => {
      if (cmd === "role_getroleinfo") {
        return { role: { items: { 15002: { quantity: quenchItems } }, petData: { pets: { "-1": petSnapshot() } } } };
      }
      if (cmd === "pet_quench") {
        quenchParams = params;
        cycleQuenches += 1;
        totalQuenches += 1;
        quenchItems -= 10;
        return { role: { items: { 15002: { quantity: quenchItems } }, petData: { pets: { "-1": petSnapshot() } } } };
      }
      if (cmd === "pet_reset") {
        resets += 1;
        quenchItems += Math.floor(cycleQuenches * 10 / 2);
        cycleQuenches = 0;
        level = 0;
        // 实际服务端可能只返回重生后的增量字段，不返回已清空的 quenches。
        return { role: { items: { 15002: { quantity: quenchItems } }, petData: { pets: {
          "-1": { level, quenchConsume: 0 },
        } } } };
      }
      if (cmd === "pet_useexpitem") {
        upgrades += 1;
        level += 1;
        return { role: { petData: { pets: { "-1": { level } } } } };
      }
      throw new Error(`unexpected command ${cmd}`);
    },
  });

  assert.equal(result.found, true);
  assert.equal(result.quenchCount, 11);
  assert.equal(result.itemUsed, 110);
  assert.equal(result.resetCount, 1);
  assert.equal(resets, 1);
  assert.equal(upgrades, 50);
  assert.ok(quenchParams.quenches instanceof Map);
  assert.equal(quenchParams.quenches.size, 0);
});

test("橙色词条不会被误判为红色", async () => {
  let quenched = false;
  let sentQuenches;
  let sentSkipOrange;
  const result = await runPetFirstRed({
    ...quietContext,
    maxQuenchesPerCycle: 10,
    maxQuenchItemUse: 10,
    send: async (cmd, params) => {
      if (cmd === "role_getroleinfo") {
        return { role: {
          items: { 15002: { quantity: 100 } },
          petData: { pets: { "-1": {
            uId: "pet-orange",
            level: 50,
            quenchConsume: 10,
            quenches: { 0: { color: 5 }, 1: null, 2: null, 3: null, 4: null, 5: null },
          } } },
        } };
      }
      if (cmd === "pet_quench") {
        quenched = true;
        sentQuenches = params.quenches;
        sentSkipOrange = params.skipOrange;
        return { role: {
          items: { 15002: { quantity: 90 } },
          petData: { pets: { "-1": {
            quenchConsume: 20,
            quenches: { 0: { color: 5 }, 1: { color: 6 }, 2: null, 3: null, 4: null, 5: null },
          } } },
        } };
      }
      throw new Error(`unexpected command ${cmd}`);
    },
  });

  assert.equal(quenched, true);
  assert.ok(sentQuenches instanceof Map);
  assert.equal(sentQuenches.size, 1);
  assert.equal(sentQuenches.get(0)?.color, 5);
  assert.equal(sentSkipOrange, true);
  assert.equal(result.found, true);
  assert.equal(result.quenchCount, 1);
});
