import test from "node:test";
import assert from "node:assert/strict";
import {
  findConsumedVoteItem,
  getFirstAllStarCandidate,
  isNoVoteItemError,
  runSummerAllStarVote,
} from "../src/utils/batch/summerAllStarVote.js";

const role = (quantity, itemId = 49001) => ({
  role: { items: quantity > 0 ? { [itemId]: { quantity } } : {} },
});

test("候选人读取使用第一个有效角色", () => {
  assert.equal(getFirstAllStarCandidate({ roleActVoteInfoList: [{}, { roleId: 8, name: "候选" }] }).roleId, 8);
  assert.throws(() => getFirstAllStarCandidate({}), /格式异常/);
  assert.throws(() => getFirstAllStarCandidate({ roleActVoteInfoList: [] }), /没有可投票/);
});

test("用背包前后变化识别投票券，包含最后1票用完后条目消失", () => {
  assert.deepEqual(findConsumedVoteItem(role(423), role(422)), { itemId: "49001", remaining: 422 });
  assert.deepEqual(findConsumedVoteItem(role(1), role(0)), { itemId: "49001", remaining: 0 });
});

test("423票按1票探测后以100为上限全部投完", async () => {
  let tickets = 423;
  const calls = [];
  const result = await runSummerAllStarVote({
    delay: async () => {},
    send: async (command, params) => {
      calls.push([command, structuredClone(params)]);
      if (command === "role_getroleinfo") return role(tickets);
      if (command === "activitysummer_getvoteinfo") return { roleActVoteInfo: {} };
      if (command === "activitysummer_getvoteshowuserlist") {
        assert.deepEqual(params, { searchType: 0, randomNum: 3 });
        return { roleActVoteInfoList: [{ roleId: 9527, name: "任意候选" }] };
      }
      assert.equal(command, "activitysummer_usevoteitem");
      assert.equal(params.targetId, 9527);
      assert.ok(params.useNum <= 100);
      tickets -= params.useNum;
      return { roleActVoteInfo: { roleId: 9527 } };
    },
  });
  assert.equal(tickets, 0);
  assert.equal(result.total, 423);
  assert.deepEqual(result.batches, [1, 100, 100, 100, 100, 22]);
  assert.equal(calls.filter(([command]) => command === "role_getroleinfo").length, 3);
});

test("没有投票券的专用错误按无需处理结束，其他错误继续抛出", async () => {
  assert.equal(isNoVoteItemError(new Error("服务器错误：11900051")), true);
  const makeSend = (error) => async (command) => {
    if (command === "role_getroleinfo") return role(0);
    if (command === "activitysummer_getvoteinfo") return {};
    if (command === "activitysummer_getvoteshowuserlist") return { roleActVoteInfoList: [{ roleId: 1 }] };
    throw error;
  };
  const result = await runSummerAllStarVote({ send: makeSend(new Error("11900051 - 道具不足")) });
  assert.equal(result.total, 0);
  await assert.rejects(
    runSummerAllStarVote({ send: makeSend(new Error("200020 - 活动未开放")) }),
    /200020/,
  );
});
