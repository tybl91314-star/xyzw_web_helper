<template>
  <div class="camp-member-stats">
    <n-tabs v-model:value="campView" type="segment" animated>
      <n-tab-pane name="members" tab="成员攻打情况">
        <n-data-table :columns="columns" :data="stats" :row-key="(row) => row.roleId"
          :bordered="false" :loading="loading" :pagination="false" size="small" striped
          table-layout="fixed" :max-height="520" />
      </n-tab-pane>
      <n-tab-pane name="report" tab="营地战报">
        <div class="report-toolbar">
          <n-button size="small" :disabled="!previewUrl || loading" @click="openViewer">全屏查看</n-button>
          <n-button size="small" type="primary" :disabled="!reportData || loading"
            :loading="exporting" @click="exportBattleReport">导出战报</n-button>
        </div>
        <div v-if="buildingPreview" class="report-loading"><n-spin size="small" /> 正在生成战报…</div>
        <div v-else-if="previewUrl" class="report-preview" @click="openViewer">
          <img :src="previewUrl" alt="营地战报预览" />
        </div>
        <n-empty v-else description="数据加载完成后生成营地战报" />
      </n-tab-pane>
    </n-tabs>

    <teleport to="body">
      <div v-if="viewerVisible" class="camp-report-viewer" @wheel.prevent="onViewerWheel">
        <div class="viewer-toolbar">
          <button type="button" @click.stop="zoomBy(-0.2)">－</button>
          <span>{{ Math.round(viewerScale * 100) }}%</span>
          <button type="button" @click.stop="zoomBy(0.2)">＋</button>
          <button type="button" @click.stop="resetViewer">复原</button>
          <button type="button" @click.stop="viewerVisible = false">退出全屏</button>
        </div>
        <div class="viewer-stage" @pointerdown="onPointerDown" @pointermove="onPointerMove"
          @pointerup="onPointerUp" @pointercancel="onPointerUp">
          <img :src="previewUrl" alt="营地战报全屏查看"
            :style="{ transform: `translate(${viewerX}px, ${viewerY}px) scale(${viewerScale})` }"
            draggable="false" />
        </div>
      </div>
    </teleport>
  </div>
</template>

<script setup>
import { h, ref } from "vue";
import { NAvatar, useMessage } from "naive-ui";
import { useTokenStore } from "@/stores/tokenStore";
import { runCampMemberAttackStats } from "@/utils/batch/clubWarCamp.js";
import { downloadCanvasAsImage } from "@/utils/imageExport";

const tokenStore = useTokenStore();
const message = useMessage();
const loading = ref(false);
const exporting = ref(false);
const buildingPreview = ref(false);
const stats = ref([]);
const reportData = ref(null);
const previewUrl = ref("");
const campView = ref("members");
const viewerVisible = ref(false);
const viewerScale = ref(1);
const viewerX = ref(0);
const viewerY = ref(0);
const viewerPointers = new Map();
let dragStart = null;
let pinchStart = null;

const columns = [
  { title: "序号", key: "index", width: 40, align: "center", render: (_row, index) => index + 1 },
  {
    title: "成员", key: "name", width: 88, align: "center",
    render: (row) => h("div", { class: "camp-member-cell" }, [
      h(NAvatar, { round: true, size: 34, src: row.headImg || "/icons/xiaoyugan.png" }),
      h("div", { class: "camp-member-name", title: row.name }, row.name),
    ]),
  },
  { title: "成功数", key: "successes", width: 52, align: "center" },
  { title: "失败数", key: "failures", width: 52, align: "center" },
  { title: "剩余可成功数", key: "remainingSuccesses", width: 76, align: "center" },
];

const loadStats = async () => {
  if (loading.value) return;
  const token = tokenStore.selectedToken;
  if (!token) return message.warning("请先选择账号");
  if (tokenStore.getWebSocketStatus(token.id) !== "connected") {
    return message.warning("游戏连接尚未建立，请稍后重试");
  }
  loading.value = true;
  stats.value = [];
  reportData.value = null;
  previewUrl.value = "";
  try {
    const result = await runCampMemberAttackStats({
      addLog: () => {},
      send: (command, params, timeout) =>
        tokenStore.sendMessageWithPromise(token.id, command, params, timeout),
    });
    stats.value = result.stats;
    reportData.value = result.report;
    await refreshReportPreview();
    if (result.report?.rankError) {
      message.warning(`成员数据已读取，但排行榜读取失败：${result.report.rankError}`, {
        duration: 8000,
      });
    } else {
      message.success(`已读取 ${result.stats.length} 名俱乐部成员`);
    }
  } catch (error) {
    message.error(`成员攻打情况读取失败：${error.message}`);
  } finally {
    loading.value = false;
  }
};

const formatDate = (date) => {
  const value = new Date(date || Date.now());
  return [value.getFullYear(), value.getMonth() + 1, value.getDate()]
    .map((part, index) => index ? String(part).padStart(2, "0") : String(part)).join(".");
};
const difficultyName = (value) => ["-", "普通", "困难", "炼狱"][value] || "-";
// 身份由区域内固定格位决定，同一区域同时包含统帅、骁将和先锋。
const identityName = (value) => ["-", "统帅", "骁将", "先锋"][value] || "-";
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row?.[key] || 0), 0);
const scoreText = (value) => value === null || value === undefined ? "-" : value;
const rankText = (value) => Number.isFinite(Number(value)) && Number(value) > 0
  ? `第 ${Number(value)} 名`
  : "-";

const roundedRect = (ctx, x, y, width, height, radius, fill, stroke) => {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
};
const fittedText = (ctx, text, maxWidth) => {
  const value = String(text ?? "-");
  if (ctx.measureText(value).width <= maxWidth) return value;
  let result = value;
  while (result.length && ctx.measureText(`${result}…`).width > maxWidth) result = result.slice(0, -1);
  return `${result}…`;
};
const loadAvatar = (src) => new Promise((resolve) => {
  if (!src) return resolve(null);
  const image = new Image();
  const timer = setTimeout(() => resolve(null), 2500);
  image.crossOrigin = "anonymous";
  image.onload = () => { clearTimeout(timer); resolve(image); };
  image.onerror = () => { clearTimeout(timer); resolve(null); };
  image.src = src;
});
const drawAvatar = (ctx, image, name, x, y, size, color) => {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  if (image) ctx.drawImage(image, x, y, size, size);
  else {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = "#fff";
    ctx.font = "600 17px Microsoft YaHei, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(name || "?").slice(0, 1), x + size / 2, y + size / 2);
  }
  ctx.restore();
};
const drawSummary = (ctx, x, y, width, items, theme) => {
  roundedRect(ctx, x, y, width, 94, 12, theme.soft, theme.border);
  const cellWidth = width / items.length;
  items.forEach((item, index) => {
    const center = x + cellWidth * (index + 0.5);
    ctx.fillStyle = theme.strong;
    ctx.font = "700 25px Microsoft YaHei, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(item.value), center, y + 39);
    ctx.fillStyle = "#7d7a70";
    ctx.font = "14px Microsoft YaHei, sans-serif";
    ctx.fillText(item.label, center, y + 69);
  });
};

const drawTable = async ({ ctx, x, y, width, rows, side, theme }) => {
  const headers = ["序号", "成员", "身份", "难度", "战报", "攻成", "攻败", "防成", "防败", "状态"];
  const ratios = [0.045, 0.18, 0.07, 0.075, 0.21, 0.065, 0.065, 0.065, 0.065, 0.16];
  const positions = [x];
  ratios.forEach((ratio) => positions.push(positions.at(-1) + width * ratio));
  const headerHeight = 43;
  const rowHeight = 39;
  const sectionHeight = 25;
  roundedRect(ctx, x, y, width, headerHeight, 8, theme.header);
  ctx.fillStyle = "#fff";
  ctx.font = "600 14px Microsoft YaHei, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  headers.forEach((header, index) =>
    ctx.fillText(header, (positions[index] + positions[index + 1]) / 2, y + headerHeight / 2));

  const visibleRows = rows.slice(0, 30);
  const avatars = await Promise.all(visibleRows.map((row) => loadAvatar(row.headImg)));
  let rowY = y + headerHeight;
  visibleRows.forEach((row, index) => {
    if (index === 0 || row.region !== visibleRows[index - 1]?.region) {
      ctx.fillStyle = theme.section;
      ctx.fillRect(x, rowY, width, sectionHeight);
      ctx.fillStyle = theme.strong;
      ctx.font = "600 13px Microsoft YaHei, sans-serif";
      ctx.textAlign = "center";
      const section = ["-", "上部·区域1", "中部·区域2", "下部·区域3"][row.region] ||
        `${index + 1}—${Math.min(index + 10, visibleRows.length)} 名`;
      ctx.fillText(section, x + width / 2, rowY + sectionHeight / 2);
      rowY += sectionHeight;
    }
    ctx.fillStyle = index % 2 ? "#fbfaf4" : theme.row;
    ctx.fillRect(x, rowY, width, rowHeight);
    const identityColors = { 1: "#f8d8d3", 2: "#faefbd", 3: "#d9f0d3" };
    const difficultyColors = { 3: "#f8d8d3", 2: "#faefbd", 1: "#d9f0d3" };
    ctx.fillStyle = identityColors[row.identity] || "rgba(0,0,0,.025)";
    ctx.fillRect(positions[2], rowY, positions[3] - positions[2], rowHeight);
    ctx.fillStyle = !row.defeated && difficultyColors[row.difficulty] || "rgba(0,0,0,.025)";
    ctx.fillRect(positions[3], rowY, positions[4] - positions[3], rowHeight);
    ctx.strokeStyle = "rgba(84,82,73,.08)";
    ctx.beginPath(); ctx.moveTo(x, rowY + rowHeight); ctx.lineTo(x + width, rowY + rowHeight); ctx.stroke();
    const centerY = rowY + rowHeight / 2;
    ctx.font = "14px Microsoft YaHei, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = "#57554d";
    ctx.fillText(String(index + 1), (positions[0] + positions[1]) / 2, centerY);
    drawAvatar(ctx, avatars[index], row.name, positions[1] + 7, rowY + 5, 29, theme.header);
    ctx.textAlign = "left";
    ctx.fillStyle = "#292821";
    ctx.font = "600 14px Microsoft YaHei, sans-serif";
    ctx.fillText(fittedText(ctx, row.name, positions[2] - positions[1] - 48), positions[1] + 43, centerY);
    const values = [identityName(row.identity), row.defeated ? "" : difficultyName(row.difficulty),
      row.attackReport || "-", row.successes || 0, row.failures || 0,
      row.defenseWins || 0, row.defenseLosses || 0,
      row.nodeId ? (row.defeated ? "已击破" : `剩${row.remainingHp || 0}命`) : "未布阵"];
    values.forEach((value, valueIndex) => {
      ctx.textAlign = "center";
      ctx.font = valueIndex === values.length - 1 ? "600 13px Microsoft YaHei, sans-serif" :
        valueIndex === 2 ? "12px Microsoft YaHei, sans-serif" : "14px Microsoft YaHei, sans-serif";
      ctx.fillStyle = valueIndex === values.length - 1
        ? (String(value).includes("完成") || String(value).includes("击破") ? "#169b84" : "#d65e46") : "#57554d";
      const cellCenterX = (positions[valueIndex + 2] + positions[valueIndex + 3]) / 2;
      if (valueIndex === 1 && row.difficulty === 1 && !row.defeated) {
        ctx.fillText(String(value), cellCenterX, centerY - 7);
        const activeHearts = Math.max(0, 3 - Number(row.defenseLosses || 0));
        ctx.font = "11px sans-serif";
        [-11, 0, 11].forEach((offset, heartIndex) => {
          ctx.fillStyle = heartIndex < activeHearts ? "#df5261" : "#b9b9b9";
          ctx.fillText("♥", cellCenterX + offset, centerY + 10);
        });
      } else {
        ctx.fillText(fittedText(ctx, value, positions[valueIndex + 3] - positions[valueIndex + 2] - 8), cellCenterX, centerY);
      }
    });
    rowY += rowHeight;
  });
};

const buildReportCanvas = async (report) => {
  const ownRows = report.ownMembers || [];
  const opponentRows = report.opponentMembers || [];
  const width = 1800;
  const height = 245 + 43 + Math.max(30, ownRows.length, opponentRows.length) * 39 + 3 * 25 + 75;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f8f5e9";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#24231e";
  ctx.textAlign = "center";
  ctx.font = "700 27px Microsoft YaHei, sans-serif";
  ctx.fillText(`${formatDate(report.generatedAt)}  ${report.clubName} VS ${report.opponentName}  营地战报`, width / 2, 44);
  ctx.strokeStyle = "#77a69b"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(70, 66); ctx.lineTo(width - 70, 66); ctx.stroke();

  const gap = 28;
  const panelWidth = (width - 140 - gap) / 2;
  const leftX = 70;
  const rightX = leftX + panelWidth + gap;
  const ownTheme = { header: "#159887", strong: "#158c7e", soft: "#e8f5f1", border: "#aed8cf", row: "#eef8f5", section: "#d7eee9" };
  const enemyTheme = { header: "#d7663f", strong: "#cb623e", soft: "#fff0e8", border: "#efc5b4", row: "#fff5ef", section: "#fae2d6" };
  ctx.textAlign = "left";
  ctx.fillStyle = ownTheme.strong; ctx.font = "700 22px Microsoft YaHei, sans-serif";
  ctx.fillText(fittedText(ctx,
    `我方 · ${report.clubName}    本周总分：${scoreText(report.ownWeekScore)}    当前排名：${rankText(report.ownRank)}`,
    panelWidth), leftX, 101);
  ctx.fillStyle = enemyTheme.strong;
  ctx.fillText(fittedText(ctx,
    `敌方 · ${report.opponentName}    本周总分：${scoreText(report.opponentWeekScore)}    当前排名：${rankText(report.opponentRank)}`,
    panelWidth), rightX, 101);
  drawSummary(ctx, leftX, 116, panelWidth, [
    { label: "今日分数", value: scoreText(report.ownTodayScore) },
    { label: "进攻成功", value: sum(ownRows, "successes") },
    { label: "进攻失败", value: sum(ownRows, "failures") },
    { label: "防守成功", value: sum(ownRows, "defenseWins") },
    { label: "防守失败", value: sum(ownRows, "defenseLosses") },
    { label: "存活", value: report.ownAlive ?? "-" },
  ], ownTheme);
  drawSummary(ctx, rightX, 116, panelWidth, [
    { label: "今日分数", value: scoreText(report.opponentTodayScore) },
    { label: "进攻成功", value: sum(opponentRows, "successes") },
    { label: "进攻失败", value: sum(opponentRows, "failures") },
    { label: "防守成功", value: sum(opponentRows, "defenseWins") },
    { label: "防守失败", value: sum(opponentRows, "defenseLosses") },
    { label: "存活", value: report.opponentAlive ?? "-" },
  ], enemyTheme);
  await Promise.all([
    drawTable({ ctx, x: leftX, y: 225, width: panelWidth, rows: ownRows, side: "own", theme: ownTheme }),
    drawTable({ ctx, x: rightX, y: 225, width: panelWidth, rows: opponentRows, side: "enemy", theme: enemyTheme }),
  ]);
  ctx.fillStyle = "#9a968a"; ctx.textAlign = "right"; ctx.font = "12px Microsoft YaHei, sans-serif";
  ctx.fillText(`生成时间：${new Date().toLocaleString("zh-CN", { hour12: false })}`, width - 70, height - 24);
  return canvas;
};

const exportBattleReport = async () => {
  if (!reportData.value || exporting.value) return;
  exporting.value = true;
  try {
    const canvas = await buildReportCanvas(reportData.value);
    const filename = `${formatDate(reportData.value.generatedAt)}_${reportData.value.clubName}_VS_${reportData.value.opponentName}_营地战报.png`
      .replace(/[\\/:*?"<>|]/g, "_");
    await downloadCanvasAsImage(canvas, filename);
    message.success("营地战报已导出");
  } catch (error) {
    message.error(`营地战报导出失败：${error.message}`);
  } finally {
    exporting.value = false;
  }
};

const refreshReportPreview = async () => {
  if (!reportData.value) return;
  buildingPreview.value = true;
  try {
    const canvas = await buildReportCanvas(reportData.value);
    previewUrl.value = canvas.toDataURL("image/png");
  } finally {
    buildingPreview.value = false;
  }
};
const resetViewer = () => {
  viewerScale.value = 1;
  viewerX.value = 0;
  viewerY.value = 0;
  viewerPointers.clear();
  dragStart = null;
  pinchStart = null;
};
const openViewer = () => {
  if (!previewUrl.value) return;
  resetViewer();
  viewerVisible.value = true;
};
const zoomBy = (amount) => {
  viewerScale.value = Math.min(5, Math.max(0.25, viewerScale.value + amount));
};
const onViewerWheel = (event) => zoomBy(event.deltaY < 0 ? 0.15 : -0.15);
const pointerDistance = () => {
  const points = [...viewerPointers.values()];
  return points.length < 2 ? 0 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
};
const onPointerDown = (event) => {
  event.currentTarget.setPointerCapture?.(event.pointerId);
  viewerPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (viewerPointers.size === 1) {
    dragStart = { x: event.clientX, y: event.clientY, viewerX: viewerX.value, viewerY: viewerY.value };
  } else if (viewerPointers.size === 2) {
    pinchStart = { distance: pointerDistance(), scale: viewerScale.value };
    dragStart = null;
  }
};
const onPointerMove = (event) => {
  if (!viewerPointers.has(event.pointerId)) return;
  viewerPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (viewerPointers.size === 2 && pinchStart?.distance) {
    viewerScale.value = Math.min(5, Math.max(0.25,
      pinchStart.scale * pointerDistance() / pinchStart.distance));
  } else if (viewerPointers.size === 1 && dragStart) {
    viewerX.value = dragStart.viewerX + event.clientX - dragStart.x;
    viewerY.value = dragStart.viewerY + event.clientY - dragStart.y;
  }
};
const onPointerUp = (event) => {
  viewerPointers.delete(event.pointerId);
  pinchStart = null;
  if (viewerPointers.size === 1) {
    const point = [...viewerPointers.values()][0];
    dragStart = { x: point.x, y: point.y, viewerX: viewerX.value, viewerY: viewerY.value };
  } else dragStart = null;
};

defineExpose({ loadStats });
</script>

<style scoped>
.camp-member-stats { width: 100%; min-width: 0; }
.report-toolbar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 10px; }
.report-loading { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 240px; }
.report-preview { max-height: 560px; overflow: auto; cursor: zoom-in; background: #151515; }
.report-preview img { display: block; width: 100%; height: auto; }
:deep(.camp-member-cell) { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 3px 0; }
:deep(.camp-member-name) { width: 80px; max-width: 100%; overflow: hidden; font-size: 12px; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
:deep(.n-data-table-th), :deep(.n-data-table-td) { padding-right: 3px !important; padding-left: 3px !important; white-space: normal !important; word-break: break-all; }
</style>

<style>
.camp-report-viewer { position: fixed; z-index: 10000; inset: 0; overflow: hidden; background: rgba(0, 0, 0, .94); }
.camp-report-viewer .viewer-toolbar { position: absolute; z-index: 2; top: max(12px, env(safe-area-inset-top)); right: 12px; display: flex; align-items: center; gap: 8px; padding: 8px; color: #fff; border-radius: 8px; background: rgba(20, 20, 20, .78); }
.camp-report-viewer .viewer-toolbar button { min-width: 38px; height: 34px; padding: 0 10px; color: #fff; border: 1px solid rgba(255,255,255,.35); border-radius: 5px; background: rgba(255,255,255,.12); }
.camp-report-viewer .viewer-stage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; touch-action: none; cursor: grab; }
.camp-report-viewer .viewer-stage:active { cursor: grabbing; }
.camp-report-viewer .viewer-stage img { width: min(94vw, 1800px); max-width: none; height: auto; transform-origin: center center; user-select: none; will-change: transform; }
@media (max-width: 600px) {
  .camp-report-viewer .viewer-toolbar { right: 6px; left: 6px; justify-content: center; gap: 5px; }
  .camp-report-viewer .viewer-toolbar button { min-width: 34px; padding: 0 7px; font-size: 12px; }
}
</style>
