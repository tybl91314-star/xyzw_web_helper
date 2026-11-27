import { HERO_DICT } from "@/utils/HeroList";
import { PEACH_TASKS } from "@/utils/PeachTaskIds";
import {
  claimMailAndMarkRead,
  deleteOldReadMails,
} from "@/utils/batch/mailUtils";
import { upgradeStarUntilBlocked } from "@/utils/batch/starUpgrade";
import { isRateLimitError } from "@/utils/serverError";

/**
 * 英雄升星碎片消耗：按当前星级分段（升到下一星所需碎片数）。
 * 来源：AI之王"升星配置导出"脚本（游戏内 HeroModule.getHeroStarSpendQuantity(color, star)，
 * 2026-09-26 导出），实测与 color 无关（color 1~4 全部一致），故只需 star 分段：
 * star 0~4 → 8；5~9 → 40；10~14 → 80；15~19 → 200；20及以上 → 400。
 * 另：英雄专属碎片的 itemId = 英雄图鉴ID（导出实测 heroFragmentId === heroId，101~314）。
 */
const heroStarCost = (star) =>
  star < 5 ? 8 : star < 10 ? 40 : star < 15 ? 80 : star < 20 ? 200 : 400;

/**
 * 英雄星级上限（达到即满星，无需再升）。
 * 导出消耗表覆盖到 25 星，实测账号存在 27/30 星英雄，上限取 30。
 */
const HERO_MAX_STAR = 30;

/**
 * 消耗活动道具投放配置（每期消耗活动只改这里）。
 * 例：中秋揽月活动的「添蜜烛」。活动名每期不同但机制一致，道具ID/协议命令可能变化，
 * 用「投放使用协议监控」脚本在游戏里点一次「使用」抓包后填入。
 */
const ACT_INVEST = {
  itemId: 5286, // 投放道具ID：本期(autumn)活动道具（上期为5261普通/5262黄金，每期活动如不同在此修改）
  cmd: "autumn_useitem", // 投放协议命令（2026-09-27 抓包确认）
  paramsFn: (num) => ({ itemNum: num }), // 抓包格式 {"itemNum":1}
};
/**
 * 江湖黑市 / 金砖商店（2026-10-24 抓包）：
 * - 江湖黑市 = activityId 9，商品列表在 activity_get 的 activity.activity 数组里
 *   （name = "江湖黑市"，data.goodsList: {title, price, limit, rewardList}，goodsIndex = 数组下标）
 * - 金砖商店 = activityId 5，goodsIndex 0 = 金砖回馈（免费领 200 金砖）
 * - 购买协议 = activity_buystoregoods {activityId, goodsIndex, buyNum:1}，
 *   服务器 ack 以 activity_storenotify 推送返回，奖励经 syncrewardresp 同步
 */
const STORE_ITEM_NAMES = {
  1001: "招募令",
  1003: "进阶石",
  1006: "精铁",
  1011: "普通鱼竿",
  1012: "黄金鱼竿",
  1013: "珍珠",
  1016: "晶石",
  1022: "白玉",
  1023: "彩玉",
  1026: "扳手",
  1033: "贝壳",
  2001: "木质宝箱",
  2002: "青铜宝箱",
  2003: "黄金宝箱",
  2004: "铂金宝箱",
  2005: "钻石宝箱",
  3007: "红色随机碎片",
  3201: "红色万能碎片",
  6001: "自选礼包",
};

const formatStoreReward = (reward) => {
  if (!reward) return "";
  const value = Number(reward.value || 0);
  if (Number(reward.type) === 2) {
    // type 2：货币。itemId 2 = 金砖，itemId 0 = 钻石
    return Number(reward.itemId) === 0 ? `钻石×${value}` : `金砖×${value}`;
  }
  const name = STORE_ITEM_NAMES[Number(reward.itemId)] || `物品${reward.itemId}`;
  return `${name}×${value}`;
};

const formatStoreRewardText = (rewardList) =>
  (Array.isArray(rewardList) ? rewardList : [])
    .map(formatStoreReward)
    .filter(Boolean)
    .join("，");

/**
 * 在 activity_get 响应里深度查找「活动数组」（元素带 data.goodsList）。
 * 响应外层包装不固定（可能 res.activity.activity、res.body.activity.activity 等），
 * 固定路径取不到就会导致商品列表为空，这里按结构探测最稳。
 */
const findActivityArray = (node, depth = 0) => {
  if (!node || typeof node !== "object" || depth > 4) return null;
  if (Array.isArray(node)) {
    return node.some(
      (item) =>
        item && typeof item === "object" && item.data && Array.isArray(item.data.goodsList),
    )
      ? node
      : null;
  }
  for (const key of Object.keys(node)) {
    const found = findActivityArray(node[key], depth + 1);
    if (found) return found;
  }
  return null;
};

/** 取 myStoreInfo[activityId].complete（记录每个 goodsIndex 是否已购买/已领取） */
const findStoreComplete = (node, activityId, depth = 0) => {
  if (!node || typeof node !== "object" || depth > 4) return null;
  const storeInfo = node.myStoreInfo;
  if (storeInfo && typeof storeInfo === "object") {
    const info = storeInfo[String(activityId)] ?? storeInfo[activityId];
    if (info && typeof info === "object") return info.complete || {};
  }
  for (const key of Object.keys(node)) {
    const child = node[key];
    if (!child || typeof child !== "object") continue;
    const found = findStoreComplete(child, activityId, depth + 1);
    if (found) return found;
  }
  return null;
};

/**
 * 江湖黑市本期商品目录（写死，2026-10-24 抓包+截图确认）。
 * 同期所有账号目录一致，goodsIndex = 服务端 goodsList 下标，直接按下标购买。
 * inShop=false 的是接口里有但游戏客户端未上架的档位商品，不显示也不购买。
 * 若以后活动改版目录变化，在这里同步修改即可。
 */
export const BLACK_MARKET_CATALOG = [
  { index: 0, title: "黑市福利", price: 0, rewardText: "金砖×500" },
  { index: 1, title: "黑市见面礼", price: 600, rewardText: "招募令×5，精铁×1000" },
  { index: 2, title: "黑市惊喜礼", price: 1200, rewardText: "招募令×10，进阶石×2000" },
  { index: 3, title: "初级黑市包", price: 2500, rewardText: "进阶石×6000", inShop: false },
  { index: 4, title: "中级黑市包", price: 5000, rewardText: "木/铜/金/铂宝箱各×10" },
  { index: 5, title: "高级黑市包", price: 8000, rewardText: "招募令×40，红色随机碎片×50", inShop: false },
  { index: 6, title: "顶级鱼竿包", price: 12000, rewardText: "普通鱼竿×30，黄金鱼竿×30" },
  { index: 7, title: "白玉黑市包", price: 2000, rewardText: "白玉×2000" },
  { index: 8, title: "特级灵贝包", price: 25000, rewardText: "贝壳×10", inShop: false },
  { index: 9, title: "养成补给包", price: 8000, rewardText: "晶石×2000，扳手×3000", inShop: false },
];

/**
 * 黑市「采购清单」可选商品（2026-10-24 抓包确认 itemId）。
 * 协议：store_setpurchase {purchaseCnt, purchaseItemList:[{itemId, discount}]}
 * 含义：商品折扣不高于采购条件（discount）时，服务器自动采购该商品，折扣数字越小越便宜。
 * - normalDiscount：黑市中该商品的正常折扣（清单里作为上限/参考）
 * - defaultDiscount：打开设置时的默认采购条件（游戏内推荐值）
 */
export const BLACK_MARKET_PURCHASE_ITEMS = [
  { itemId: 2002, title: "青铜宝箱", normalDiscount: 5, defaultDiscount: 4 },
  { itemId: 2003, title: "黄金宝箱", normalDiscount: 8, defaultDiscount: 5, hint: "建议 5 折才买" },
  { itemId: 2004, title: "铂金宝箱", normalDiscount: 8, defaultDiscount: 7 },
  { itemId: 1001, title: "招募令", normalDiscount: 10, defaultDiscount: 5 },
  { itemId: 1011, title: "普通鱼竿", normalDiscount: 8, defaultDiscount: 6 },
  { itemId: 1012, title: "黄金鱼竿", normalDiscount: 8, defaultDiscount: 6 },
  { itemId: 1022, title: "白玉", normalDiscount: 10, defaultDiscount: 6 },
  { itemId: 1023, title: "彩玉", normalDiscount: 10, defaultDiscount: 6 },
];

/** 预计采购总次数：默认 2 次，服务端允许 1~15 次 */
export const BLACK_MARKET_PURCHASE_DEFAULT_COUNT = 2;
export const BLACK_MARKET_PURCHASE_MAX_COUNT = 15;

/**
 * 从 activity_get 响应中提取江湖黑市 / 金砖商店商品。
 * - 江湖黑市（activityId 9）：goodsList 全量，并按上架名单打 inShop 标记
 * - 金砖商店（activityId 5）：goodsIndex 0 = 金砖回馈（免费）
 * - claimed：来自 myStoreInfo[id].complete[goodsIndex]，用于标记已购买/已领取
 */
export const parseStoreActivities = (res) => {
  const arr = findActivityArray(res) || [];
  const buildGoods = (act, complete = {}) => {
    const goods = (act.data.goodsList || []).map((g, index) => ({
      index,
      title: String(g.title || `商品${index}`),
      price: Number(g.price || 0),
      limit: Number(g.limit || 1),
      rewardText: formatStoreRewardText(g.rewardList),
      claimed: Boolean(complete?.[index] ?? complete?.[String(index)] ?? false),
      // 以写死目录为准判断是否上架；不在目录里的新商品默认按上架处理
      inShop: BLACK_MARKET_CATALOG.some(
        (c) => c.index === index && c.title === String(g.title || ""),
      )
        ? BLACK_MARKET_CATALOG.find((c) => c.index === index).inShop !== false
        : true,
    }));
    return goods;
  };

  let marketGoods = [];
  let goldShopGoods = [];
  let marketActId = 9;
  let goldShopActId = 5;
  const seen = [];

  for (const act of arr) {
    if (!act || !Array.isArray(act?.data?.goodsList)) continue;
    const id = Number(act.id);
    const name = String(act.name || "");
    seen.push(`${id}${name ? `(${name})` : ""}`);
    const goods = buildGoods(act, findStoreComplete(res, id));
    // 江湖黑市：优先按名字，兜底按活动 id 9
    if (name.includes("江湖黑市") || (!marketGoods.length && id === 9)) {
      if (!marketGoods.length) {
        marketGoods = goods;
        marketActId = id;
      }
    } else if (name.includes("金砖商店") || (!goldShopGoods.length && id === 5)) {
      if (!goldShopGoods.length) {
        goldShopGoods = goods;
        goldShopActId = id;
      }
    }
  }

  return { marketGoods, goldShopGoods, marketActId, goldShopActId, seen };
};


/**
 * 开箱、钓鱼、招募类任务
 * 包含: batchOpenBox, batchClaimBoxPointReward, batchFish, batchRecruit, batchActInvest
 */

/**
 * 创建物品类任务执行器
 * @param {Object} deps - 依赖项
 * @returns {Object} 任务函数集合
 */
export function createTasksItem(deps) {
  const {
    selectedTokens,
    tokens,
    tokenStatus,
    isRunning,
    shouldStop,
    ensureConnection,
    releaseConnectionSlot,
    connectionQueue,
    batchSettings,
    tokenStore,
    addLog,
    message,
    currentRunningTokenId,
    helperSettings,
    delayConfig,
  } = deps;

  const boxNames = {
    2001: "木质宝箱",
    2002: "青铜宝箱",
    2003: "黄金宝箱",
    2004: "铂金宝箱",
  };

  const fishNames = { 1: "普通鱼竿", 2: "黄金鱼竿" };

  /**
   * 批量英雄升星
   */
  const batchHeroUpgrade = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始英雄升星: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 获取该账号实际拥有的英雄实例：role.heroes 以英雄实例ID为 key，
        // value.heroId 为图鉴类型ID（对应 HERO_DICT）。协议 hero_heroupgradestar 的
        // heroId 需要实例ID，直接发图鉴字典ID会被服务器以"英雄不存在"拒绝。
        const roleRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "role_getroleinfo",
          {},
          5000,
        );
        const roleInfo = roleRes?.roleInfo || roleRes?.role || roleRes || {};
        const heroesData = roleInfo.heroes || {};
        const ownedHeroes = Object.entries(heroesData)
          .filter(([instanceId, h]) => Number(instanceId) > 0 && !h?.createByClient)
          .map(([instanceId, h]) => ({
            id: Number(instanceId),
            typeId: Number(h?.heroId) || 0,
            name: HERO_DICT[h?.heroId]?.name || `英雄${h?.heroId ?? instanceId}`,
            star: Number(h?.star) || 0,
            color: Number(h?.color) || 0,
            // 实测英雄碎片 itemId = 英雄图鉴ID，heroFragmentId 缺失时直接用 heroId 兜底
            fragmentId: Number(h?.heroFragmentId) || Number(h?.heroId) || 0,
          }));

        // 从背包统计物品数量（兼容 数组[{id,num}] 与 map{id:num} 两种结构）
        const countItem = (itemId) => {
          if (!itemId) return null;
          const items = roleInfo.items;
          if (!items) return null;
          if (Array.isArray(items)) {
            const hit = items.find(
              (it) => Number(it?.id ?? it?.itemId) === Number(itemId),
            );
            if (!hit) return 0;
            return Number(hit.num ?? hit.count ?? hit.quantity ?? 0);
          }
          if (typeof items === "object") {
            const hit = items[itemId] ?? items[String(itemId)];
            if (hit == null) return 0;
            if (typeof hit === "object")
              return Number(hit.num ?? hit.count ?? hit.quantity ?? 0);
            return Number(hit) || 0;
          }
          return null;
        };

        // 升星预检：消耗按当前星级分段（heroStarCost），碎片 itemId = 英雄ID。
        // 每次运行本地判断：碎片够升下一星 且 未满星（HERO_MAX_STAR）才发请求；
        // 背包数据不可用时（owned == null）不做碎片预检，退回探测模式。
        // 碎片池：同名英雄（同图鉴ID）共享同一份碎片，按 fragmentId 汇总并在升星过程中实时扣减。
        const fragPool = new Map();
        for (const hero of ownedHeroes) {
          if (fragPool.has(hero.fragmentId)) continue;
          const owned = countItem(hero.fragmentId);
          if (owned != null) fragPool.set(hero.fragmentId, owned);
        }

        // 同名英雄可能是红/橙不同将（不同图鉴ID、碎片独立），重名时按品质标注区分
        // （图鉴ID分段：1xx=红将、2xx=橙将、3xx=紫将）
        const nameCount = new Map();
        for (const hero of ownedHeroes)
          nameCount.set(hero.name, (nameCount.get(hero.name) || 0) + 1);
        const heroQuality = (typeId) =>
          typeId < 200 ? "红" : typeId < 300 ? "橙" : "紫";
        const heroLabel = (hero) =>
          nameCount.get(hero.name) > 1
            ? `${hero.name}(${heroQuality(hero.typeId)})`
            : hero.name;

        // 预检过滤不可升星英雄（满星/无碎片/碎片不足），不输出明细日志
        const upgradeCandidates = [];
        for (const hero of ownedHeroes) {
          if (hero.star >= HERO_MAX_STAR) continue;
          if (fragPool.has(hero.fragmentId)) {
            const owned = fragPool.get(hero.fragmentId);
            if (owned <= 0) continue;
            const need = heroStarCost(hero.star);
            if (owned < need) continue;
          }
          upgradeCandidates.push(hero);
        }

        if (upgradeCandidates.length === 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 没有可升星的英雄，跳过`,
            type: "info",
          });
          tokenStatus.value[tokenId] = "completed";
          return;
        }
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 共 ${upgradeCandidates.length} 个英雄待升星`,
          type: "info",
        });

        let abortRemainingHeroes = false;

        for (const hero of upgradeCandidates) {
          if (shouldStop.value) break;

          const poolKey = hero.fragmentId;
          const hasPool = fragPool.has(poolKey);
          let starNow = hero.star;
          const result = await upgradeStarUntilBlocked({
            shouldStop: () => shouldStop.value,
            // 每次发送前检查共享碎片池是否还够升下一星（同名同ID英雄共享碎片，
            // 前面的实例升完后池子减少；不同图鉴ID（红/橙等）碎片独立互不影响）
            canContinue: () =>
              starNow < HERO_MAX_STAR &&
              (!hasPool || fragPool.get(poolKey) >= heroStarCost(starNow)),
            sendUpgrade: () =>
              tokenStore.sendMessageWithPromise(
                tokenId,
                "hero_heroupgradestar",
                { heroId: hero.id },
                5000,
              ),
            onSuccess: (count) => {
              if (hasPool) {
                fragPool.set(
                  poolKey,
                  fragPool.get(poolKey) - heroStarCost(starNow),
                );
              }
              starNow += 1;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} ${hero.name}(实例ID:${hero.id}) 升星成功 (第${count}次)`,
                type: "success",
              });
            },
            onRetry: (error, retryCount, retryDelay) => {
              const limited = isRateLimitError(error);
              addLog({
                time: new Date().toLocaleTimeString(),
                message: limited
                  ? `${token.name} ${hero.name} 触发服务器限流，${retryDelay / 1000}秒后重试 (${retryCount}/1)：${error?.message || error}`
                  : `${token.name} ${hero.name} 请求或连接异常，${retryDelay / 1000}秒后重试 (${retryCount}/1)：${error?.message || error}`,
                type: "warning",
              });
            },
            waitAfterSuccess: () =>
              new Promise((resolve) =>
                setTimeout(resolve, delayConfig.action),
              ),
          });

          if (result.abortAccount) {
            abortRemainingHeroes = true;
            const limited = isRateLimitError(result.error);
            addLog({
              time: new Date().toLocaleTimeString(),
              message: limited
                ? `${token.name} 英雄升星限流重试后仍失败，已停止该账号后续升星：${result.error?.message || result.error}`
                : `${token.name} 英雄升星请求或连接异常重试后仍失败，已停止该账号后续升星：${result.error?.message || result.error}`,
              type: "warning",
            });
          } else if (result.exhausted) {
            // 本地碎片池不足以升下一星，主动停止，不向服务器发无效请求
            const left = hasPool ? fragPool.get(poolKey) : "?";
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} ${hero.name} 碎片不足主动停止（剩余${left}，升${result.upgraded}次，当前${starNow}星）`,
              type: "info",
            });
          } else if (result.error) {
            const errText = String(result.error?.message || result.error);
            if (/服务器错误:\s*20002\b/.test(errText)) {
              // 20002 = 满星/不可升，正常业务拒绝，提示后继续下一个
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} ${heroLabel(hero)} 满星或不可升，本次已升${result.upgraded}次`,
                type: "info",
              });
            } else {
              // 单个英雄不可再升（碎片不足/未拥有等），记录原因后继续下一个
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} ${heroLabel(hero)} 升星停止（已升${result.upgraded}次）：${errText}`,
                type: "info",
              });
            }
          }
          if (abortRemainingHeroes) {
            break;
          }
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 英雄升星完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `英雄升星失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量英雄升星结束");
  };

  /**
   * 批量鱼灵升星
   *
   * 游戏会在切换阵容时自动合并同类鱼灵并完成可用升星。这里临时切换到
   * 另一个已解锁阵容，再恢复用户原来的阵容，避免依赖不存在的鱼灵升星协议。
   */
  const batchFishSpiritUpgrade = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);
      let originalTeamId = null;

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始鱼灵升星: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        const teamResult = await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_getinfo",
          {},
          5000,
        );
        const presetTeamInfo = teamResult?.presetTeamInfo || {};
        const teams = presetTeamInfo?.presetTeamInfo || {};
        const teamIds = Object.keys(teams)
          .filter((id) => /^\d+$/.test(id))
          .map(Number)
          .sort((a, b) => a - b);
        originalTeamId = Number(presetTeamInfo.useTeamId || teamIds[0] || 1);
        const temporaryTeamId = teamIds.find((id) => id !== originalTeamId);

        if (!temporaryTeamId) {
          throw new Error("当前账号没有可用于触发鱼灵升星的其他阵容槽位");
        }

        const beforeResult = await tokenStore.sendMessageWithPromise(
          tokenId,
          "role_getroleinfo",
          {},
          5000,
        );
        const beforeBooks = beforeResult?.role?.artifactBooks ||
          beforeResult?.artifactBooks || {};
        const beforeStars = Object.fromEntries(
          Object.entries(beforeBooks).map(([fishId, book]) => [
            fishId,
            Number(book?.claimedStar || 0),
          ]),
        );

        await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_saveteam",
          { teamId: temporaryTeamId },
          5000,
        );
        await new Promise((resolve) => setTimeout(resolve, delayConfig.action));

        await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_saveteam",
          { teamId: originalTeamId },
          5000,
        );
        await new Promise((resolve) => setTimeout(resolve, delayConfig.action));

        const afterResult = await tokenStore.sendMessageWithPromise(
          tokenId,
          "role_getroleinfo",
          {},
          5000,
        );
        const afterBooks = afterResult?.role?.artifactBooks ||
          afterResult?.artifactBooks || {};
        const upgrades = Object.entries(afterBooks)
          .map(([fishId, book]) => {
            const beforeStar = Number(beforeStars[fishId] || 0);
            const afterStar = Number(book?.claimedStar || 0);
            return { fishId, beforeStar, afterStar };
          })
          .filter((item) => item.afterStar > item.beforeStar);

        if (upgrades.length > 0) {
          upgrades.forEach(({ fishId, beforeStar, afterStar }) => {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 鱼灵ID:${fishId} 已从 ${beforeStar} 星升至 ${afterStar} 星`,
              type: "success",
            });
          });
        } else {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 已完成鱼灵自动合并，当前没有可继续升星的鱼灵`,
            type: "info",
          });
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 鱼灵升星完成，已恢复阵容${originalTeamId} ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token?.name || tokenId} 鱼灵升星失败: ${error.message}`,
          type: "error",
        });

        if (originalTeamId) {
          try {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "presetteam_saveteam",
              { teamId: originalTeamId },
              5000,
            );
          } catch (restoreError) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token?.name || tokenId} 恢复阵容${originalTeamId}失败: ${restoreError.message}`,
              type: "error",
            });
          }
        }
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量鱼灵升星结束");
  };

  /**
   * 批量图鉴升星
   */
  const batchBookUpgrade = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始图鉴升星: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 本地预检（2026-09-27 role_getroleinforesp 抓包验证）：
        // 图鉴数据在 role.heroes[heroId].bookStar，可点亮条件 = bookStar < star
        // （张辽红 star13/bookStar8 有红点可点亮；司马懿 21/21、郭嘉 21/21 无红点）。
        // 阵营无任何可点亮英雄时直接跳过，不发 book_batchupgrade（避免 600012 试探）。
        const CLUB_BY_TYPE = { 魏国: 1, 蜀国: 2, 吴国: 3, 群雄: 4 };
        const upgradableByClub = { 1: 0, 2: 0, 3: 0, 4: 0 };
        try {
          const roleRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "role_getroleinfo",
            {},
            5000,
          );
          const roleData = roleRes?.role || roleRes || {};
          Object.values(roleData.heroes || {}).forEach((h) => {
            const dict = HERO_DICT[h?.heroId];
            const club = dict && CLUB_BY_TYPE[dict.type];
            if (!club) return;
            const bookStar = Number(h?.bookStar ?? 0);
            const star = Number(h?.star ?? 0);
            if (star > 0 && bookStar < star) upgradableByClub[club]++;
          });
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 图鉴预检：阵营1可点亮${upgradableByClub[1]}个，阵营2可点亮${upgradableByClub[2]}个，阵营3可点亮${upgradableByClub[3]}个，阵营4可点亮${upgradableByClub[4]}个`,
            type: "info",
          });
        } catch (e) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 图鉴预检失败（${e?.message || e}），改为逐组试探`,
            type: "warning",
          });
          upgradableByClub[1] = upgradableByClub[2] = upgradableByClub[3] = upgradableByClub[4] = -1; // -1 = 未知，照常试探
        }

        // 一键点亮协议（2026-09-27 游戏内抓包）：book_batchupgrade {club, isArtifact, isSkin}
        // 英雄图鉴按阵营 club=1~4 分组；鱼灵 isArtifact=true；皮肤 isSkin=true（club=0）。
        // 服务端每次调用只点亮一部分可点亮项，因此每个组合循环发送，
        // 直到服务器拒绝（没有更多可点亮）为止。
        const bookGroups = [
          { label: "英雄·阵营1", params: { club: 1, isArtifact: false, isSkin: false } },
          { label: "英雄·阵营2", params: { club: 2, isArtifact: false, isSkin: false } },
          { label: "英雄·阵营3", params: { club: 3, isArtifact: false, isSkin: false } },
          { label: "英雄·阵营4", params: { club: 4, isArtifact: false, isSkin: false } },
          { label: "鱼灵", params: { club: 0, isArtifact: true, isSkin: false } },
          { label: "皮肤", params: { club: 0, isArtifact: false, isSkin: true } },
        ];

        let abortRemainingBooks = false;
        const totalUpgraded = {};

        for (const group of bookGroups) {
          if (shouldStop.value || abortRemainingBooks) break;

          // 英雄阵营组：预检无可点亮项时静默跳过（-1 = 预检失败照常试探）
          const clubMatch = group.label.match(/阵营(\d)/);
          if (clubMatch && upgradableByClub[clubMatch[1]] === 0) {
            continue;
          }

          const result = await upgradeStarUntilBlocked({
            shouldStop: () => shouldStop.value,
            sendUpgrade: () =>
              tokenStore.sendMessageWithPromise(
                tokenId,
                "book_batchupgrade",
                group.params,
                5000,
              ),
            onSuccess: (count) => {
              totalUpgraded[group.label] = count;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 图鉴一键点亮·${group.label} 第${count}轮成功`,
                type: "success",
              });
            },
            onRetry: (error, retryCount, retryDelay) => {
              const limited = isRateLimitError(error);
              addLog({
                time: new Date().toLocaleTimeString(),
                message: limited
                  ? `${token.name} 图鉴一键点亮·${group.label} 触发服务器限流，${retryDelay / 1000}秒后重试 (${retryCount}/1)：${error?.message || error}`
                  : `${token.name} 图鉴一键点亮·${group.label} 请求或连接异常，${retryDelay / 1000}秒后重试 (${retryCount}/1)：${error?.message || error}`,
                type: "warning",
              });
            },
            waitAfterSuccess: () =>
              new Promise((resolve) =>
                setTimeout(resolve, delayConfig.action),
              ),
          });

          if (result.abortAccount) {
            abortRemainingBooks = true;
            const limited = isRateLimitError(result.error);
            addLog({
              time: new Date().toLocaleTimeString(),
              message: limited
                ? `${token.name} 图鉴一键点亮限流重试后仍失败，已停止该账号后续点亮：${result.error?.message || result.error}`
                : `${token.name} 图鉴一键点亮请求或连接异常重试后仍失败，已停止该账号后续点亮：${result.error?.message || result.error}`,
              type: "warning",
            });
          } else if (result.upgraded === 0 && result.error) {
            // 该组合没有可点亮的图鉴（已发过接口，正常业务拒绝也要输出）
            const rawMsg = String(result.error?.message || result.error || "");
            const isNothingToUpgrade = /600012|20002|未知错误/.test(rawMsg);
            addLog({
              time: new Date().toLocaleTimeString(),
              message: isNothingToUpgrade
                ? `${token.name} 图鉴一键点亮·${group.label} 无可点亮项（图鉴已满或本期无内容）`
                : `${token.name} 图鉴一键点亮·${group.label} 无可点亮项：${rawMsg}`,
              type: "info",
            });
          }
        }

        tokenStatus.value[tokenId] = "completed";
        const summary =
          Object.entries(totalUpgraded)
            .map(([label, count]) => `${label} ${count}轮`)
            .join("，") || "无可点亮项";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 图鉴一键点亮完成：${summary} ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `图鉴升星失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量图鉴升星结束");
  };

  /**
   * 批量领取图鉴奖励
   */
  const batchClaimStarRewards = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始领取图鉴奖励: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        for (let i = 1; i <= 10; i++) {
          if (shouldStop.value) break;
          try {
            const res = await tokenStore.sendMessageWithPromise(
              tokenId,
              "book_claimpointreward",
              {},
              5000,
            );
            const ok =
              res && (res.code === 0 || res.success === true || res.result === 0);

            if (ok) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 领取图鉴奖励成功`,
                type: "success",
              });
            } else {
              // 如果领取失败（比如没有奖励可领了），停止尝试
              throw new Error("领取奖励失败");
            }
          } catch (err) {
            // 失败则停止尝试
            break;
          }
          await new Promise((r) => setTimeout(r, delayConfig.action));
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 领取图鉴奖励完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `领取图鉴奖励失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量领取图鉴奖励结束");
  };

  /** 批量领取邮件奖励，再将无待领附件的邮件设为已读。 */
  const batchMarkMailRead = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;
    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((item) => item.id === tokenId);

      try {
        await ensureConnection(tokenId);
        const result = await claimMailAndMarkRead((cmd, params) =>
          tokenStore.sendMessageWithPromise(tokenId, cmd, params, 5000),
        );

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message:
            `${token?.name || tokenId} 领取邮件并已读完成：` +
            `附件类别 ${result.claimedCategoryCount} 个，` +
            `新标记已读 ${result.readCount} 封` +
            (result.skippedAttachmentCount
              ? `，${result.skippedAttachmentCount} 封附件未领取已跳过`
              : ""),
          type: result.skippedAttachmentCount ? "warning" : "success",
        });
      } catch (error) {
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token?.name || tokenId} 领取邮件并已读失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("领取邮件并已读执行结束");
  };

  /** 删除已读一周以上的邮件；未领取附件的邮件由 mailUtils 强制保护。 */
  const batchDeleteReadMails = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;
    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((item) => item.id === tokenId);

      try {
        await ensureConnection(tokenId);
        const result = await deleteOldReadMails((cmd, params) =>
          tokenStore.sendMessageWithPromise(tokenId, cmd, params, 5000),
        );
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message:
            `${token?.name || tokenId} 邮件删除完成：符合条件 ${result.eligibleCount} 封，确认删除 ${result.deletedCount} 封` +
            (result.failedCount
              ? `，请求失败 ${result.failedCount} 封`
              : "") +
            (result.protectedAttachmentCount
              ? `，保护 ${result.protectedAttachmentCount} 封未领取附件邮件`
              : "") +
            (result.skippedUnknownTimeCount
              ? `，保留 ${result.skippedUnknownTimeCount} 封时间不明邮件`
              : ""),
          type: result.failedCount ? "warning" : "success",
        });
      } catch (error) {
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token?.name || tokenId} 删除已读邮件失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("一键邮件删除执行结束");
  };

  /**
   * 领取宝箱积分
   */
  const batchClaimBoxPointReward = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始领取宝箱积分: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        await tokenStore.sendMessageWithPromise(
          tokenId,
          "item_batchclaimboxpointreward",
          {},
          5000,
        );
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 宝箱积分领取成功`,
          type: "success",
        });

        await tokenStore.sendMessage(tokenId, "role_getroleinfo");
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 领取完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `领取失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量领取宝箱积分结束");
  };

  /**
   * 批量领取蟠桃园任务
   */
  const batchClaimPeachTasks = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始领取蟠桃园任务奖励: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "legion_getpayloadtask",
          {},
          5000
        );

        const payloadTask = res?.payloadTask || res?.data?.payloadTask;

        if (payloadTask && payloadTask.taskMap) {
          const taskMap = payloadTask.taskMap;
          const tasks = [];
          Object.values(taskMap).forEach((item) => {
            const availableTasks = PEACH_TASKS.filter(
              (t) =>
                t.type === item.typ &&
                item.progress >= t.target &&
                item.claimedProgress < t.target,
            );
            tasks.push(...availableTasks);
          });

          let claimedCount = 0;

          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 获取到 ${tasks.length} 个任务奖励`,
            type: "info",
          });

          for (const task of tasks) {
            if (shouldStop.value) break;
            // status not reliable or not present, try claim all
            try {
              const claimRes = await tokenStore.sendMessageWithPromise(
                tokenId,
                "legion_claimpayloadtask",
                { taskId: task.id },
                5000
              );
              const ok = claimRes && claimRes.payloadTask;
              if (ok) {
                claimedCount++;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 领取${task.desc}任务奖励成功`,
                  type: "success",
                });
              }

            } catch (err) {
              // ignore
            }
            await new Promise((r) => setTimeout(r, delayConfig.action));
          }

          // Check and claim point rewards (Moved out of loop to ensure execution)
          try {
            const progressMapres = await tokenStore.sendMessageWithPromise(
              tokenId,
              "legion_getpayloadtask",
              {},
              5000
            );
            
            if (progressMapres && progressMapres.payloadTask) {
                const legionPoint = progressMapres.payloadTask.legionPoint || 0;
                const selfPoint = progressMapres.payloadTask.selfPoint || 0;
                // progressMap key might be string or number, handle both safely
                const progressMap = progressMapres.payloadTask.progressMap || {};
                const taskGroupprogressMap = progressMap[1] || progressMap["1"] || 0;
                const selfPointprogressMap = progressMap[2] || progressMap["2"] || 0;

                // Club Rewards - Claim all if progress is greater than claimed progress
                if (legionPoint > taskGroupprogressMap && taskGroupprogressMap < 25) {
                  try {
                    await tokenStore.sendMessageWithPromise(
                      tokenId,
                      "legion_claimpayloadtaskprogress",
                      { taskGroup: 1 },
                      5000
                    );
                    addLog({
                      time: new Date().toLocaleTimeString(),
                      message: `${token.name} 领取俱乐部任务奖励 (当前积分: ${legionPoint})`,
                      type: "success",
                    });
                    await new Promise((r) => setTimeout(r, 1000));
                  } catch (e) {
                    addLog({
                      time: new Date().toLocaleTimeString(),
                      message: `${token.name} 领取俱乐部任务奖励失败: ${e.message}`,
                      type: "error",
                    });
                  }
                }

                // Personal Rewards - Claim all if progress is greater than claimed progress
                if (selfPoint > selfPointprogressMap && selfPointprogressMap < 25) {
                  try {
                    await tokenStore.sendMessageWithPromise(
                      tokenId,
                      "legion_claimpayloadtaskprogress",
                      { taskGroup: 2 },
                      5000
                    );
                    addLog({
                      time: new Date().toLocaleTimeString(),
                      message: `${token.name} 领取个人任务奖励 (当前积分: ${selfPoint})`,
                      type: "success",
                    });
                    await new Promise((r) => setTimeout(r, 1000));
                  } catch (e) {
                    addLog({
                      time: new Date().toLocaleTimeString(),
                      message: `${token.name} 领取个人任务奖励失败: ${e.message}`,
                      type: "error",
                    });
                  }
                }
            }
          } catch (err) {
             console.error("领取蟠桃园积分奖励异常:", err);
             addLog({
               time: new Date().toLocaleTimeString(),
               message: `${token.name} 领取积分奖励异常: ${err.message}`,
               type: "error",
             });
          }

          if (claimedCount === 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 没有可领取的任务奖励`,
              type: "info",
            });
          }

        } else {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 未获取到任务奖励列表`,
            type: "warning",
          });
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 领取蟠桃园任务奖励完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 领取蟠桃园任务奖励失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量领取蟠桃园任务奖励结束");
  };

  /**
   * 一键灯神扫荡
   */
  const batchGenieSweep = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始灯神扫荡: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 获取最新角色信息
        const roleInfoRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "role_getroleinfo",
          {},
          5000
        );
        
        // 解析灯神进度和扫荡券
        const role = roleInfoRes?.role || roleInfoRes?.data?.role || {};
        const genieData = role.genie || {};
        // 扫荡券 ID 1021
        const sweepTicketCount = role.items?.[1021]?.quantity || 0;

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 当前扫荡券数量: ${sweepTicketCount}`,
          type: "info",
        });

        if (sweepTicketCount <= 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 扫荡券不足，停止扫荡`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "completed";
          return;
        }

        // 计算最高层数
        // 1-4: 魏蜀吴群 (0-16 -> 1-17层)
        // 5: 深海 (0-9 -> 1-10层)
        let maxLayer = -1;
        let bestGenieId = -1;

        // 检查魏蜀吴群 (1-4)
        for (let i = 1; i <= 4; i++) {
          if (genieData[i] !== undefined) {
            // 数据值 0 代表 1 层? 用户说 0-16 代表 1-17 层
            // 假设 genieData[i] 是已通过的层数索引
            const currentLayer = genieData[i] + 1;
            if (currentLayer > maxLayer) {
              maxLayer = currentLayer;
              bestGenieId = i;
            }
          }
        }

        if (bestGenieId === -1) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 未找到可扫荡的灯神关卡`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "completed";
          return;
        }

        const genieNames = { 1: "魏国", 2: "蜀国", 3: "吴国", 4: "群雄", 5: "深海" };
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 扫荡: ${genieNames[bestGenieId]}灯神 (第${maxLayer}层)`,
          type: "info",
        });

        // 开始扫荡
        let remainingTickets = sweepTicketCount;
        
        while (remainingTickets > 0 && !shouldStop.value) {
          const sweepCnt = Math.min(remainingTickets, 20);
          
          try {
            const res = await tokenStore.sendMessageWithPromise(
              tokenId,
              "genie_sweep",
              { 
                genieId: bestGenieId,
                sweepCnt: sweepCnt 
              },
              5000
            );

            const ok = res && (res.role || res.role.items);
            
            if (ok) {
               addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 扫荡成功 ${sweepCnt} 次`,
                type: "success",
              });
              remainingTickets = res.role.items?.[1021]?.quantity || 0;
            } else {
               addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 扫荡失败: ${res.hint || "未知错误"}`,
                type: "error",
              });
              break; // 失败则停止
            }
          } catch (err) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 扫荡请求异常: ${err.message}`,
              type: "error",
            });
            break;
          }

          if (remainingTickets > 0) {
             await new Promise((r) => setTimeout(r, delayConfig.action));
          }
        }

        // 刷新信息
        await tokenStore.sendMessage(tokenId, "role_getroleinfo");
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 灯神扫荡完成 ===`,
          type: "success",
        });

      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `灯神扫荡失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("一键灯神扫荡结束");
  };

  const batchOpenBox = async (isScheduledTask = false) => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    const boxType = isScheduledTask
      ? batchSettings.defaultBoxType
      : helperSettings.boxType;
    const totalCount = isScheduledTask
      ? batchSettings.boxCount
      : helperSettings.count;
    const batches = Math.floor(totalCount / 10);
    const remainder = totalCount % 10;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始批量开箱: ${token.name} ===`,
          type: "info",
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 宝箱类型: ${boxNames[boxType]}, 数量: ${totalCount}`,
          type: "info",
        });

        await ensureConnection(tokenId);

        for (let i = 0; i < batches && !shouldStop.value; i++) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "item_openbox",
            { itemId: boxType, number: 10 },
            5000,
          );
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 开箱进度: ${(i + 1) * 10}/${totalCount}`,
            type: "info",
          });
          await new Promise((r) => setTimeout(r, delayConfig.action));
        }

        if (remainder > 0 && !shouldStop.value) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "item_openbox",
            { itemId: boxType, number: remainder },
            5000,
          );
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 开箱进度: ${totalCount}/${totalCount}`,
            type: "info",
          });
        }
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "item_batchclaimboxpointreward",
        );
        await new Promise((r) => setTimeout(r, delayConfig.action));
        await tokenStore.sendMessage(tokenId, "role_getroleinfo");
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 开箱完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `开箱失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量开箱结束");
  };

  /**
   * 批量钓鱼
   */
  const batchFish = async (isScheduledTask = false) => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    const fishType = isScheduledTask
      ? batchSettings.defaultFishType
      : helperSettings.fishType;
    const totalCount = isScheduledTask
      ? batchSettings.fishCount
      : helperSettings.count;
    const batches = Math.floor(totalCount / 10);
    const remainder = totalCount % 10;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始批量钓鱼: ${token.name} ===`,
          type: "info",
        });
        
        await ensureConnection(tokenId);

        // 检查鱼竿数量
        let role = tokenStore.gameData?.roleInfo?.role;
        if (!role) {
           try {
             const roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
             role = roleInfo?.role;
           } catch {}
        }
        // 普通鱼竿: 1011, 黄金鱼竿: 1012
        const rodId = fishType === 1 ? 1011 : 1012;
        const rodCount = role?.items?.[rodId]?.quantity || 0;

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 鱼竿类型: ${fishNames[fishType]}, 目标数量: ${totalCount}, 当前库存: ${rodCount}`,
          type: "info",
        });

        let availableCount = totalCount;
        if (rodCount < totalCount) {
             addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 库存不足 (${rodCount} < ${totalCount})，将仅消耗现有库存`,
                type: "warning",
             });
             availableCount = rodCount;
        }

        if (availableCount <= 0) {
            addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 没有可用的鱼竿，停止任务`,
                type: "warning",
            });
            tokenStatus.value[tokenId] = "completed";
            return;
        }

        const batches = Math.floor(availableCount / 10);
        const remainder = availableCount % 10;

        for (let i = 0; i < batches && !shouldStop.value; i++) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "artifact_lottery",
            { type: fishType, lotteryNumber: 10, newFree: true },
            5000,
          );
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 钓鱼进度: ${(i + 1) * 10}/${availableCount}`,
            type: "info",
          });

          // 每5轮（50次）后，重新校验鱼竿数量
          if ((i + 1) % 5 === 0 && i < batches - 1) {
             try {
                const roleRes = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "role_getroleinfo",
                  {},
                  5000,
                );
                const currentRole = roleRes?.role || roleRes?.data?.role;
                if (currentRole) {
                    const currentRodCount = currentRole.items?.[rodId]?.quantity || 0;
                    
                    // 剩余需要的次数 (不包括当前这轮，因为i已经执行完了，所以剩余次数是 (batches - 1 - i) * 10 + remainder)
                    // 但实际上我们只需要知道下一轮是否有足够的鱼竿
                    // 如果当前库存少于10，说明下一轮可能不够，或者整个任务不够
                    // 重新计算 availableCount 可能会比较复杂，因为循环是基于 batches
                    
                    if (currentRodCount < 10) {
                        addLog({
                            time: new Date().toLocaleTimeString(),
                            message: `${token.name} 同步后发现鱼竿不足 (${currentRodCount} < 10)，停止后续批量任务`,
                            type: "warning",
                        });
                        // 强制停止
                        break; 
                    }
                }
             } catch (e) {
                 // ignore
             }
          }

          await new Promise((r) => setTimeout(r, delayConfig.action));
        }

        if (remainder > 0 && !shouldStop.value) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "artifact_lottery",
            { type: fishType, lotteryNumber: remainder, newFree: true },
            5000,
          );
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 钓鱼进度: ${availableCount}/${availableCount}`,
            type: "info",
          });
        }
        // 自动领取鱼竿累计奖励
        try {
           const roleRes = await tokenStore.sendMessageWithPromise(
             tokenId,
             "role_getroleinfo",
             {},
             5000,
           );
           const currentRole = roleRes?.role || roleRes?.data?.role;
           if (currentRole) {
              const points = currentRole.statistics?.["artifact:point"] || 0;
              const exchangeCount = Math.floor(points / 20);
              
              if (exchangeCount > 0) {
                 addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 检测到鱼竿累计使用 ${points}，开始领取 ${exchangeCount} 次累计奖励`,
                    type: "info",
                 });
                 
                 for (let k = 0; k < exchangeCount && !shouldStop.value; k++) {
                    try {
                       await tokenStore.sendMessageWithPromise(
                         tokenId,
                         "artifact_exchange",
                         {},
                         3000
                       );
                       // 稍微延迟，避免请求过快
                       await new Promise((r) => setTimeout(r, 500)); 
                    } catch (err) {
                       addLog({
                          time: new Date().toLocaleTimeString(),
                          message: `${token.name} 领取累计奖励失败 (第${k+1}次): ${err.message}`,
                          type: "warning",
                       });
                       break; // 如果出错可能是不满足条件，停止领取
                    }
                 }
                 addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 累计奖励领取结束`,
                    type: "success",
                 });
              }
           }
        } catch (e) {
           addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 检查累计奖励失败: ${e.message}`,
              type: "warning",
           });
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} === 钓鱼完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `钓鱼失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量钓鱼结束");
  };

  /**
   * 批量招募
   */
  const batchRecruit = async (isScheduledTask = false) => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    const totalCount = isScheduledTask
      ? batchSettings.recruitCount
      : helperSettings.count;
    const batches = Math.floor(totalCount / 10);
    const remainder = totalCount % 10;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始批量招募: ${token.name} ===`,
          type: "info",
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 招募数量: ${totalCount}`,
          type: "info",
        });

        await ensureConnection(tokenId);

        for (let i = 0; i < batches && !shouldStop.value; i++) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "hero_recruit",
            { recruitType: 1, recruitNumber: 10 },
            5000,
          );
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `招募进度: ${(i + 1) * 10}/${totalCount}`,
            type: "info",
          });
          await new Promise((r) => setTimeout(r, delayConfig.action));
        }

        if (remainder > 0 && !shouldStop.value) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "hero_recruit",
            { recruitType: 1, recruitNumber: remainder },
            5000,
          );
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `招募进度: ${totalCount}/${totalCount}`,
            type: "info",
          });
        }

        await tokenStore.sendMessage(tokenId, "role_getroleinfo");
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 招募完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `招募失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量招募结束");
  };

  const batchActInvest = async () => {
    if (selectedTokens.value.length === 0) return;

    if (!ACT_INVEST.cmd) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message:
          "消耗活动道具投放：协议未配置，请先用「投放使用协议监控」脚本抓包并填入 tasksItem.js 的 ACT_INVEST 常量",
        type: "error",
      });
      message.error("投放功能未配置，见执行日志");
      return;
    }

    isRunning.value = true;
    shouldStop.value = false;

    const totalCount = helperSettings.investCount;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始消耗活动道具投放: ${token.name} ===`,
          type: "info",
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 投放数量: ${totalCount}（协议: ${ACT_INVEST.cmd}，道具ID:${ACT_INVEST.itemId}）`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 拉取最新背包并统计道具持有量（兼容 role.items 与 roleInfo.role.items 层级）
        const roleRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "role_getroleinfo",
          {},
          5000,
        );
        const items =
          roleRes?.role?.items ??
          roleRes?.roleInfo?.role?.items ??
          roleRes?.roleInfo?.items ??
          roleRes?.items ??
          null;
        const countItem = (itemId) => {
          if (!itemId) return null;
          if (!items) return null;
          if (Array.isArray(items)) {
            const hit = items.find(
              (it) => Number(it?.id ?? it?.itemId) === Number(itemId),
            );
            if (!hit) return 0;
            return Number(hit.num ?? hit.count ?? hit.quantity ?? 0);
          }
          if (typeof items === "object") {
            const hit = items[itemId] ?? items[String(itemId)];
            if (hit == null) return 0;
            if (typeof hit === "object")
              return Number(hit.num ?? hit.count ?? hit.quantity ?? 0);
            return Number(hit) || 0;
          }
          return null;
        };

        // 库存校验：实际投放 = min(输入数量, 背包持有量, 3000)
        const owned = countItem(ACT_INVEST.itemId);
        if (owned != null) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 背包持有道具(ID:${ACT_INVEST.itemId}) ${owned} 个`,
            type: "info",
          });
        }
        // ID 配置可能不对（查到 0 个）：dump 背包清单辅助定位真实道具ID
        if (owned != null && owned <= 0 && items) {
          let entries = [];
          if (Array.isArray(items)) {
            entries = items.map((it) => [
              Number(it?.id ?? it?.itemId),
              Number(it?.num ?? it?.count ?? it?.quantity ?? 0),
            ]);
          } else if (typeof items === "object") {
            entries = Object.entries(items).map(([id, val]) => [
              Number(id),
              Number(
                typeof val === "object"
                  ? (val?.num ?? val?.count ?? val?.quantity ?? 0)
                  : val,
              ) || 0,
            ]);
          }
          const list = entries
            .filter(([id, num]) => Number.isFinite(id) && id > 0 && num > 0)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 60)
            .map(([id, num]) => `${id}:${num}`)
            .join("，");
          if (list) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 背包道具清单（数量降序，找投放道具的真实ID）: ${list}`,
              type: "warning",
            });
          }
        }
        const useCount =
          owned != null && owned >= 0
            ? Math.min(totalCount, owned, 3000)
            : Math.min(totalCount, 3000);
        if (useCount <= 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 没有投放道具（ID:${ACT_INVEST.itemId}），跳过`,
            type: "warning",
          });
        } else {
          if (useCount < totalCount) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 背包数量不足，实际投放 ${useCount}`,
              type: "warning",
            });
          }
          await tokenStore.sendMessageWithPromise(
            tokenId,
            ACT_INVEST.cmd,
            ACT_INVEST.paramsFn(useCount),
            5000,
          );
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 投放 ${useCount} 个 ✓`,
            type: "success",
          });
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 投放完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `投放失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("消耗活动道具投放结束");
  };

  const batchOpenBoxByPoints = async (isScheduledTask = false) => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    const targetPoints = isScheduledTask
      ? batchSettings.targetBoxPoints
      : helperSettings.targetPoints;

    const boxPriority = [
      { id: 2001, name: "木质宝箱", points: 1, reserve: 200 },
      { id: 2002, name: "青铜宝箱", points: 10, reserve: 0 },
      { id: 2003, name: "黄金宝箱", points: 20, reserve: 0 },
      { id: 2004, name: "铂金宝箱", points: 50, reserve: 0 },
    ];

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始按积分开箱: ${token.name} ===`,
          type: "info",
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 目标积分: ${targetPoints}`,
          type: "info",
        });

        await ensureConnection(tokenId);

        const roleInfoRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "role_getroleinfo",
          {},
          5000,
        );
        const role = roleInfoRes?.role || roleInfoRes?.data?.role || {};
        const items = role.items || {};

        const boxInventory = {};
        let totalAvailablePoints = 0;

        for (const box of boxPriority) {
          const count = items[box.id]?.quantity || 0;
          boxInventory[box.id] = count;
          totalAvailablePoints += count * box.points;
        }

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 箱子库存: 木质=${boxInventory[2001]}, 青铜=${boxInventory[2002]}, 黄金=${boxInventory[2003]}, 铂金=${boxInventory[2004]}`,
          type: "info",
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 可获得总积分: ${totalAvailablePoints}`,
          type: "info",
        });

        if (totalAvailablePoints < targetPoints) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 积分不足! 需要 ${targetPoints}, 可获得 ${totalAvailablePoints}`,
            type: "error",
          });
          tokenStatus.value[tokenId] = "failed";
          return;
        }

        const boxToOpen = {};
        let remainingPoints = targetPoints;

        const woodenAvailable = boxInventory[2001] - 200;
        if (woodenAvailable >= 10) {
          const woodenPoints = woodenAvailable * 1;
          const pointsNeeded = Math.min(woodenPoints, remainingPoints);
          let woodenToOpen = Math.min(pointsNeeded, woodenAvailable);
          woodenToOpen = Math.floor(woodenToOpen / 10) * 10;
          if (woodenToOpen === 0 && woodenAvailable >= 10 && pointsNeeded > 0) {
            woodenToOpen = 10;
          }
          
          if (woodenToOpen >= 10) {
            boxToOpen[2001] = woodenToOpen;
            remainingPoints -= woodenToOpen * 1;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 计划开 木质宝箱: ${woodenToOpen} 个 (积分: ${woodenToOpen})`,
              type: "info",
            });
          }
        }

        if (remainingPoints > 0) {
          const bronzeAvailable = Math.floor(boxInventory[2002] / 10) * 10;
          const goldAvailable = Math.floor(boxInventory[2003] / 10) * 10;
          const platinumAvailable = Math.floor(boxInventory[2004] / 10) * 10;
          const woodenTotal = Math.floor(boxInventory[2001] / 10) * 10;

          let bestResult = null;
          let minWaste = Infinity;

          for (let bronze = 0; bronze <= bronzeAvailable; bronze += 10) {
            const bronzePoints = bronze * 10;
            if (bronzePoints > remainingPoints) break;
            
            for (let gold = 0; gold <= goldAvailable; gold += 10) {
              const goldPoints = gold * 20;
              if (bronzePoints + goldPoints > remainingPoints) break;
              
              const afterBronzeGold = remainingPoints - bronzePoints - goldPoints;
              
              for (let platinum = 0; platinum <= platinumAvailable; platinum += 10) {
                const platinumPoints = platinum * 50;
                if (platinumPoints > afterBronzeGold) break;
                
                const afterPlatinum = afterBronzeGold - platinumPoints;
                
                let wooden = 0;
                if (afterPlatinum > 0) {
                  wooden = Math.ceil(afterPlatinum / 10) * 10;
                  if (wooden > woodenTotal || wooden > 100) continue;
                }
                
                const totalPoints = bronzePoints + goldPoints + platinumPoints + wooden;
                const waste = totalPoints - targetPoints;
                
                if (waste >= 0 && waste < minWaste) {
                  minWaste = waste;
                  bestResult = { bronze, gold, platinum, wooden, totalPoints };
                  if (waste === 0) break;
                }
              }
              if (minWaste === 0) break;
            }
            if (minWaste === 0) break;
          }

          if (bestResult) {
            if (bestResult.bronze > 0) {
              boxToOpen[2002] = bestResult.bronze;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 计划开 青铜宝箱: ${bestResult.bronze} 个 (积分: ${bestResult.bronze * 10})`,
                type: "info",
              });
            }
            if (bestResult.gold > 0) {
              boxToOpen[2003] = bestResult.gold;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 计划开 黄金宝箱: ${bestResult.gold} 个 (积分: ${bestResult.gold * 20})`,
                type: "info",
              });
            }
            if (bestResult.platinum > 0) {
              boxToOpen[2004] = bestResult.platinum;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 计划开 铂金宝箱: ${bestResult.platinum} 个 (积分: ${bestResult.platinum * 50})`,
                type: "info",
              });
            }
            if (bestResult.wooden > 0) {
              boxToOpen[2001] = (boxToOpen[2001] || 0) + bestResult.wooden;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 计划开 木质宝箱: ${bestResult.wooden} 个 (积分: ${bestResult.wooden})`,
                type: "info",
              });
            }
            remainingPoints = 0;
          }
        }

        for (const box of boxPriority) {
          if (shouldStop.value) break;

          const count = boxToOpen[box.id] || 0;
          if (count <= 0) continue;

          const batches = Math.floor(count / 10);
          const remainder = count % 10;

          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 开始开 ${box.name}: ${count} 个`,
            type: "info",
          });

          for (let i = 0; i < batches && !shouldStop.value; i++) {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "item_openbox",
              { itemId: box.id, number: 10 },
              5000,
            );
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} ${box.name} 开箱进度: ${(i + 1) * 10}/${count}`,
              type: "info",
            });
            await new Promise((r) => setTimeout(r, delayConfig.action));
          }

          if (remainder > 0 && !shouldStop.value) {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "item_openbox",
              { itemId: box.id, number: remainder },
              5000,
            );
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} ${box.name} 开箱进度: ${count}/${count}`,
              type: "info",
            });
          }
        }

        await tokenStore.sendMessage(tokenId, "role_getroleinfo");
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 按积分开箱完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `按积分开箱失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("按积分开箱结束");
  };

  /**
   * 兑换码批量领取（2026-10-17 抓包）：system_claimcdkreward { key, platformType: "h5" }
   * 游戏里只能单个兑换；这里按顺序逐个提交，无效/已用过的码服务器会拒绝，不影响后续码。
   * @param {string[]} codes 兑换码数组（调用方已按中英文逗号拆分并去空格）
   */
  const batchClaimCdkey = async (codes) => {
    const list = (Array.isArray(codes) ? codes : [])
      .map((code) => String(code || "").trim())
      .filter(Boolean);
    if (!list.length) {
      message.warning("请先输入兑换码");
      return;
    }
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);
      const log = (text, type = "info") =>
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} ${text}`,
          type,
        });

      try {
        log(`=== 开始兑换码领取（共 ${list.length} 个） ===`);
        await ensureConnection(tokenId);

        let successCount = 0;
        for (const code of list) {
          if (shouldStop.value) break;
          try {
            const res = await tokenStore.sendMessageWithPromise(
              tokenId,
              "system_claimcdkreward",
              { key: code, platformType: "h5" },
              8000,
            );
            const rewards = (res?.reward || res?.body?.reward || [])
              .map((item) => `${item.itemId}×${item.value}`)
              .join("，");
            successCount++;
            log(`兑换码 ${code} 兑换成功${rewards ? `：${rewards}` : ""}`, "success");
          } catch (error) {
            // 无效码 / 已兑换 / 过期都属正常业务拒绝
            log(`兑换码 ${code} 兑换失败：${error.message}`, "warning");
          }
          await new Promise((r) => setTimeout(r, 400));
        }

        log(`兑换码领取完成：成功 ${successCount}/${list.length}`, successCount > 0 ? "success" : "warning");
        tokenStatus.value[tokenId] = "completed";
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        log(`兑换码领取失败: ${error.message}`, "error");
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("兑换码领取结束");
  };


  /**
   * 批量江湖黑市购买 + 金砖商店金砖回馈免费领取
   * 免费项（黑市福利、金砖回馈）不进勾选项，直接自动领取；勾选项只放要花金砖的商品。
   * @param {Object} options
   * @param {number[]} options.marketIndexes 要购买的江湖黑市 goodsIndex 列表（付费项）
   * @param {Array} options.marketGoods 江湖黑市商品信息（弹窗已拉取，含免费项与 claimed 状态）
   * @param {Object|null} options.goldShopInfo 金砖商店 goldsIndex 0 商品信息（免费回馈）
   * @param {number} [options.marketActId=9] 江湖黑市活动 id
   * @param {number} [options.goldShopActId=5] 金砖商店活动 id
   */
  const batchBlackMarketPurchase = async ({
    marketIndexes,
    marketGoods = [],
    goldShopInfo = null,
    marketActId = 9,
    goldShopActId = 5,
  }) => {
    const indexes = (Array.isArray(marketIndexes) ? marketIndexes : []).filter(
      (v) => Number.isInteger(Number(v)),
    );
    // 免费项（黑市福利等 price 0）自动领取，不需勾选
    const freeMarketGoods = marketGoods.filter(
      (g) => Number(g.price) === 0 && !g.claimed,
    );
    const goldShopPending = !goldShopInfo?.claimed;
    if (!indexes.length && !freeMarketGoods.length && !goldShopPending) {
      message.warning("本期商品都已领取/购买过，没有可执行项");
      return;
    }
    if (selectedTokens.value.length === 0) return;

    // 购买失败的服务端返回码 → 易读文案（1100010 = 本期已购买过/限购已满，2026-10-24 实测）
    const STORE_BUY_ERROR_HINTS = {
      1100010: "本期已购买过（限购已满）",
      400010: "金砖不足",
      20002: "当前状态不可购买",
      400340: "请求过于频繁，稍后重试",
      200400: "请求过于频繁，稍后重试",
    };
    const describeBuyError = (error) => {
      const raw = String(error?.message || error || "未知错误");
      const matched = raw.match(/(\d{4,})/);
      const code = matched ? Number(matched[1]) : NaN;
      return STORE_BUY_ERROR_HINTS[code] || raw;
    };

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);
      const log = (text, type = "info") =>
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} ${text}`,
          type,
        });

      try {
        const freePending = freeMarketGoods.length + (goldShopPending ? 1 : 0);
        const total = indexes.length + freePending;
        log(`=== 开始江湖黑市购买（付费 ${indexes.length} 项 + 免费 ${freePending} 项，共 ${total} 项） ===`);
        await ensureConnection(tokenId);

        let successCount = 0;
        let skipCount = 0;
        const buy = async (activityId, goodsIndex, title, rewardText, alreadyHint) => {
          try {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "activity_buystoregoods",
              { activityId: Number(activityId), goodsIndex: Number(goodsIndex), buyNum: 1 },
              8000,
            );
            successCount++;
            log(`${title} 成功${rewardText ? `：${rewardText}` : ""}`, "success");
            return true;
          } catch (error) {
            // 已购买/限购已满/金砖不足都属正常业务拒绝，跳过继续
            skipCount++;
            const hint = describeBuyError(error);
            const alreadyBought = hint === STORE_BUY_ERROR_HINTS[1100010];
            log(`${title} 跳过：${alreadyBought && alreadyHint ? alreadyHint : hint}`, "warning");
            return false;
          }
        };

        // 1) 免费黑市项直接领取（黑市福利等）
        for (const goods of freeMarketGoods) {
          if (shouldStop.value) break;
          await buy(
            marketActId,
            goods.index,
            `江湖黑市·${goods.title}（免费）`,
            goods.rewardText,
            "本期已领取过",
          );
          await new Promise((r) => setTimeout(r, 400));
        }

        // 2) 勾选的付费商品逐个购买（已购满/金砖不足属业务拒绝，跳过继续）
        for (const index of indexes) {
          if (shouldStop.value) break;
          const goods = marketGoods.find((g) => Number(g.index) === Number(index));
          const title = goods ? goods.title : `商品${index}`;
          await buy(
            marketActId,
            index,
            `江湖黑市·${title}${goods && goods.price > 0 ? `（${goods.price} 金砖）` : ""}`,
            goods?.rewardText,
          );
          await new Promise((r) => setTimeout(r, 500));
        }

        // 3) 金砖商店金砖回馈免费领取（goodsIndex 0，已经领过则跳过）
        if (!shouldStop.value) {
          if (goldShopInfo?.claimed) {
            log("金砖回馈本期已领取过，跳过");
          } else {
            await buy(
              goldShopActId,
              0,
              "金砖商店·金砖回馈（免费）",
              goldShopInfo?.rewardText || "金砖×200",
              "本期已领取过",
            );
          }
        }

        log(
          `江湖黑市购买完成：成功 ${successCount} 项${skipCount ? `，跳过 ${skipCount} 项` : ""}`,
          successCount > 0 ? "success" : "warning",
        );
        tokenStatus.value[tokenId] = "completed";
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        log(`江湖黑市购买失败: ${error.message}`, "error");
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("江湖黑市购买结束");
  };

  /**
   * 批量设置黑市「采购清单」（游戏内采购清单设置，按账号保存在服务端）。
   * 协议：store_setpurchase {purchaseCnt, purchaseItemList:[{itemId, discount}]}
   * 响应：store_setpurchaseresp（原样回显清单）
   * @param {Object} options
   * @param {Array<{itemId:number, discount:number}>} options.items 采购商品与折扣条件
   * @param {number} [options.purchaseCnt=2] 预计采购总次数（1~15）
   */
  const batchSetBlackMarketPurchaseList = async ({ items = [], purchaseCnt = 2 } = {}) => {
    const list = (Array.isArray(items) ? items : [])
      .map((it) => ({
        itemId: Number(it?.itemId),
        discount: Number(it?.discount),
      }))
      .filter(
        (it) =>
          Number.isFinite(it.itemId) &&
          it.itemId > 0 &&
          Number.isFinite(it.discount) &&
          it.discount > 0,
      );
    const cnt = Math.min(
      BLACK_MARKET_PURCHASE_MAX_COUNT,
      Math.max(1, Math.round(Number(purchaseCnt) || BLACK_MARKET_PURCHASE_DEFAULT_COUNT)),
    );
    if (!list.length) {
      message.warning("请至少保留一项采购商品");
      return;
    }
    if (selectedTokens.value.length === 0) return;

    const summary = list
      .map((it) => {
        const meta = BLACK_MARKET_PURCHASE_ITEMS.find((x) => x.itemId === it.itemId);
        return `${meta?.title || `物品${it.itemId}`} ${it.discount} 折`;
      })
      .join("、");

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);
      const log = (text, type = "info") =>
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} ${text}`,
          type,
        });

      try {
        log(`=== 开始设置黑市采购清单（${list.length} 项，预计采购 ${cnt} 次） ===`);
        await ensureConnection(tokenId);
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "store_setpurchase",
          { purchaseCnt: cnt, purchaseItemList: list },
          10000,
        );
        log(`黑市采购清单设置成功：${summary}，预计采购 ${cnt} 次`, "success");
        tokenStatus.value[tokenId] = "completed";
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        log(`黑市采购清单设置失败：${error.message}`, "error");
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("黑市采购清单设置完成");
  };

  return {
    batchOpenBox,
    batchOpenBoxByPoints,
    batchClaimBoxPointReward,
    batchFish,
    batchRecruit,
    batchActInvest,
    batchHeroUpgrade,
    batchFishSpiritUpgrade,
    batchBookUpgrade,
    batchClaimStarRewards,
    batchMarkMailRead,
    batchDeleteReadMails,
    batchClaimPeachTasks,
    batchGenieSweep,
    batchClaimCdkey,
    batchBlackMarketPurchase,
    batchSetBlackMarketPurchaseList,
  };
}
