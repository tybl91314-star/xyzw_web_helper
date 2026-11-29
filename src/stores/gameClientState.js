import { ref } from "vue";

// 游戏层是否已创建（首次进入 /game 时置 true，之后常驻不销毁）
export const gameLayerCreated = ref(false);

// 已打开的游戏账号实例：每个账号一个常驻 iframe，切屏时只切显隐、不重新加载。
// [{ tokenId, name, src }]
export const gameInstances = ref([]);

// 当前显示在最前面的账号
export const activeGameId = ref("");

// 「＋ 账号」选择面板开关
export const accountPickerOpen = ref(false);

// bin 是 ArrayBuffer，放进响应式对象会被 Proxy 包装，导致 postMessage 结构化克隆失败，
// 所以用模块级非响应式 Map 缓存。
const binCache = new Map();

export function getInstanceBin(tokenId) {
  return binCache.get(tokenId) || null;
}

export function setInstanceBin(tokenId, bin) {
  binCache.set(tokenId, bin);
}

export function openGameInstance(token) {
  const tokenId = String(token?.id ?? "").trim().replace(/^"+|"+$/g, "");
  if (!tokenId) return "";
  if (!gameInstances.value.some((i) => i.tokenId === tokenId)) {
    gameInstances.value.push({
      tokenId,
      name: token.name || tokenId,
      src: "/wxgame/index.html",
      reloadKey: 0,
    });
  }
  activeGameId.value = tokenId;
  gameLayerCreated.value = true;
  accountPickerOpen.value = false;
  return tokenId;
}

// 重新连接：递增 reloadKey 让该 iframe 的 :key 变化 → Vue 销毁并重建 iframe，
// 重新走 shim 注入 bin 的完整登录流程（WebSocket 也会重连）。其它账号实例不受影响。
export function reconnectGameInstance(tokenId) {
  const inst = gameInstances.value.find((i) => i.tokenId === tokenId);
  if (!inst) return false;
  inst.reloadKey = (inst.reloadKey || 0) + 1;
  return true;
}

// 切换账号：把「当前显示的那个账号」换成别的账号登入（重新以该账号登录），实例总数不变。
// 在原位置替换，保留该标签在切换条中的顺序；若目标账号已在别的实例打开，先移除那个实例，避免重复。
export function switchAccountInPlace(currentId, token) {
  const tokenId = String(token?.id ?? "").trim().replace(/^"+|"+$/g, "");
  if (!tokenId) return "";
  const idx = gameInstances.value.findIndex((i) => i.tokenId === currentId);
  const item = {
    tokenId,
    name: token.name || tokenId,
    src: "/wxgame/index.html",
    reloadKey: 0,
  };
  // 先移除其它位置上同 tokenId 的实例（含 bin 缓存），保证不会出现两个相同账号
  gameInstances.value = gameInstances.value.filter(
    (i, n) => n === idx || i.tokenId !== tokenId,
  );
  const newIdx = gameInstances.value.findIndex((i) => i.tokenId === currentId);
  if (newIdx >= 0) gameInstances.value.splice(newIdx, 1, item);
  else gameInstances.value.push(item);
  if (currentId !== tokenId) binCache.delete(currentId);
  activeGameId.value = tokenId;
  gameLayerCreated.value = true;
  accountPickerOpen.value = false;
  return tokenId;
}

export function closeAllGameInstances() {
  gameInstances.value = [];
  binCache.clear();
  activeGameId.value = "";
  accountPickerOpen.value = false;
}

export function switchGameInstance(tokenId) {
  if (gameInstances.value.some((i) => i.tokenId === tokenId)) {
    activeGameId.value = tokenId;
    accountPickerOpen.value = false;
  }
}

export function closeGameInstance(tokenId) {
  gameInstances.value = gameInstances.value.filter((i) => i.tokenId !== tokenId);
  binCache.delete(tokenId);
  if (activeGameId.value === tokenId) {
    activeGameId.value = gameInstances.value.length
      ? gameInstances.value[gameInstances.value.length - 1].tokenId
      : "";
  }
}
