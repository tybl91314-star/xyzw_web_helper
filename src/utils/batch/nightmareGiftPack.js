/**
 * 十殿精选礼包（免费档位）领取
 *
 * 协议依据（2026-11-23 抓包）：
 *   activity_claimrolluppack {"id":17}
 *   → resp { role:{items:{"1022":{quantity:216547}}, statistics:{"night:mare:buy:17":1} },
 *            reward:[{type:3,itemId:1022,value:100}] }
 * 其中 id 是礼包档位配置 ID，免费档位的价格字段为 0。
 *
 * 安全策略：只领「服务端配置明确标价 0 / 标记 free」的档位，绝不尝试付费档位；
 * 配置探测不到时，只回落到日志已验证过的免费档位（17），不做盲扫。
 */

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** 价格字段（出现 0 视为免费档位） */
const PRICE_FIELDS = [
  "price",
  "cost",
  "rmb",
  "money",
  "payMoney",
  "payPrice",
  "buyPrice",
  "chargePrice",
  "needMoney",
  "needRmb",
];

/** 免费标记字段（true 视为免费档位） */
const FREE_FLAGS = ["free", "isFree", "freeFlag", "isFreeGift", "freeGift", "isFreePack"];

/** 档位 ID 字段 */
const ID_FIELDS = ["id", "confId", "cfgId", "packId", "giftId", "rollupId", "libaoId", "rollId"];

/** 只有路径看起来和礼包有关时才认定为礼包档位，避免把商店免费商品当礼包 */
const PACK_PATH_RE = /(roll|pack|gift|libao|礼包|present)/i;

/** 已购买记录的统计键：night:mare:buy:<id> */
const BUY_STAT_RE = /^night:mare:buy:(\d+)$/;

const ITEM_NAMES = Object.freeze({
  1022: "白玉",
});

const pickInt = (record, fields) => {
  for (const field of fields) {
    const raw = record?.[field];
    if (typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0) return raw;
    if (typeof raw === "string" && /^\d+$/.test(raw.trim())) return Number(raw.trim());
  }
  return null;
};

const isFreeEntry = (record) => {
  if (!isPlainObject(record)) return false;
  for (const flag of FREE_FLAGS) {
    if (record[flag] === true) return true;
  }
  for (const field of PRICE_FIELDS) {
    const raw = record[field];
    if (raw === undefined || raw === null || raw === "") continue;
    const price = Number(raw);
    if (Number.isFinite(price) && price === 0) return true;
  }
  return false;
};

/**
 * 从任意协议响应里扫出「免费礼包档位 ID」
 * @param {any} payload 协议响应
 * @returns {number[]} 升序档位 ID
 */
export function collectFreePackIds(payload) {
  const found = new Set();
  const seen = new WeakSet();

  const walk = (node, path, depth) => {
    if (node === null || node === undefined || depth > 9) return;
    if (Array.isArray(node)) {
      node.forEach((item, index) => {
        if (isPlainObject(item)) {
          const id = pickInt(item, ID_FIELDS);
          if (id != null && isFreeEntry(item) && PACK_PATH_RE.test(path)) found.add(id);
        }
        walk(item, `${path}[${index}]`, depth + 1);
      });
      return;
    }
    if (isPlainObject(node)) {
      if (seen.has(node)) return;
      seen.add(node);
      // 配置也可能是「以序号为 key 的对象」（{"1":{...},"2":{...}}），对象本身也要判一次
      const id = pickInt(node, ID_FIELDS);
      if (id != null && isFreeEntry(node) && PACK_PATH_RE.test(path)) found.add(id);
      for (const [key, value] of Object.entries(node)) {
        walk(value, `${path}.${key}`, depth + 1);
      }
    }
  };

  walk(payload, "", 0);
  return [...found].sort((a, b) => a - b);
}

/**
 * 从角色统计里读出「已购买过的礼包档位」
 * @param {object} role role_getroleinfo 的 role
 * @returns {Set<number>}
 */
export function collectBoughtPackIds(role) {
  const ids = new Set();
  const stats = role?.statistics;
  if (!isPlainObject(stats)) return ids;
  for (const [key, value] of Object.entries(stats)) {
    const matched = BUY_STAT_RE.exec(key);
    if (!matched) continue;
    if (Number(value) > 0) ids.add(Number(matched[1]));
  }
  return ids;
}

/** 把 reward 数组格式化成「白玉×100、物品123×1」 */
export function formatPackReward(reward) {
  if (!Array.isArray(reward) || !reward.length) return "";
  const parts = reward.map((entry) => {
    const itemId = Number(entry?.itemId);
    const value = Number(entry?.value ?? 1);
    const name = ITEM_NAMES[itemId] || `物品${itemId}`;
    return `${name}×${Number.isFinite(value) ? value : 1}`;
  });
  return `：${parts.join("、")}`;
}

/** 已由日志验证过的免费档位（配置探测失败时的兜底，不盲扫付费档） */
export const DEFAULT_FREE_PACK_IDS = Object.freeze([17]);

/**
 * 领取十殿精选礼包里的免费档位
 * @param {object} options
 * @param {(cmd:string, params:object, timeout?:number)=>Promise<any>} options.send
 * @param {(text:string, type?:string)=>void} [options.log]
 * @param {()=>boolean} [options.shouldStop]
 * @param {()=>Promise<void>} [options.delay]
 * @param {number[]} [options.fallbackIds] 配置探测不到时使用的已知免费档位
 * @returns {Promise<{claimed:number, skipped:number, failed:number, ids:number[]}>}
 */
export async function runNightmareGiftPack({
  send,
  log = () => {},
  shouldStop = () => false,
  delay = async () => {},
  fallbackIds = DEFAULT_FREE_PACK_IDS,
}) {
  const checkStop = () => {
    if (shouldStop()) throw new Error("任务已停止");
  };

  // 1) 角色信息：只用于识别「本周已领过的档位」，读不到不影响领取
  let bought = new Set();
  try {
    const resp = await send("role_getroleinfo", {}, 15000);
    const role = resp?.role ?? resp?.body?.role ?? null;
    bought = collectBoughtPackIds(role);
  } catch (error) {
    log(`读取角色统计失败，跳过已领预判：${error.message}`, "warning");
  }
  checkStop();

  // 2) 从服务端配置识别免费档位（活动配置 + 十殿信息，两处都试）
  const freeIds = new Set();
  for (const cmd of ["activity_get", "nightmare_getroleinfo"]) {
    try {
      const resp = await send(cmd, {}, 15000);
      collectFreePackIds(resp).forEach((id) => freeIds.add(id));
    } catch (error) {
      // 单个接口拿不到不影响另一个
    }
    await delay();
    checkStop();
  }

  let candidates = [...freeIds].sort((a, b) => a - b);
  if (!candidates.length) {
    // 配置里没暴露免费档位时，只用已验证过的免费档位兜底，不盲扫付费档（不额外打日志）
    candidates = [...fallbackIds].filter((id) => Number.isSafeInteger(id) && id > 0);
  } else {
    log(`识别到免费档位：${candidates.map((id) => `id=${id}`).join("、")}`, "info");
  }

  if (bought.size) {
    log(`今天已购买过的档位：${[...bought].map((id) => `id=${id}`).join("、")}`, "info");
  }

  const pending = candidates.filter((id) => !bought.has(id));
  if (!pending.length) {
    log("免费档位都已领取过，无需操作", "info");
    return { claimed: 0, skipped: candidates.length, failed: 0, ids: [] };
  }

  // 3) 逐档领取
  let claimed = 0;
  let failed = 0;
  const doneIds = [];
  for (const id of pending) {
    checkStop();
    try {
      const resp = await send("activity_claimrolluppack", { id }, 15000);
      const data = resp?.body ?? resp ?? {};
      claimed += 1;
      doneIds.push(id);
      const left = Number(data?.role?.items?.["1022"]?.quantity);
      const tail = Number.isFinite(left) ? `，当前白玉 ${left}` : "";
      log(`免费礼包 id=${id} 领取成功${formatPackReward(data?.reward)}${tail}`, "success");
    } catch (error) {
      if (shouldStop()) throw error;
      failed += 1;
      log(`免费礼包 id=${id} 领取失败：${error.message}`, "warning");
    }
    await delay();
  }

  if (!claimed) {
    log("没有成功领取任何免费礼包", failed ? "warning" : "info");
  }
  return { claimed, skipped: 0, failed, ids: doneIds };
}
