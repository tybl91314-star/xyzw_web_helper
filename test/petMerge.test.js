import test from "node:test";
import assert from "node:assert/strict";
import { runPetMerge } from "../src/utils/batch/pet.js";

test("开蛋填满格子后只合成一次腾位并立即继续开蛋", async () => {
  const calls = [];
  const pets = {
    1: { uId: "initial-1", petId: 101 },
    2: { uId: "initial-2", petId: 102 },
  };
  let eggCount = 2;
  let nextPet = 1;

  const snapshot = () => ({ role: {
    items: { 37011: { quantity: eggCount } },
    petData: { unlockedSlot: 3, pets: { ...pets } },
  } });

  const result = await runPetMerge({
    shouldStop: () => false,
    addLog: () => {},
    delay: async () => {},
    maxQuality: 4,
    send: async (cmd, params) => {
      calls.push(cmd);
      if (cmd === "role_getroleinfo") return snapshot();
      if (cmd === "pet_openegg") {
        const slot = [1, 2, 3].find((candidate) => !pets[candidate]);
        const pet = { uId: `opened-${nextPet++}`, petId: 100 + nextPet };
        pets[slot] = pet;
        eggCount -= 1;
        return { role: {
          items: { 37011: { quantity: eggCount } },
          petData: { pets: { [slot]: pet } },
        } };
      }
      if (cmd === "pet_merge") {
        const from = params.fromSlotUId.slot;
        const to = params.toSlotUId.slot;
        const mergedPet = { ...pets[to], petId: pets[to].petId + 100 };
        delete pets[from];
        pets[to] = mergedPet;
        return { isSuccess: true, role: { petData: { pets: {
          [from]: null,
          [to]: mergedPet,
        } } } };
      }
      throw new Error(`unexpected command ${cmd}`);
    },
  });

  assert.deepEqual(calls.slice(0, 4), [
    "role_getroleinfo",
    "pet_openegg",
    "pet_merge",
    "pet_openegg",
  ]);
  assert.equal(result.opened, 2);
});
