<template>
  <div class="game-client">
    <iframe
      v-if="frameSrc"
      ref="frameRef"
      class="game-frame"
      :src="frameSrc"
      allow="autoplay; fullscreen; clipboard-write"
      referrerpolicy="no-referrer"
    ></iframe>

    <div v-if="!frameSrc" class="game-tip">
      <n-spin v-if="loading" size="large" />
      <p v-else class="game-tip__text">{{ tipText }}</p>
    </div>

    <button class="game-back" type="button" @click="router.back()">返回</button>

    <div v-if="debugInfo" class="game-debug">
      <span>scene: {{ debugInfo }}</span>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { NSpin } from "naive-ui";

import useIndexedDB from "@/hooks/useIndexedDB";
import { selectedTokenId, gameTokens } from "@/stores/tokenStore";

const router = useRouter();
const { getArrayBuffer, isReady } = useIndexedDB();

const frameRef = ref(null);
const frameSrc = ref("");
const loading = ref(true);
const tipText = ref("");
const debugInfo = ref("");

// bin 由父页面通过 postMessage 交给 iframe（游戏内 authuser 请求体会被替换成这个 bin）
let pendingBin = null;

async function loadBin() {
  // selectedTokenId 由 useLocalStorage 持久化，历史数据里可能带一层 JSON 引号，这里统一剥掉
  const rawId = selectedTokenId.value || gameTokens.value[0]?.id;
  const tokenId = String(rawId || "").trim().replace(/^"+|"+$/g, "");
  if (!tokenId) return null;
  // IndexedDB 打开是异步的，刚进页面时可能还没就绪，等一小会儿
  for (let i = 0; i < 40 && !isReady.value; i += 1) {
    await new Promise((r) => setTimeout(r, 50));
  }
  let bin = await getArrayBuffer(tokenId);
  if (!bin) {
    const token = gameTokens.value.find((t) => t.id === tokenId);
    if (token?.name) bin = await getArrayBuffer(token.name);
  }
  return bin || null;
}

function sendBin(win) {
  if (!pendingBin || !win) return;
  win.postMessage({ type: "xyzw-bin", bin: pendingBin }, "*");
}

async function handleMessage(ev) {
  const frameWin = frameRef.value?.contentWindow;
  if (frameWin && ev.source !== frameWin) return;
  const data = ev.data || {};
  if (data.type === "xyzw-need-bin") {
    if (pendingBin === null) pendingBin = await loadBin();
    if (pendingBin) {
      sendBin(ev.source);
    } else {
      tipText.value = "当前账号没有可用的 bin 登录文件，无法进入游戏画面";
      loading.value = false;
    }
  }
  if (data.type === "xyzw-game-ready") debugInfo.value = "ready";
}

onMounted(async () => {
  window.addEventListener("message", handleMessage);
  pendingBin = await loadBin();
  if (!pendingBin) {
    loading.value = false;
    tipText.value = "当前账号没有可用的 bin 登录文件，无法进入游戏画面";
    return;
  }
  frameSrc.value = "/wxgame/index.html";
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
}

.game-frame {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
  background: #000;
}

.game-tip {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  color: #d8d8d8;
  font-size: 14px;
  text-align: center;
  padding: 0 32px;
}

.game-tip__text {
  margin: 0;
  line-height: 1.6;
}

.game-back {
  position: absolute;
  top: 8px;
  left: 8px;
  width: 44px;
  height: 28px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(0, 0, 0, 0.28);
  color: rgba(255, 255, 255, 0.72);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  backdrop-filter: blur(2px);
}

.game-back:active {
  background: rgba(0, 0, 0, 0.5);
}

.game-debug {
  position: absolute;
  right: 8px;
  bottom: 6px;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.35);
  pointer-events: none;
}
</style>
