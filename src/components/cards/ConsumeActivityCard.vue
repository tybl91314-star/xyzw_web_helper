<template>
  <div class="status-card consume-activity-card">
    <div class="card-header">
      <span class="icon">💰</span>
      <span class="title">消耗活动助手</span>
      <div class="header-actions">
        <n-button size="tiny" quaternary @click="refreshAll(false)" :disabled="running">🔄 刷新</n-button>
        <n-button size="tiny" quaternary @click="toggleLog">📜 日志</n-button>
      </div>
    </div>

    <div class="card-content" v-if="tokenId">
      <!-- 资源 -->
      <div class="ca-mod">
        <div class="ca-ttl">📦 资源</div>
        <div class="ca-res2">
          <div>🎁 普通道具<b>{{ fmt(actNormCount) }}</b></div>
          <div>🏆 金道具<b>{{ fmt(actGoldCount) }}</b></div>
        </div>
        <div class="ca-res2" style="margin-top: 4px">
          <div title="已用=已领取档位的道具获取量(服务端领取记录×奖励表) - 现有持有(实时背包)">💥 出金率<b>{{ goldRateText }}</b></div>
          <div><img :src="DIAMOND_ICON" class="ca-ico" alt="">金砖<b>{{ fmt(diamond) }}</b></div>
        </div>
      </div>

      <!-- 高级捕获 -->
      <div class="ca-mod">
        <div class="ca-ttl"><img :src="ico(1012)" class="ca-tico" alt="">高级捕获</div>
        <div class="ca-prow">
          <div class="ca-bar"><i :style="{ width: barPct(TASK.CAPTURE) + '%' }" :class="{ done: barDone(TASK.CAPTURE) }"></i></div>
          <span class="ca-num"><b>{{ fmt(cur(TASK.CAPTURE)) }}</b>/{{ fmt(tierGoal(TASK.CAPTURE)) }}次</span>
        </div>
        <div class="ca-act">
          <span class="ca-stock">现有：{{ fmt(rodCount) }}竿</span>
          <span class="ca-lbl">目标：</span>
          <n-select size="tiny" v-model:value="targets.capture" :options="tierOptions(TASK.CAPTURE)" class="ca-sel" :disabled="running" />
          <n-button size="tiny" type="primary" :loading="runningKind === 'capture'" :disabled="running" @click="runSingle('capture')">▶执行</n-button>
        </div>
      </div>

      <!-- 宝箱 -->
      <div class="ca-mod">
        <div class="ca-ttl"><img :src="ico(2004)" class="ca-tico" alt="">宝箱</div>
        <div class="ca-prow">
          <div class="ca-bar"><i :style="{ width: barPct(TASK.BOX) + '%' }" :class="{ done: barDone(TASK.BOX) }"></i></div>
          <span class="ca-num"><b>{{ fmt(cur(TASK.BOX)) }}</b>/{{ fmt(tierGoal(TASK.BOX)) }}分</span>
        </div>
        <div class="ca-boxsel">
          <label v-for="b in BOXES" :key="b.key">
            <input type="checkbox" :value="b.key" v-model="targets.boxTypes" :disabled="running" />
            {{ b.name }} <b>{{ fmt(boxCount(b.id)) }}</b>
          </label>
        </div>
        <div class="ca-act">
          <span class="ca-stock">现有：{{ fmt(boxStockPoints) }}分</span>
          <span class="ca-lbl">目标：</span>
          <n-select size="tiny" v-model:value="targets.boxPoints" :options="tierOptions(TASK.BOX)" class="ca-sel" :disabled="running" />
          <n-button size="tiny" type="primary" :loading="runningKind === 'box'" :disabled="running" @click="runSingle('box')">▶执行</n-button>
        </div>
      </div>

      <!-- 招募 -->
      <div class="ca-mod">
        <div class="ca-ttl"><img :src="ico(1001)" class="ca-tico" alt="">招募</div>
        <div class="ca-prow">
          <div class="ca-bar"><i :style="{ width: barPct(TASK.RECRUIT) + '%' }" :class="{ done: barDone(TASK.RECRUIT) }"></i></div>
          <span class="ca-num"><b>{{ fmt(cur(TASK.RECRUIT)) }}</b>/{{ fmt(tierGoal(TASK.RECRUIT)) }}次</span>
        </div>
        <div class="ca-act">
          <span class="ca-stock">现有：{{ fmt(ticketCount) }}令</span>
          <span class="ca-lbl">目标：</span>
          <n-select size="tiny" v-model:value="targets.recruit" :options="tierOptions(TASK.RECRUIT)" class="ca-sel" :disabled="running" />
          <n-button size="tiny" type="primary" :loading="runningKind === 'recruit'" :disabled="running" @click="runSingle('recruit')">▶执行</n-button>
        </div>
      </div>

      <!-- 其他任务 -->
      <div class="ca-mod">
        <div class="ca-ttl">⚙ 其他任务</div>
        <div class="ca-half">
          <div>
            <div class="ca-hrow"><span>收获盐罐</span><span class="ca-num"><b>{{ fmt(cur(TASK.JAR)) }}</b>/{{ fmt(tierGoal(TASK.JAR)) }}次</span></div>
            <div class="ca-bar"><i :style="{ width: barPct(TASK.JAR) + '%' }" :class="{ done: barDone(TASK.JAR) }"></i></div>
          </div>
          <div>
            <div class="ca-hrow"><span>金砖消耗</span><span class="ca-num"><b>{{ fmt(cur(TASK.GOLD)) }}</b>/{{ fmt(tierGoal(TASK.GOLD)) }}</span></div>
            <div class="ca-bar"><i :style="{ width: barPct(TASK.GOLD) + '%' }" :class="{ done: barDone(TASK.GOLD) }"></i></div>
          </div>
        </div>
      </div>

      <!-- 操作按钮 -->
      <div class="ca-btnrow">
        <n-button size="small" type="primary" :loading="runningKind === 'all'" :disabled="running" @click="runAll">▶全部</n-button>
        <n-button size="small" type="error" :disabled="!running" @click="stopAll">⏹停止</n-button>
        <n-button size="small" type="warning" :loading="runningKind === 'claim'" :disabled="running" @click="claimRewardClick">🎁领取奖励</n-button>
        <n-button size="small" quaternary @click="showSettings = true">⚙设置</n-button>
      </div>

      <!-- 日志 -->
      <div class="ca-logwrap" v-show="logVisible">
        <div class="ca-log" ref="logEl">
          <div v-for="(l, i) in logs" :key="i" :class="l.type">{{ l.text }}</div>
        </div>
        <div class="ca-logbar">
          <n-button size="tiny" quaternary @click="clearLog">清空</n-button>
        </div>
      </div>

      <!-- 设置弹窗 -->
      <n-modal v-model:show="showSettings" preset="card" title="⚙ 执行设置" style="max-width: 320px">
        <div class="ca-setrow">
          <label>执行间隔(秒)</label>
          <n-input-number size="small" v-model:value="targets.interval" :min="0" :step="0.5" style="width: 120px" />
        </div>
        <div class="ca-setrow">
          <label>限流等待(秒)</label>
          <n-input-number size="small" v-model:value="targets.rateWait" :min="1" :step="1" style="width: 120px" />
        </div>
        <div class="ca-setrow">
          <label>普通道具ID</label>
          <n-input-number size="small" v-model:value="targets.actNormalId" :min="1" :step="1" style="width: 120px" />
        </div>
        <div class="ca-setrow">
          <label>金道具ID</label>
          <n-input-number size="small" v-model:value="targets.actGoldId" :min="1" :step="1" style="width: 120px" />
        </div>
        <div class="ca-sethint">执行间隔：每批操作之间的等待时间；限流等待：触发服务器限流后的等待时间（自动重试）。道具ID：每期消耗活动会变（普通+1=金），换期时在设置里改即可。</div>
        <div style="display: flex; justify-content: flex-end; margin-top: 12px">
          <n-button size="small" type="primary" @click="onSaveSettings">保存</n-button>
        </div>
      </n-modal>
    </div>

    <div class="card-content" v-else>
      <n-empty description="请先选择并连接 Token" size="small" />
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, nextTick } from "vue";
import { useMessage } from "naive-ui";
import { useTokenStore } from "@/stores/tokenStore";

// ===================== 常量 =====================
const TASK = { RECRUIT: 1, BOX: 2, CAPTURE: 3, JAR: 4, GOLD: 5 };
const TASK_NAMES = { 1: "招募", 2: "宝箱积分", 3: "高级捕获", 4: "收获盐罐", 5: "金砖消耗" };

// 档位表（每任务 20 档，阈值=累计进度要求）
const MISSION_TIERS = {
  1: [80, 160, 240, 320, 400, 560, 720, 880, 1040, 1200, 1440, 1680, 1920, 2160, 2400, 2720, 3040, 3360, 3680, 4000],
  2: [2000, 4000, 6000, 8000, 10000, 14000, 18000, 22000, 26000, 30000, 36000, 42000, 48000, 54000, 60000, 68000, 76000, 84000, 92000, 100000],
  3: [25, 50, 75, 125, 175, 225, 300, 375, 450, 525, 625, 725, 825, 925, 1050, 1175, 1300, 1450, 1600, 1750],
  4: [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60],
  5: [10000, 20000, 30000, 40000, 50000, 70000, 90000, 110000, 130000, 150000, 180000, 210000, 240000, 270000, 300000, 340000, 380000, 420000, 460000, 500000],
};
// 每档普通道具奖励（与档位一一对应）
const REWARD_CONFIGS = {
  1: [8, 8, 8, 8, 8, 16, 16, 16, 16, 16, 24, 24, 24, 24, 24, 32, 32, 32, 32, 32],
  2: [4, 4, 4, 4, 4, 8, 8, 8, 8, 8, 12, 12, 12, 12, 12, 16, 16, 16, 16, 16],
  3: [4, 4, 4, 8, 8, 8, 12, 12, 12, 12, 16, 16, 16, 16, 20, 20, 20, 24, 24, 24],
  4: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  5: [3, 3, 3, 3, 3, 6, 6, 6, 6, 6, 9, 9, 9, 9, 9, 12, 12, 12, 12, 12],
};

const ITEM = {
  RECRUIT_TICKET: 1001, ROD_GOLD: 1012,
  BOX_WOOD: 2001, BOX_BRONZE: 2002, BOX_GOLD: 2003, BOX_PLATINUM: 2004,
};
// 活动道具ID：每期消耗活动会变（普通+1=金），默认值可在「设置」里改
const DEFAULT_ACT_NORM = 5287, DEFAULT_ACT_GOLD = 5288;
const BOXES = [
  { key: "wood", id: 2001, name: "木箱", pts: 1 },
  { key: "bronze", id: 2002, name: "铜箱", pts: 10 },
  { key: "gold", id: 2003, name: "金箱", pts: 20 },
  { key: "platinum", id: 2004, name: "铂金箱", pts: 50 },
];

const BATCH = { recruit: 10, capture: 10, box: 100 };
const RATE_LIMIT_CODES = new Set([200400, 400340]);
const ERR_NAMES = {
  400010: "物品数量不足", 200400: "触发服务器限流", 200160: "模块未开启",
  200020: "服务器开小差了", 400122: "宝箱已用完", 400340: "请求过于频繁",
  3200020: "档位条件未满足",
};
const DIAMOND_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16"><path fill="#67c23a" d="M12 2 2 9l10 13L22 9z"/></svg>'
  );

const LS_KEY = "consumeActivitySettings_v1";

// ===================== 状态 =====================
const message = useMessage();
const tokenStore = useTokenStore();

const tokenId = computed(() => tokenStore.selectedToken?.id || "");
const roleInfo = computed(() => tokenStore.gameData?.roleInfo || null);

const activity = ref(null); // 当前消耗活动 { task, record }
const activityId = ref(0);
const localItems = reactive({}); // 响应合并的库存覆盖层
const localTask = reactive({}); // 本地进度估算覆盖层
const running = ref(false);
const runningKind = ref("");
const abort = ref(false);
const logs = ref([]);
const logVisible = ref(false);
const logEl = ref(null);
const showSettings = ref(false);

const saved = readSettings();
const targets = reactive(
  saved || { recruit: 0, capture: 0, boxPoints: 0, boxTypes: ["platinum"], interval: 1, rateWait: 5, actNormalId: DEFAULT_ACT_NORM, actGoldId: DEFAULT_ACT_GOLD }
);

function readSettings() {
  try {
    const o = JSON.parse(localStorage.getItem(LS_KEY) || "null");
    if (o && typeof o === "object") {
      if (!Array.isArray(o.boxTypes) || !o.boxTypes.length) o.boxTypes = ["platinum"];
      if (!Number.isFinite(Number(o.actNormalId)) || Number(o.actNormalId) <= 0) o.actNormalId = DEFAULT_ACT_NORM;
      if (!Number.isFinite(Number(o.actGoldId)) || Number(o.actGoldId) <= 0) o.actGoldId = DEFAULT_ACT_GOLD;
      return o;
    }
  } catch (e) { /* ignore */ }
  return null;
}
function saveSettings() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ ...targets }));
  } catch (e) { /* ignore */ }
}
function onSaveSettings() {
  saveSettings();
  showSettings.value = false;
  message.success(`设置已保存：间隔${targets.interval}s 限流等待${targets.rateWait}s 道具[${targets.actNormalId}/${targets.actGoldId}]`);
}

// ===================== 工具 =====================
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const fmtShort = (n) => {
  n = Number(n) || 0;
  if (n >= 10000) return (n / 10000).toFixed(n % 10000 ? 1 : 0) + "w";
  return fmt(n);
};
// 游戏物品图标（与身份牌一致），用于区块标题
const ico = (id) => `${import.meta.env.BASE_URL}resource-icons/${id}.png`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(text, type = "info") {
  const t = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  logs.value.push({ text: `[${t}] ${text}`, type });
  if (logs.value.length > 300) logs.value.splice(0, logs.value.length - 300);
  nextTick(() => { if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight; });
}
function toggleLog() { logVisible.value = !logVisible.value; }
function clearLog() { logs.value = []; }

function errCode(e) {
  const m = String(e?.message || e || "").match(/(\d{4,7})/);
  return m ? Number(m[1]) : 0;
}
function errText(e) {
  const code = errCode(e);
  return ERR_NAMES[code] || String(e?.message || e || "未知错误");
}

function itemCount(id) {
  if (localItems[id] !== undefined) return localItems[id];
  return roleInfo.value?.role?.items?.[id]?.quantity || 0;
}
// 从命令响应里合并最新背包（响应自带 role.items 时无需再查）
function mergeRoleItems(body) {
  const items = body?.role?.items || (body?.role && body.role.items) || null;
  if (items && typeof items === "object") {
    for (const [k, v] of Object.entries(items)) {
      const q = Number(v?.quantity ?? v);
      if (Number.isFinite(q)) localItems[k] = q;
    }
  }
}

// ===================== 活动数据 =====================
function parseActivityBody(body) {
  const pool = body?.activity?.commonActivityInfo || body?.commonActivityInfo || {};
  for (const [key, act] of Object.entries(pool || {})) {
    if (!act || typeof act !== "object" || !act.task) continue;
    const hasTask = Object.keys(act.task).some((n) => Number(n) >= 1 && Number(n) <= 5);
    if (hasTask) {
      const kid = Number(key);
      if (Number.isFinite(kid) && kid > 0) activityId.value = kid;
      activity.value = act;
      return act;
    }
  }
  return null;
}

async function refreshActivity(silent = false) {
  try {
    const body = await tokenStore.sendMessageWithPromise(tokenId.value, "activity_get", {}, 10000);
    const found = parseActivityBody(body);
    if (found) {
      // 服务器进度为准，清掉本地估算覆盖层
      for (const k of Object.keys(localTask)) delete localTask[k];
      if (!silent) autoSyncTargets();
      return true;
    } else if (!silent) {
      log("未在活动数据中找到消耗活动（task 1~5）", "warn");
    }
    return false;
  } catch (e) {
    if (!silent) log(`刷新活动进度失败: ${errText(e)}`, "err");
    return false;
  }
}

// 接近目标阈值：剩余量 ≤ 阈值时，每批执行前都刷新服务器实时进度，杜绝本地估算漂移导致超过目标档位
// ① 宝箱差≤5000分 ② 招募差≤30次 ③ 高级捕获差≤30次
const NEAR = { [TASK.BOX]: 5000, [TASK.RECRUIT]: 30, [TASK.CAPTURE]: 30 };

// 执行前强制拿到一次成功的服务器进度（基准过时会整轮多开、恰好停在 目标+偏差）
async function ensureFreshBaseline() {
  for (let i = 0; i < 3; i++) {
    if (await refreshActivity(true)) return true;
    log(`进度基准刷新失败（第${i + 1}次），1秒后重试…`, "warn");
    await sleep(1000);
  }
  return false;
}

// 收尾：正常结束/手动停止/限流/报错后，自动重试刷新服务器真实进度，保证下次执行起点不漂移
async function finalRefreshProgress() {
  for (let i = 0; i < 3; i++) {
    if (await refreshActivity(true)) {
      await refreshRole(true);
      log("已刷新服务器真实进度", "ok");
      return true;
    }
    log(`收尾进度刷新失败（第${i + 1}次），1秒后重试…`, "warn");
    await sleep(1000);
  }
  log("收尾进度刷新未成功，下次执行前会再次强制刷新基准", "warn");
  return false;
}

async function refreshRole(silent = false) {
  try {
    await tokenStore.sendMessageWithPromise(tokenId.value, "role_getroleinfo", {}, 10000);
    for (const k of Object.keys(localItems)) delete localItems[k];
  } catch (e) {
    if (!silent) log(`刷新背包失败: ${errText(e)}`, "err");
  }
}

async function refreshAll(silent = false) {
  await Promise.all([refreshRole(silent), refreshActivity(silent)]);
}

// ===================== 进度计算 =====================
// 服务器进度与本地估算取大者（刷新失败时进度不回退）
function cur(taskId) {
  const server = Number(activity.value?.task?.[taskId]) || 0;
  return Math.max(server, Number(localTask[taskId]) || 0);
}
function nextTier(taskId) {
  const c = cur(taskId);
  return (MISSION_TIERS[taskId] || []).find((t) => t > c) || 0;
}
function tierGoal(taskId) {
  return nextTier(taskId) || (MISSION_TIERS[taskId] || []).slice(-1)[0] || 0;
}
function tierOptions(taskId) {
  const next = nextTier(taskId);
  let tiers = next > 0 ? (MISSION_TIERS[taskId] || []).filter((t) => t >= next) : [];
  const sel = Number(targets[selKey(taskId)]) || 0;
  if (sel > 0 && !tiers.includes(sel)) { tiers.push(sel); tiers.sort((a, b) => a - b); }
  if (!tiers.length) tiers = [sel || 0];
  return tiers.map((t) => ({ label: `${fmt(t)}${t === next ? "（下一档）" : ""}`, value: t }));
}
function selKey(taskId) {
  return taskId === TASK.RECRUIT ? "recruit" : taskId === TASK.CAPTURE ? "capture" : "boxPoints";
}
function barPct(taskId) {
  const c = cur(taskId), goal = tierGoal(taskId);
  if (!goal) return 0;
  return Math.min(100, (c / goal) * 100);
}
function barDone(taskId) {
  const tiers = MISSION_TIERS[taskId] || [];
  return tiers.length > 0 && cur(taskId) >= tiers[tiers.length - 1];
}
// 目标自动同步：默认 = 下一档（活动加载后与执行收尾各一次）
function autoSyncTargets() {
  if (!activity.value) return;
  const changed = [];
  for (const id of [TASK.RECRUIT, TASK.CAPTURE, TASK.BOX]) {
    const v = nextTier(id);
    const key = selKey(id);
    if (v > 0 && Number(targets[key]) !== v) {
      targets[key] = v;
      changed.push(`${TASK_NAMES[id]}→${fmt(v)}`);
    }
  }
  if (changed.length) {
    saveSettings();
    log(`[目标] 已自动设为下一档：${changed.join("  ")}`, "ok");
  }
}

// ===================== 出金率 =====================
const actNormCount = computed(() => itemCount(Number(targets.actNormalId) || DEFAULT_ACT_NORM));
const actGoldCount = computed(() => itemCount(Number(targets.actGoldId) || DEFAULT_ACT_GOLD));
const rodCount = computed(() => itemCount(ITEM.ROD_GOLD));
const ticketCount = computed(() => itemCount(ITEM.RECRUIT_TICKET));
const diamond = computed(() => roleInfo.value?.role?.diamond || 0);
const boxStockPoints = computed(() =>
  BOXES.reduce((s, b) => s + itemCount(b.id) * b.pts, 0)
);
const boxCount = (id) => itemCount(id);

// record 规则：key = (任务ID-1)*20 + 档位(1基)，值 = 领取时间戳
function claimedCount(taskId) {
  const rec = activity.value?.record || {};
  const base = (taskId - 1) * 20;
  let n = 0;
  for (let i = 1; i <= 20; i++) if (rec[base + i]) n++;
  return n;
}
const goldRateText = computed(() => {
  if (!activity.value) return "-";
  let obtained = 0;
  for (const id of [1, 2, 3, 4, 5]) {
    const cfg = REWARD_CONFIGS[id] || [];
    const claimed = Math.min(claimedCount(id), cfg.length);
    for (let i = 0; i < claimed; i++) obtained += cfg[i] || 0;
  }
  const used = Math.max(0, obtained - actNormCount.value);
  const gold = actGoldCount.value;
  if (!gold) return `${fmt(used)}/0`;
  return `${fmt(used)}/${fmt(gold)}=${(used / gold).toFixed(1)}`;
});

// ===================== 命令封装 =====================
async function callCmd(cmd, params, label, gracefulCodes = []) {
  for (let retry = 0; ; retry++) {
    if (abort.value) return null;
    try {
      const body = await tokenStore.sendMessageWithPromise(tokenId.value, cmd, params, 15000);
      mergeRoleItems(body);
      return body;
    } catch (e) {
      const code = errCode(e);
      if (RATE_LIMIT_CODES.has(code) && retry < 5) {
        const w = Math.max(1, Number(targets.rateWait) || 5);
        log(`${label}触发限流，等待 ${w} 秒后重试…`, "warn");
        await sleep(w * 1000);
        continue;
      }
      if (gracefulCodes.includes(code)) throw Object.assign(new Error(ERR_NAMES[code] || "graceful"), { code, graceful: true });
      throw Object.assign(new Error(`${label}失败: ${errText(e)}`), { code });
    }
  }
}

// ===================== 悬赏自动领取 =====================
// 领取单档（对齐 JS 脚本行为）：30s 超时 + 超时/限流自动等待重试。
// JS 版 sendAsync 无超时限制所以"都能领"，web 版必须用重试弥补服务器响应慢的情况；
// 即使超时那次实际已领取成功，下一轮也会以服务器 record 实时核对，不会重复领。
async function claimOneWithRetry(p, maxRetry = 3) {
  const missionId = (p.id - 1) * 20 + (p.tierIdx + 1);
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetry; attempt++) {
    if (abort.value) throw lastErr || new Error("已停止");
    try {
      const body = await tokenStore.sendMessageWithPromise(
        tokenId.value, "activity_claimtaskreward",
        { activityId: activityId.value, missionId }, 30000
      );
      mergeRoleItems(body);
      return true;
    } catch (e) {
      lastErr = e;
      const isTimeout = /超时|timeout/i.test(String(e?.message || e));
      const code = errCode(e);
      if (!isTimeout && !RATE_LIMIT_CODES.has(code)) {
        throw Object.assign(new Error(`请求超时或失败: ${errText(e)}`), { code });
      }
      if (attempt < maxRetry) {
        const w = Math.max(1, Number(targets.rateWait) || 5);
        log(`[领取] ${TASK_NAMES[p.id]} 第${p.tierIdx + 1}档 ${isTimeout ? "响应超时" : "触发限流"}，等待 ${w} 秒后重试（${attempt + 1}/${maxRetry}）…`, "warn");
        await sleep(w * 1000);
      }
    }
  }
  throw Object.assign(new Error(`请求超时: activity_claimtaskreward（重试${maxRetry}次未成功）`), { code: 0, from: lastErr });
}

async function claimAllBounty(silent = false) {
  let total = 0;
  for (let round = 1; round <= 3; round++) {
    await refreshActivity(true);
    if (!activity.value || !activityId.value) {
      if (!silent) log("[领取] 活动数据未就绪，无法领取", "warn");
      return total;
    }
    // 实时计算可领档位：进度已达 且 record 未领
    const pending = [];
    for (const id of [1, 2, 3, 4, 5]) {
      const c = cur(id);
      const done = (MISSION_TIERS[id] || []).filter((t) => c >= t).length;
      const claimed = claimedCount(id);
      for (let i = claimed; i < done; i++) pending.push({ id, tierIdx: i });
    }
    if (!pending.length) break;
    if (round > 1) log(`实时复查：还有 ${pending.length} 个可领档位，继续领取`, "warn");
    let roundOk = 0;
    for (const p of pending) {
      if (abort.value) break;
      try {
        await claimOneWithRetry(p);
        total++; roundOk++;
        log(`[领取] ${TASK_NAMES[p.id]} 第${p.tierIdx + 1}档 ✅`, "ok");
      } catch (e) {
        if (e.code === 3200020) {
          log(`${TASK_NAMES[p.id]} 从第${p.tierIdx + 1}档起服务器暂不接受领取，本任务本轮跳过`, "warn");
          break; // 该任务后续档位本轮跳过
        }
        log(`[领取] ${TASK_NAMES[p.id]} 第${p.tierIdx + 1}档未领到: ${e.message}`, "warn");
      }
      await sleep(300);
    }
    if (!roundOk) break; // 本轮无战果即停止，避免无效重试
  }
  return total;
}

async function claimRewardClick() {
  if (running.value) return;
  running.value = true;
  runningKind.value = "claim";
  abort.value = false;
  try {
    log("====== 开始领取悬赏奖励 ======");
    const n = await claimAllBounty();
    if (n > 0) {
      message.success(`悬赏奖励已领取 ${n} 档`);
      log(`悬赏奖励已自动领取 ${n} 档 ✅`, "ok");
      await refreshAll(true);
      autoSyncTargets();
    } else {
      message.info("暂无可领取的悬赏奖励");
      log("暂无可领取的悬赏奖励（实时核对：以服务器 record 为准）");
    }
    log("====== 领取结束 ✅ ======");
  } catch (e) {
    log(`领取流程异常: ${e.message}`, "err");
    message.error(e.message);
  } finally {
    running.value = false;
    runningKind.value = "";
  }
}

// ===================== 执行引擎 =====================
async function runTask(taskId, { stockId, stockName, unit, batch, cmd, paramsFn, step }) {
  const target = Number(targets[selKey(taskId)]) || 0;
  if (!target) {
    log(`— ${TASK_NAMES[taskId]}：未设置目标，跳过 —`);
    return;
  }
  // 基准必须新鲜：拿不到准确进度就不执行（宁可不跑也不超过目标档位）
  if (!(await ensureFreshBaseline())) {
    log(`${TASK_NAMES[taskId]}：无法获取准确进度基准，为避免超过目标档位已停止，请稍后重试`, "err");
    abort.value = true;
    return;
  }
  let c = cur(taskId);
  if (target <= c) {
    log(`— ${TASK_NAMES[taskId]}：当前 ${fmt(c)} 已达标（目标 ${fmt(target)}），跳过 —`);
    return;
  }
  log(`— 开始${TASK_NAMES[taskId]}：目标 ${fmt(target)}，当前 ${fmt(c)}，还需 ${fmt(target - c)} —`);
  let guard = 0;
  try {
    while (!abort.value && cur(taskId) < target && guard < 500) {
      guard++;
      const stock = itemCount(stockId);
      if (stock <= 0) { log(`${stockName}已用完`, "warn"); break; }
      // 接近目标（招募/捕获：差≤30）：每批前刷新服务器实时进度
      if (target - cur(taskId) <= NEAR[taskId]) await refreshActivity(true);
      const n = Math.min(batch, target - cur(taskId), stock);
      if (n < batch) {
        // 尾数不足一批：协议只接受单发(1)或整批(10)，差几个就单发几次
        // （如差 6 次招募 = 单招 6 次，避免 recruitNumber:6 这类非法数量被服务器拒绝）
        for (let i = 0; i < n && !abort.value && cur(taskId) < target; i++) {
          if (itemCount(stockId) <= 0) { log(`${stockName}已用完`, "warn"); return; }
          await callCmd(cmd, paramsFn(1), TASK_NAMES[taskId]);
          localTask[taskId] = cur(taskId) + step(1);
          log(`${TASK_NAMES[taskId]} 单发 1 ${unit} ✓（还差 ${fmt(Math.max(0, target - cur(taskId)))}）`);
          await sleep(Math.max(0, Number(targets.interval) || 0) * 1000);
        }
      } else {
        await callCmd(cmd, paramsFn(n), TASK_NAMES[taskId]);
        localTask[taskId] = cur(taskId) + step(n);
        log(`${TASK_NAMES[taskId]} ${n} ${unit} ✓（还差 ${fmt(Math.max(0, target - cur(taskId)))}）`);
        await sleep(Math.max(0, Number(targets.interval) || 0) * 1000);
      }
      // 每 3 批刷新一次进度（降低请求频率防 400340）
      if (guard % 3 === 0) await refreshActivity(true);
    }
  } finally {
    // 收尾：无论正常结束、手动停止、限流或报错，都刷新服务器真实进度（保证下次执行起点不漂移）
    await finalRefreshProgress();
  }
}

// 铂金优先开箱 + 积分/邮件补充闭环
async function exhaustBoxType(box, target) {
  let guard = 0, replenished = false, refillChecked = false, openedAny = false;
  try {
    while (!abort.value && cur(TASK.BOX) < target && guard < 300) {
    guard++;
    if (itemCount(box.id) <= 0) {
      if (box.key === "platinum") {
        if (replenished) { log("积分奖励与邮件均无新铂金宝箱，铂金阶段结束", "warn"); break; }
        replenished = true;
        log("铂金宝箱用完，尝试领取积分奖励/邮件补充…", "warn");
        const got = await replenishBoxes();
        if (got && itemCount(box.id) > 0) continue;
        log("未补充到新铂金宝箱", "warn");
        break;
      }
      if (!refillChecked && openedAny) {
        refillChecked = true;
        log(`${box.name}已用完，刷新确认是否掉落新增…`, "warn");
        await refreshAll(true);
        continue;
      }
      log(`${box.name}已用完${openedAny ? "且无新增" : ""}`, "warn");
      break;
    }
    const stock = itemCount(box.id);
    // 接近目标（宝箱：差≤5000分）：每批前都刷新服务器实时进度，杜绝本地估算漂移导致超档
    if (target - cur(TASK.BOX) <= NEAR[TASK.BOX]) await refreshActivity(true);
    let n = Math.min(BATCH.box, stock, Math.floor((target - cur(TASK.BOX)) / box.pts));
    if (n <= 0) n = 1;
    try {
      await callCmd("item_openbox", { itemId: box.id, number: n }, "开宝箱", [400122]);
    } catch (e) {
      if (e.graceful) { log(`开宝箱：${e.message}（按已用完处理）`, "warn"); }
      else { log(e.message, "err"); abort.value = true; break; }
    }
    openedAny = true; replenished = false; refillChecked = false;
    localTask[TASK.BOX] = cur(TASK.BOX) + n * box.pts;
    log(`开启${box.name} x${n}（+${fmt(n * box.pts)} 分）✓`);
    await sleep(Math.max(0, Number(targets.interval) || 0) * 1000);
    if (guard % 3 === 0) await refreshActivity(true);
    }
  } finally {
    // 收尾：无论正常结束、手动停止、限流或报错，都刷新服务器真实进度（保证下次执行起点不漂移）
    await finalRefreshProgress();
  }
}

async function replenishBoxes() {
  let got = false;
  // 1) 宝箱积分奖励（有可领才请求）
  try {
    const rec = activity.value?.record || {};
    const claimed2 = claimedCount(TASK.BOX);
    const c = cur(TASK.BOX);
    const done = (MISSION_TIERS[TASK.BOX] || []).filter((t) => c >= t).length;
    if (done > claimed2) {
      await callCmd("item_batchclaimboxpointreward", {}, "领取宝箱积分奖励");
      log("宝箱积分奖励已领取 ✅", "ok");
      got = true;
    }
  } catch (e) { /* 无可领/失败都不阻塞 */ }
  // 2) 邮件附件（先查有附件分类再领）
  try {
    const listBody = await tokenStore.sendMessageWithPromise(
      tokenId.value, "mail_getlist", { lastId: 0, size: 60, category: [0, 4, 5] }, 15000
    );
    const mails = listBody?.mails || listBody?.list || [];
    const withAttach = (mails || []).filter((m) => m?.state === 0 || (m?.awards || m?.attachments || []).length);
    if (withAttach.length) {
      for (const cat of [0, 4, 5]) {
        try {
          await callCmd("mail_claimallattachment", { category: cat }, "领取邮件附件");
          log(`邮件附件已领取（分类${cat}）✅`, "ok");
          got = true;
        } catch (e) { /* 该分类无附件属正常 */ }
      }
    }
  } catch (e) { /* ignore */ }
  return got;
}

async function runBox() {
  const target = Number(targets.boxPoints) || 0;
  const selected = BOXES.filter((b) => targets.boxTypes.includes(b.key));
  if (!target) { message.warning("请先选择宝箱积分目标"); return; }
  if (!selected.length) { message.warning("请至少勾选一种宝箱"); return; }
  // 基准必须新鲜：宝箱积分按本地估算推进，起点过时会整轮多开（宁可不跑也不超档）
  if (!(await ensureFreshBaseline())) {
    log("宝箱积分：无法获取准确进度基准，为避免超过目标档位已停止，请稍后重试", "err");
    abort.value = true;
    return;
  }
  log(`— 开始开宝箱：目标 ${fmt(target)} 分，当前 ${fmt(cur(TASK.BOX))}（种类：${selected.map((b) => b.name).join("/")}）—`);
  const platinum = selected.find((b) => b.key === "platinum");
  const others = selected.filter((b) => b.key !== "platinum");
  for (let round = 0; round < 10 && !abort.value && cur(TASK.BOX) < target; round++) {
    if (platinum) {
      log("铂金优先阶段");
      await exhaustBoxType(platinum, target);
    }
    if (abort.value || cur(TASK.BOX) >= target) break;
    for (const b of others) {
      if (abort.value || cur(TASK.BOX) >= target) break;
      await exhaustBoxType(b, target);
    }
    // 开非铂金箱攒的积分可能领到新铂金 → 补一轮积分/邮件再回铂金
    if (platinum && !abort.value && cur(TASK.BOX) < target) {
      log("开箱攒的积分尝试领取补充…");
      const got = await replenishBoxes();
      if (got) { log("领到了补充奖励，回到铂金阶段 🔁"); continue; }
      break;
    }
  }
  await refreshAll(true);
  log(`宝箱结束：积分 ${fmt(cur(TASK.BOX))} / 目标 ${fmt(target)}`);
}

async function finishFlow(kindLabel) {
  await claimAllBounty(); // 执行完自动领取悬赏
  await refreshAll(true);
  autoSyncTargets();
  log(abort.value ? `====== ${kindLabel}已停止 ⏹ ======` : `====== ${kindLabel}执行完毕 ✅ ======`, abort.value ? "warn" : "ok");
}

async function runSingle(kind) {
  if (running.value) return;
  if (!tokenId.value) { message.warning("请先选择Token"); return; }
  running.value = true;
  runningKind.value = kind;
  abort.value = false;
  try {
    if (kind === "recruit") {
      await runTask(TASK.RECRUIT, {
        stockId: ITEM.RECRUIT_TICKET, stockName: "招募令", unit: "次", batch: BATCH.recruit,
        cmd: "hero_recruit", paramsFn: (n) => ({ recruitType: 1, recruitNumber: n }), step: (n) => n,
      });
    } else if (kind === "capture") {
      await runTask(TASK.CAPTURE, {
        stockId: ITEM.ROD_GOLD, stockName: "黄金鱼竿", unit: "次", batch: BATCH.capture,
        cmd: "artifact_lottery", paramsFn: (n) => ({ type: 2, lotteryNumber: n, newFree: true }), step: (n) => n,
      });
    } else if (kind === "box") {
      await runBox();
    }
    await finishFlow(kind === "box" ? "开宝箱" : TASK_NAMES[kind === "recruit" ? TASK.RECRUIT : TASK.CAPTURE]);
    if (!abort.value) message.success("执行完毕");
  } catch (e) {
    log(`执行异常: ${e.message}`, "err");
    message.error(e.message);
  } finally {
    running.value = false;
    runningKind.value = "";
  }
}

async function runAll() {
  if (running.value) return;
  if (!tokenId.value) { message.warning("请先选择Token"); return; }
  running.value = true;
  runningKind.value = "all";
  abort.value = false;
  try {
    log("====== 全部执行开始 ======");
    // 每个任务独立容错：单个任务失败（如限流/协议拒绝）不影响后续任务
    const allTasks = [
      [
        "招募",
        () =>
          runTask(TASK.RECRUIT, {
            stockId: ITEM.RECRUIT_TICKET, stockName: "招募令", unit: "次", batch: BATCH.recruit,
            cmd: "hero_recruit", paramsFn: (n) => ({ recruitType: 1, recruitNumber: n }), step: (n) => n,
          }),
      ],
      [
        "高级捕获",
        () =>
          runTask(TASK.CAPTURE, {
            stockId: ITEM.ROD_GOLD, stockName: "黄金鱼竿", unit: "次", batch: BATCH.capture,
            cmd: "artifact_lottery", paramsFn: (n) => ({ type: 2, lotteryNumber: n, newFree: true }), step: (n) => n,
          }),
      ],
      ["宝箱积分", () => runBox()],
    ];
    for (const [name, fn] of allTasks) {
      if (abort.value) break;
      try {
        await fn();
      } catch (e) {
        log(`${name}执行失败：${e.message}`, "err");
        log(`继续执行后续任务…`, "warn");
      }
    }
    await finishFlow("全部执行");
    if (!abort.value) message.success("全部执行完毕");
  } catch (e) {
    log(`执行异常: ${e.message}`, "err");
    message.error(e.message);
  } finally {
    running.value = false;
    runningKind.value = "";
  }
}

function stopAll() {
  abort.value = true;
  log("正在停止…（当前请求完成后退出）", "warn");
}

// ===================== 生命周期 =====================
onMounted(async () => {
  log("消耗活动助手已加载");
  if (tokenId.value) {
    await refreshAll(true);
    autoSyncTargets();
  }
});

// 当前 token 的 WS 连接状态：就绪时自动补一次加载（解决挂载时连接未就绪导致的数据空白）
const connStatus = computed(() => tokenStore.wsConnections?.[tokenId.value]?.status || "");
watch(connStatus, async (v, old) => {
  if (v === "connected" && old !== "connected" && tokenId.value) {
    await refreshAll(true);
    autoSyncTargets();
  }
});

// Token 变化时重新拉取
import { watch } from "vue";
watch(tokenId, async (v, old) => {
  if (v && v !== old) {
    for (const k of Object.keys(localItems)) delete localItems[k];
    for (const k of Object.keys(localTask)) delete localTask[k];
    activity.value = null;
    await refreshAll(true);
    autoSyncTargets();
  }
});
watch(targets, saveSettings, { deep: true });
</script>

<style scoped lang="scss">
.consume-activity-card {
  .header-actions { margin-left: auto; display: flex; gap: 4px; }
  .ca-mod {
    background: var(--bg-tertiary, rgba(255, 255, 255, 0.04));
    border-radius: 10px;
    padding: 8px 10px;
    margin-bottom: 8px;
  }
  .ca-ttl { font-weight: 600; text-align: center; margin-bottom: 4px; font-size: 13px; }
  .ca-tico { width: 16px; height: 16px; vertical-align: -2px; margin-right: 4px; }
  .ca-res2 { display: flex; gap: 8px;
    > div { flex: 1; background: var(--bg-secondary, rgba(255, 255, 255, 0.05)); border-radius: 6px; padding: 4px 8px; font-size: 13px;
      b { color: #f0a020; float: right; } }
  }
  .ca-ico { width: 14px; height: 14px; vertical-align: -2px; }
  .ca-prow { display: flex; align-items: center; gap: 8px; margin: 4px 0; }
  .ca-bar { flex: 1; height: 8px; border-radius: 4px; background: rgba(128, 128, 128, 0.25); overflow: hidden;
    i { display: block; height: 100%; background: linear-gradient(90deg, #667eea, #764ba2); border-radius: 4px; transition: width 0.3s;
      &.done { background: #4ade80; } } }
  .ca-num { flex-shrink: 0; font-size: 12px; color: var(--text-secondary, #888);
    b { color: #f0a020; } }
  .ca-act { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
  .ca-stock { flex-shrink: 0; font-size: 12px; color: #67c23a; white-space: nowrap; min-width: 84px; }
  .ca-lbl { flex-shrink: 0; font-size: 12px; }
  .ca-sel { flex: 1; min-width: 0; }
  .ca-boxsel { display: flex; gap: 6px; flex-wrap: wrap; margin: 4px 0;
    label { display: flex; align-items: center; gap: 2px; cursor: pointer; background: var(--bg-secondary, rgba(255, 255, 255, 0.06));
      padding: 3px 6px; border-radius: 6px; font-size: 12px;
      input { accent-color: #667eea; }
      b { color: #f0a020; font-weight: 400; } } }
  .ca-half { display: flex; gap: 10px;
    > div { flex: 1; min-width: 0; } }
  .ca-hrow { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px; }
  .ca-btnrow { display: flex; gap: 6px; margin-top: 4px;
    > * { flex: 1; } }
  .ca-logwrap { margin-top: 8px; }
  .ca-log { max-height: 180px; overflow-y: auto; background: var(--bg-secondary, rgba(0, 0, 0, 0.3));
    border-radius: 8px; padding: 6px 8px; font-size: 11px; line-height: 1.7;
    font-family: ui-monospace, Consolas, monospace;
    .ok { color: #4ade80; } .warn { color: #f0a020; } .err { color: #f56c6c; } }
  .ca-logbar { display: flex; justify-content: flex-end; margin-top: 2px; }
  .ca-setrow { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;
    label { font-size: 13px; } }
  .ca-sethint { font-size: 12px; color: var(--text-secondary, #888); }
}
</style>
