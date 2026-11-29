<template>
  <div class="game-client">
    <!-- 状态栏白底由 App.vue 的全局 .native-status-bar-bg 统一提供（控制台页面同样需要） -->

    <!-- 每个账号一个常驻 iframe：切屏只切显隐，游戏不会重新加载、不会掉线。
         key 带 reloadKey，重新连接时销毁重建该 iframe 以重走登录流程 -->
    <iframe
      v-for="inst in gameInstances"
      :key="inst.tokenId + ':' + (inst.reloadKey || 0)"
      v-show="inst.tokenId === activeGameId"
      :ref="(el) => setFrameRef(inst.tokenId, el)"
      class="game-frame"
      :src="inst.src"
      allow="autoplay; fullscreen; clipboard-write"
      referrerpolicy="no-referrer"
    ></iframe>

    <!-- 菜单/账号面板打开时的点击遮罩：点空白处即可收起 -->
    <div
      v-if="menuOpen || accountPickerOpen"
      class="game-overlay"
      @click="closePanels"
    ></div>

    <!-- 顶部悬浮切换条：位于状态栏让位区之下、游戏画面之上，不遮挡游戏 UI -->
    <div class="game-bar">
      <button class="game-bar__console" type="button" @click="backToConsole">
        <span class="game-bar__chevron">‹</span> 控制台
      </button>

      <div class="game-bar__tabs">
        <button
          v-for="inst in gameInstances"
          :key="inst.tokenId"
          type="button"
          class="game-bar__tab"
          :class="{ active: inst.tokenId === activeGameId }"
          @click="switchGameInstance(inst.tokenId)"
        >
          <span class="game-bar__name">{{ inst.name }}</span>
        </button>
        <span v-if="!gameInstances.length" class="game-bar__empty">
          未选择账号
        </span>
      </div>

      <div class="game-bar__add">
        <button
          type="button"
          class="game-bar__add-btn"
          :class="{ active: menuOpen || accountPickerOpen }"
          @click="toggleMenu"
        >
          ＋
        </button>

        <!-- ＋ 下拉功能菜单 -->
        <div v-if="menuOpen" class="game-bar__menu">
          <button type="button" @click="onMenuAction('reconnect')">重新连接</button>
          <button type="button" @click="onMenuAction('switch')">切换账号</button>
          <button type="button" @click="onMenuAction('login')">登入账号</button>
          <button type="button" @click="onMenuAction('closeCurrent')">关闭当前</button>
          <button type="button" @click="onMenuAction('closeAll')">关闭所有</button>
        </div>

        <!-- 切换账号 / 登入账号：按分组选择 -->
        <div v-if="accountPickerOpen" class="game-bar__picker">
          <div class="game-bar__picker-title">
            {{ pickerMode === "switch" ? "切换账号" : "登入账号" }}（{{
              filteredCandidates.length
            }}）· 已开 {{ gameInstances.length }}
          </div>
          <div class="game-bar__picker-groups">
            <button
              v-for="g in groupOptions"
              :key="g.id"
              type="button"
              :class="{ active: pickerGroupId === g.id }"
              @click="pickerGroupId = g.id"
            >
              {{ g.name }}
            </button>
          </div>
          <div v-if="gameInstances.length >= 3 && pickerMode === 'login'" class="game-bar__picker-hint">
            同时运行多个游戏较占内存，卡顿可用「关闭当前 / 关闭所有」
          </div>
          <div v-if="!filteredCandidates.length" class="game-bar__picker-empty">
            {{ emptyPickerHint }}
          </div>
          <button
            v-for="t in filteredCandidates"
            :key="String(t.id)"
            type="button"
            class="game-bar__picker-item"
            :class="{
              opened: isOpened(t),
              current: String(t.id) === activeGameId,
            }"
            @click="pickAccount(t)"
          >
            <span>{{ t.name || t.id }}</span>
            <small>{{ isOpened(t) ? "已打开" : "未登入" }}</small>
          </button>
        </div>
      </div>
    </div>

    <div v-if="tipText" class="game-tip">
      <p>{{ tipText }}</p>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

import useIndexedDB from "@/hooks/useIndexedDB";
import { selectedTokenId, gameTokens, tokenGroups } from "@/stores/tokenStore";
import {
  gameInstances,
  activeGameId,
  accountPickerOpen,
  openGameInstance,
  switchGameInstance,
  closeGameInstance,
  reconnectGameInstance,
  switchAccountInPlace,
  closeAllGameInstances,
  getInstanceBin,
  setInstanceBin,
} from "@/stores/gameClientState";

const router = useRouter();
const { getArrayBuffer, isReady } = useIndexedDB();

const frameRefs = new Map();
const tipText = ref("");

// ＋ 菜单 与 账号选择面板
const menuOpen = ref(false);
const pickerMode = ref("login"); // "switch" | "login"
const pickerGroupId = ref("__all__");

function setFrameRef(tokenId, el) {
  if (el) frameRefs.set(tokenId, el);
  else frameRefs.delete(tokenId);
}

const tokenOptions = computed(() => gameTokens.value || []);
const isOpened = (t) =>
  gameInstances.value.some((i) => i.tokenId === String(t.id));

// 分组选项：全部 + 各分组（按 sortOrder）+ 未分组
const ALL_GROUP = "__all__";
const UNGROUPED = "__ungrouped__";
const groupOptions = computed(() => {
  const groups = (tokenGroups.value || [])
    .slice()
    .sort(
      (a, b) =>
        (Number(a.sortOrder) || 999) - (Number(b.sortOrder) || 999),
    );
  const opts = [{ id: ALL_GROUP, name: "全部" }];
  groups.forEach((g) => opts.push({ id: String(g.id), name: g.name || "未命名分组" }));
  opts.push({ id: UNGROUPED, name: "未分组" });
  return opts;
});

// 切换账号：把当前显示的账号换成「别的账号」登入，候选 = 除当前显示账号外的所有 token
// 登入账号：新登入一个「未登入」的账号，候选 = token 中不在已开实例里的账号
const candidates = computed(() => {
  const all = tokenOptions.value;
  if (pickerMode.value === "login") {
    return all.filter((t) => !isOpened(t));
  }
  return all.filter((t) => String(t.id) !== activeGameId.value);
});

const filteredCandidates = computed(() => {
  const list = candidates.value;
  const gid = pickerGroupId.value;
  if (gid === ALL_GROUP) return list;
  const groups = tokenGroups.value || [];
  if (gid === UNGROUPED) {
    const grouped = new Set();
    groups.forEach((g) => (g.tokenIds || []).forEach((id) => grouped.add(String(id))));
    return list.filter((t) => !grouped.has(String(t.id)));
  }
  const g = groups.find((x) => String(x.id) === gid);
  if (!g) return list;
  const ids = new Set((g.tokenIds || []).map(String));
  return list.filter((t) => ids.has(String(t.id)));
});

const emptyPickerHint = computed(() => {
  if (!tokenOptions.value.length) return "请先在 Token 页面导入账号";
  if (pickerMode.value === "login") return "没有未登入的账号，可先关闭当前账号";
  return "该分组下没有可切换的账号";
});

async function loadBin(token) {
  const tokenId = String(token?.id ?? "").trim().replace(/^"+|"+$/g, "");
  if (!tokenId) return null;
  // IndexedDB 打开是异步的，刚进页面时可能还没就绪
  for (let i = 0; i < 40 && !isReady.value; i += 1) {
    await new Promise((r) => setTimeout(r, 50));
  }
  let bin = await getArrayBuffer(tokenId);
  if (!bin && token?.name) bin = await getArrayBuffer(token.name);
  return bin || null;
}

async function prepareBin(tokenId) {
  if (getInstanceBin(tokenId)) return;
  const token = tokenOptions.value.find((t) => String(t.id) === tokenId);
  const bin = await loadBin(token || { id: tokenId });
  if (bin) setInstanceBin(tokenId, bin);
}

async function handleMessage(ev) {
  const data = ev.data || {};
  if (data.type !== "xyzw-need-bin") return;

  // 找到是哪个账号的 iframe 发来的，只把该账号的 bin 交给它
  let hit = "";
  for (const [tokenId, frame] of frameRefs) {
    if (frame?.contentWindow === ev.source) {
      hit = tokenId;
      break;
    }
  }
  if (!hit) return;

  await prepareBin(hit);
  const bin = getInstanceBin(hit);
  if (bin) {
    ev.source.postMessage({ type: "xyzw-bin", bin }, "*");
    tipText.value = "";
  } else {
    const inst = gameInstances.value.find((i) => i.tokenId === hit);
    tipText.value = `账号「${inst?.name || hit}」没有可用的 bin 登录文件，请先在 Token 页面导入`;
  }
}

function closePanels() {
  menuOpen.value = false;
  accountPickerOpen.value = false;
}

function toggleMenu() {
  const opening = !(menuOpen.value || accountPickerOpen.value);
  closePanels();
  if (opening) menuOpen.value = true;
}

function showTip(text) {
  tipText.value = text;
  if (text) setTimeout(() => { if (tipText.value === text) tipText.value = ""; }, 2200);
}

function onMenuAction(action) {
  menuOpen.value = false;
  if (action === "reconnect") {
    if (!activeGameId.value) return showTip("当前没有打开的账号");
    reconnectGameInstance(activeGameId.value);
    showTip("正在重新连接…");
    return;
  }
  if (action === "closeCurrent") {
    if (!activeGameId.value) return showTip("当前没有打开的账号");
    closeGameInstance(activeGameId.value);
    showTip("已关闭当前账号");
    return;
  }
  if (action === "closeAll") {
    closeAllGameInstances();
    showTip("已关闭所有账号");
    return;
  }
  // 切换账号 / 登入账号 → 打开按分组选择的账号面板
  pickerMode.value = action === "switch" ? "switch" : "login";
  pickerGroupId.value = ALL_GROUP;
  accountPickerOpen.value = true;
}

function pickAccount(token) {
  let tokenId = "";
  if (pickerMode.value === "switch") {
    // 把当前显示的账号替换成选中的账号登入（实例总数不变）
    tokenId = switchAccountInPlace(activeGameId.value, token);
  } else {
    tokenId = openGameInstance(token);
  }
  closePanels();
  if (tokenId) prepareBin(tokenId);
}

function backToConsole() {
  closePanels();
  router.push("/admin/dashboard");
}

onMounted(async () => {
  window.addEventListener("message", handleMessage);
  if (gameInstances.value.length) return; // 已有实例（切回来时保持原画面）

  const rawId = String(selectedTokenId.value || "")
    .trim()
    .replace(/^"+|"+$/g, "");
  const token =
    tokenOptions.value.find((t) => String(t.id) === rawId) ||
    tokenOptions.value[0];
  if (!token) {
    tipText.value = "请先在 Token 页面导入游戏 Token";
    return;
  }
  const tokenId = openGameInstance(token);
  if (tokenId) await prepareBin(tokenId);
});

onBeforeUnmount(() => {
  window.removeEventListener("message", handleMessage);
});
</script>

<style scoped>
.game-client {
  position: fixed;
  inset: 0;
  background: #000;
  overflow: hidden;
  /* 顶部：系统状态栏让位 + 42px 账号切换条；底部不再给控制台菜单留位 */
  padding-top: calc(var(--game-top-inset, 0px) + 42px);
  padding-bottom: 0 !important;
}

/* 菜单/面板打开时的透明遮罩：点空白收起，同时挡住游戏触摸误触 */
.game-overlay {
  position: absolute;
  inset: 0;
  z-index: 19;
  background: transparent;
}

.game-frame {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
  background: #000;
}

.game-bar {
  position: absolute;
  top: var(--game-top-inset, 0px);
  right: 0;
  left: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 42px;
  padding: 0 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(14, 14, 17, 0.94);
  color: #e8e8ea;
  font-size: 12px;
}

.game-bar__console {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.06);
  color: #e8e8ea;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}

.game-bar__console:active {
  background: rgba(255, 255, 255, 0.16);
}

.game-bar__chevron {
  font-size: 16px;
  line-height: 1;
}

.game-bar__tabs {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.game-bar__tabs::-webkit-scrollbar {
  display: none;
}

.game-bar__empty {
  color: rgba(255, 255, 255, 0.45);
  white-space: nowrap;
}

.game-bar__tab {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: 118px;
  height: 28px;
  padding: 0 6px 0 9px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.05);
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  cursor: pointer;
}

.game-bar__tab.active {
  border-color: #ffb648;
  background: rgba(255, 182, 72, 0.18);
  color: #ffd894;
}

.game-bar__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-bar__add {
  position: relative;
  flex: 0 0 auto;
}

.game-bar__add-btn {
  width: 28px;
  height: 28px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.06);
  color: #e8e8ea;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.game-bar__add-btn.active {
  border-color: #ffb648;
  color: #ffd894;
}

/* ＋ 下拉功能菜单 */
.game-bar__menu {
  position: absolute;
  top: 34px;
  right: 0;
  z-index: 30;
  width: 130px;
  padding: 6px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 10px;
  background: #1b1b1f;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.6);
}

.game-bar__menu button {
  display: block;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #e8e8ea;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.game-bar__menu button:hover,
.game-bar__menu button:active {
  background: rgba(255, 182, 72, 0.16);
  color: #ffd894;
}

.game-bar__picker {
  position: absolute;
  top: 34px;
  right: 0;
  z-index: 30;
  width: 240px;
  max-height: 380px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 10px;
  background: #1b1b1f;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.6);
}

/* 分组筛选 chips */
.game-bar__picker-groups {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 0 4px 8px;
}

.game-bar__picker-groups button {
  padding: 4px 9px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.05);
  color: rgba(255, 255, 255, 0.65);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}

.game-bar__picker-groups button.active {
  border-color: #ffb648;
  background: rgba(255, 182, 72, 0.18);
  color: #ffd894;
}

.game-bar__picker-title {
  padding: 4px 8px 8px;
  color: rgba(255, 255, 255, 0.5);
  font-size: 11px;
}

.game-bar__picker-empty {
  padding: 10px 8px;
  color: rgba(255, 255, 255, 0.6);
}

.game-bar__picker-hint {
  padding: 0 8px 8px;
  color: #ffd894;
  font-size: 10px;
  line-height: 1.5;
}

.game-bar__picker-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #e8e8ea;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.game-bar__picker-item span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-bar__picker-item small {
  flex: 0 0 auto;
  color: rgba(255, 255, 255, 0.4);
  font-size: 10px;
}

.game-bar__picker-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.game-bar__picker-item.opened small {
  color: #ffd894;
}

.game-bar__picker-item.current {
  background: rgba(255, 182, 72, 0.16);
}

.game-tip {
  position: absolute;
  top: calc(var(--game-top-inset, 0px) + 42px);
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 32px;
  color: #d8d8d8;
  font-size: 14px;
  text-align: center;
  pointer-events: none;
}

.game-tip p {
  margin: 0;
  line-height: 1.6;
}
</style>
