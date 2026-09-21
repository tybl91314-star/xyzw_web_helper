export const PET_QUALITY_OPTIONS = [
  { label: "白色", value: 1 },
  { label: "绿色", value: 2 },
  { label: "蓝色", value: 3 },
  { label: "紫色", value: 4 },
  { label: "橙色", value: 5 },
  { label: "红色", value: 6 },
  { label: "金色", value: 7 },
];

export const PET_EGGS = [
  { itemId: 37011, label: "斑点蛋" },
  { itemId: 37012, label: "岩壳蛋" },
  { itemId: 37013, label: "亮纹蛋" },
];

const qualityName = (quality) =>
  PET_QUALITY_OPTIONS.find((item) => item.value === quality)?.label || `品质${quality}`;

const getPayload = (response) =>
  response?._rawData ?? response?.rawData ?? response?.body ?? response?._raw?.body ?? response ?? {};

const quantityOf = (item) => Number(item?.quantity ?? item ?? 0) || 0;

const createState = (response) => {
  const payload = getPayload(response);
  const role = payload?.role ?? payload;
  const petData = role?.petData;
  if (!petData || typeof petData !== "object") {
    throw new Error("角色数据中没有宠物信息，请确认账号已开启宠物功能");
  }
  return {
    pets: { ...(petData.pets || {}) },
    unlockedSlot: Number(petData.unlockedSlot || 0),
    books: { ...(petData.books || {}) },
    bookReward: { ...(petData.bookReward || {}) },
    items: { ...(role.items || {}) },
    deployedPetUId: role?.pet?.petUId || role?.pet?.uId || "",
  };
};

const applyPatch = (state, response) => {
  const payload = getPayload(response);
  const role = payload?.role ?? payload;
  if (role?.items) Object.assign(state.items, role.items);
  const petData = role?.petData;
  if (!petData) return payload;
  if (petData.unlockedSlot !== undefined) state.unlockedSlot = Number(petData.unlockedSlot || 0);
  for (const [slot, pet] of Object.entries(petData.pets || {})) {
    if (pet == null) delete state.pets[slot];
    else {
      const current = state.pets[slot];
      // 升级/精炼/重生只返回宠物的增量字段，合成和开蛋则会返回新的 uId。
      state.pets[slot] = current && (!pet.uId || pet.uId === current.uId)
        ? { ...current, ...pet }
        : pet;
    }
  }
  if (petData.books) Object.assign(state.books, petData.books);
  if (petData.bookReward) Object.assign(state.bookReward, petData.bookReward);
  return payload;
};

const petQuality = (pet) => Math.floor(Number(pet?.petId || 0) / 100);

const inheritanceScore = (pet) => [
  Number(pet?.level || 0),
  Number(pet?.exp || 0),
  Number(pet?.quenchGroupCnt || 0),
  Number(pet?.quenchId || 0),
  Number(pet?.quenchConsume || 0),
  Number(pet?.talentId || 0),
  Number(pet?.talentConsume || 0),
  Number(pet?.starId || 0),
];

const compareInheritance = (left, right) => {
  const a = inheritanceScore(left.pet);
  const b = inheritanceScore(right.pet);
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return b[index] - a[index];
  }
  return left.slot - right.slot;
};

const isPetLocked = (pet) =>
  pet?.isLocked === true || pet?.isLocked === 1 ||
  pet?.isLocked === "1" || pet?.isLocked === "true";

const usablePets = (state) => Object.entries(state.pets)
  .map(([slot, pet]) => ({ slot: Number(slot), pet }))
  .filter(({ slot, pet }) =>
    slot > 0 && slot <= state.unlockedSlot && pet && !isPetLocked(pet) &&
    (!state.deployedPetUId || pet.uId !== state.deployedPetUId));

const findMergePair = (state, maxQuality) => {
  const groups = new Map();
  for (const entry of usablePets(state)) {
    const quality = petQuality(entry.pet);
    if (quality < 1 || quality >= Math.min(7, maxQuality)) continue;
    if (!groups.has(quality)) groups.set(quality, []);
    groups.get(quality).push(entry);
  }
  for (const quality of [...groups.keys()].sort((a, b) => a - b)) {
    const pets = groups.get(quality);
    if (pets.length < 2) continue;
    pets.sort(compareInheritance);
    return { quality, target: pets[0], source: pets[1] };
  }
  return null;
};

const occupiedSlotCount = (state) => Object.entries(state.pets)
  .filter(([slot, pet]) => Number(slot) > 0 && Number(slot) <= state.unlockedSlot && pet).length;

const nextEgg = (state) => PET_EGGS.find(({ itemId }) => quantityOf(state.items[itemId]) > 0);

const remainingEggCount = (state) => PET_EGGS.reduce(
  (sum, { itemId }) => sum + quantityOf(state.items[itemId]),
  0,
);

export async function runPetMerge({ send, maxQuality = 5, shouldStop, addLog, delay }) {
  const cap = Math.max(1, Math.min(7, Number(maxQuality) || 7));
  let state = createState(await send("role_getroleinfo", {}));
  let opened = 0;
  let merged = 0;
  let succeeded = 0;
  let failed = 0;
  let targetQualityCount = 0;
  let refreshedAtDeadEnd = false;
  let preferOpenEgg = true;

  addLog(`开始宠物一键合成，最高保留品质：${qualityName(cap)}`);
  for (let operation = 0; operation < 10000; operation += 1) {
    if (shouldStop()) throw new Error("任务已停止");

    const egg = nextEgg(state);
    const gridIsFull = occupiedSlotCount(state) >= state.unlockedSlot;
    const pair = findMergePair(state, cap);

    // 有蛋且有空格时，优先开蛋；开蛋后只合成一次当前最低品质组合，
    // 随即再次优先开蛋。格子已满或蛋已耗尽后，再连续合成处理库存。
    if (egg && !gridIsFull && (preferOpenEgg || !pair)) {
      const response = await send("pet_openegg", { itemId: egg.itemId });
      applyPatch(state, response);
      opened += 1;
      addLog(`使用${egg.label} 1 个`);
      preferOpenEgg = false;
      refreshedAtDeadEnd = false;
      await delay();
      continue;
    }

    if (pair) {
      const inheritSlot = pair.quality >= 4 ? pair.target.slot : 0;
      const response = await send("pet_merge", {
        fromSlotUId: { slot: pair.source.slot, uId: pair.source.pet.uId },
        toSlotUId: { slot: pair.target.slot, uId: pair.target.pet.uId },
        inheritSlot,
      });
      const payload = applyPatch(state, response);
      merged += 1;
      if (payload?.isSuccess === true) {
        succeeded += 1;
        if (pair.quality + 1 === cap) targetQualityCount += 1;
      } else failed += 1;
      addLog(`${qualityName(pair.quality)}宠物合成${payload?.isSuccess === true ? "成功" : "失败"}`,
        payload?.isSuccess === true ? "success" : "warning");
      preferOpenEgg = true;
      refreshedAtDeadEnd = false;
      await delay();
      continue;
    }

    // 开蛋和合成响应都是增量数据；在准备结束前重新读取一次完整状态，
    // 防止最后生成的新宠物尚未正确反映在本地快照中而漏掉可合成组合。
    if (!refreshedAtDeadEnd) {
      state = createState(await send("role_getroleinfo", {}));
      refreshedAtDeadEnd = true;
      addLog("已刷新完整宠物格数据，继续检查可合成宠物");
      continue;
    }
    if (!egg) break;
    addLog(`宠物格已满且没有可继续合成的宠物，剩余 ${remainingEggCount(state)} 个宠物蛋`, "warning");
    break;
  }

  const eggsRemaining = remainingEggCount(state);
  addLog(`宠物合成完成：开蛋 ${opened} 次，合成 ${merged} 次（成功 ${succeeded}，失败 ${failed}），${qualityName(cap)}目标品质宠物 ${targetQualityCount} 个，剩余宠物蛋 ${eggsRemaining} 个`, "success");
  return {
    opened,
    merged,
    succeeded,
    failed,
    targetQuality: cap,
    targetQualityCount,
    remainingEggCount: eggsRemaining,
  };
}

export async function runPetAtlas({ send, shouldStop, addLog, delay }) {
  const state = createState(await send("role_getroleinfo", {}));
  // books 中出现的宠物表示已经获得过；0 是待激活，1 是已激活。
  // 宠物即使随后被合成消耗，图鉴仍然可以激活，不能只检查当前格子。
  const inactivePetIds = Object.entries(state.books)
    .filter(([, active]) => Number(active) === 0)
    .map(([petId]) => Number(petId))
    .filter(Boolean);
  let activated = 0;
  let claimed = 0;

  for (const petId of inactivePetIds) {
    if (shouldStop()) throw new Error("任务已停止");
    const response = await send("pet_activatebook", { petId });
    applyPatch(state, response);
    activated += 1;
    addLog(`已激活宠物图鉴 ${petId}`, "success");
    await delay();
  }

  const activePetIds = Object.entries(state.books)
    .filter(([, active]) => Number(active) === 1)
    .map(([petId]) => Number(petId));
  for (const petId of activePetIds) {
    if (shouldStop()) throw new Error("任务已停止");
    if (Number(state.bookReward[petId] || 0) === 1) continue;
    const response = await send("pet_claimbookreward", { petId });
    applyPatch(state, response);
    claimed += 1;
    addLog(`已领取宠物图鉴 ${petId} 奖励`, "success");
    await delay();
  }

  addLog(`宠物图鉴处理完成：激活 ${activated} 个，领取奖励 ${claimed} 个`, "success");
  return { activated, claimed };
}

const PET_QUENCH_ITEM_ID = 15002;
// 宠物精炼颜色：5 为橙色，6 才是红色。
const PET_RED_COLOR = 6;
const PET_QUENCH_COST = 10;
const PET_QUENCH_SLOT_COUNT = 6;

const getDeployedPet = (state) => state.pets["-1"] || state.pets[-1];
const hasRedQuench = (pet) => Object.values(pet?.quenches || {})
  .some((quench) => Number(quench?.color || 0) >= PET_RED_COLOR);
const hasOrangeQuench = (pet) => Object.values(pet?.quenches || {})
  .some((quench) => Number(quench?.color || 0) === PET_RED_COLOR - 1);
const getCycleQuenchCount = (pet) => Math.max(
  Math.floor(Number(pet?.quenchConsume || 0) / PET_QUENCH_COST),
  Object.values(pet?.quenches || {}).filter(Boolean).length,
);
const toCurrentQuenchMap = (quenches) => new Map(
  [...(quenches instanceof Map ? quenches.entries() : Object.entries(quenches || {}))]
    // 重生响应会留下 0..5 的 null 占位；游戏端不会把这些空槽位提交回去。
    .filter(([, value]) => value != null)
    .map(([slot, value]) => [Number.isNaN(Number(slot)) ? slot : Number(slot), value]),
);

export async function runPetFirstRed({
  send,
  maxQuenchesPerCycle = 10,
  maxQuenchItemUse = 500,
  shouldStop,
  addLog,
  delay,
}) {
  const resetAt = Math.max(PET_QUENCH_SLOT_COUNT, Math.floor(Number(maxQuenchesPerCycle) || 10));
  const itemLimit = Math.max(PET_QUENCH_COST, Math.floor(Number(maxQuenchItemUse) || 500));
  let state = createState(await send("role_getroleinfo", {}));
  let pet = getDeployedPet(state);
  let itemUsed = 0;
  let quenchCount = 0;
  let resetCount = 0;

  if (!pet?.uId) throw new Error("当前没有上阵宠物");
  if (hasRedQuench(pet)) {
    addLog("当前上阵宠物已经拥有红色精炼词条，无需处理", "success");
    return { found: true, itemUsed, quenchCount, resetCount, alreadyHadRed: true };
  }

  addLog(`开始宠物高收益首红：每轮最多精炼 ${resetAt} 次（包含前 6 次开槽），精炼道具使用上限 ${itemLimit}`);
  for (let operation = 0; operation < 10000; operation += 1) {
    if (shouldStop()) throw new Error("任务已停止");
    pet = getDeployedPet(state);
    if (!pet?.uId) throw new Error("上阵宠物数据丢失");
    if (hasRedQuench(pet)) {
      addLog(`已找到第一条红色精炼词条：共精炼 ${quenchCount} 次，重生 ${resetCount} 次，使用精炼道具 ${itemUsed}`, "success");
      return { found: true, itemUsed, quenchCount, resetCount, alreadyHadRed: false };
    }

    if (Number(pet.level || 0) < 50) {
      const beforeLevel = Number(pet.level || 0);
      const response = await send("pet_useexpitem", {
        slotUId: { slot: -1, uId: pet.uId },
        isOneClick: true,
      });
      applyPatch(state, response);
      let afterLevel = Number(getDeployedPet(state)?.level || beforeLevel);
      if (afterLevel >= 50) {
        // 重生和升级通常只返回增量字段，可能仍残留上一轮的精炼槽位。
        // 精炼解锁后立即拉取完整状态，避免把旧槽位快照提交给服务端导致 200760。
        state = createState(await send("role_getroleinfo", {}));
        afterLevel = Number(getDeployedPet(state)?.level || afterLevel);
      }
      if (afterLevel >= 50 || (afterLevel > beforeLevel && afterLevel % 10 === 0)) {
        addLog(`上阵宠物已升级至 ${afterLevel} 级`);
      }
      continue;
    }

    const cycleCount = getCycleQuenchCount(pet);
    if (cycleCount >= resetAt) {
      // 重生后至少还要允许 6 次精炼来重新开启全部槽位，否则保留当前状态更安全。
      if (itemLimit - itemUsed < PET_QUENCH_SLOT_COUNT * PET_QUENCH_COST) {
        addLog(`已达到本轮重生点，但剩余使用额度不足以重新开启 6 个槽位，安全停止（已使用 ${itemUsed}/${itemLimit}）`, "warning");
        return { found: false, itemUsed, quenchCount, resetCount, reason: "limit" };
      }
      const response = await send("pet_reset", {
        slotUId: { slot: -1, uId: pet.uId },
      });
      applyPatch(state, response);
      resetCount += 1;
      addLog(`连续 ${cycleCount} 次未出红，已重生并返还升级道具及 50% 精炼道具`, "warning");
      continue;
    }

    if (itemUsed + PET_QUENCH_COST > itemLimit) {
      addLog(`已达到精炼道具使用上限 ${itemLimit}，安全停止`, "warning");
      return { found: false, itemUsed, quenchCount, resetCount, reason: "limit" };
    }
    const beforeQuantity = quantityOf(state.items[PET_QUENCH_ITEM_ID]);
    const response = await send("pet_quench", {
      slotUId: { slot: -1, uId: pet.uId },
      // 有未锁定橙色词条时，游戏会先弹覆盖确认框；确认回调通过
      // skipOrange=true 继续请求。红色已在上方直接成功退出，不会被覆盖。
      quenches: toCurrentQuenchMap(pet.quenches),
      skipOrange: hasOrangeQuench(pet),
      seed: 0,
      quenchId: 0,
    });
    applyPatch(state, response);
    const afterQuantity = quantityOf(state.items[PET_QUENCH_ITEM_ID]);
    const actualCost = beforeQuantity > afterQuantity
      ? beforeQuantity - afterQuantity
      : PET_QUENCH_COST;
    itemUsed += actualCost;
    quenchCount += 1;
    const latestPet = getDeployedPet(state);
    const latestCycleCount = getCycleQuenchCount(latestPet);
    addLog(`宠物精炼第 ${quenchCount} 次（本轮 ${latestCycleCount}/${resetAt}，已使用 ${itemUsed}/${itemLimit}）`);
    await delay();
  }
  throw new Error("宠物首红操作次数异常，已安全停止");
}
