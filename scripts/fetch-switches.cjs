/**
 * 官方开关表（HSDK comb-platform）刷新 + 应用到 public/wxgame/game.js。
 *
 * 用法：
 *   node scripts/fetch-switches.cjs            # 拉官方最新值 → 写回 JSON → 自动升级 game.js 的 HSDK 桩
 *   node scripts/fetch-switches.cjs --check    # 只拉取并打印与本地快照的差异，不写任何文件
 *
 * 背景：官方接口 POST .../switch/multi/status 按 switchIdList 同序返回 data 数组，
 * 值 1=开、0=关、-1=未配置；HSDK PlatformWX.checkSwitches 的真实实现是
 *   i[id] = 1 === n.data[a] ? 1 : 0
 * 即 -1 与 0 等价。本脚本按同样规则归一化，得到的就是官方客户端实际使用的开关表。
 * 浏览器直连该接口无 CORS 头（真实 HSDK 会 fetch 失败并退回只有 14 项的内置默认表），
 * 所以把这张真实表内置进 HSDK 桩，等价于模拟「fetch 成功」分支，无需运行时代理。
 *
 * 本文件同时作为共享模块被 scripts/build-wxgame.cjs 引用（buildCsStub / applyToGameJs）。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const API = "https://comb-platform.hortorgames.com/comb-custom-switch-server/api/v1/switch/multi/status";
const JSON_PATH = path.resolve(__dirname, "switches-official.json");
const GAME_JS = path.resolve(__dirname, "../public/wxgame/game.js");

function readSwitches() {
  return JSON.parse(fs.readFileSync(JSON_PATH, "utf8"));
}

/** 生成 HSDK 桩里的 checkSwitches 方法：内置完整官方真实表（已按 1===v?1:0 归一化） */
function buildCsStub(data) {
  const d = data || readSwitches();
  const literal = JSON.stringify(d.switches);
  return "checkSwitches:function(p){var R=" + literal + ";var r={};" +
    "try{var ids=(p&&(p.switchIdList||p.switches))||[];" +
    "for(var i=0;i<ids.length;i++){var k=ids[i];if(typeof k===\"string\")r[k]=(R[k]===1?1:0);}}catch(x){}" +
    "for(var j in R){if(!(j in r))r[j]=R[j];}return Promise.resolve(r);}";
}

/** 把当前 JSON 里的真实表应用到 game.js（幂等；可升级旧固定表/伪造表，也可刷新过期表） */
function applyToGameJs(file, data) {
  const d = data || readSwitches();
  const fresh = buildCsStub(d);
  const s = fs.readFileSync(file, "utf8");
  if (s.indexOf(fresh) >= 0) {
    return { changed: false, msg: "game.js 的 checkSwitches 已是当前官方真实开关表" };
  }
  const re = /checkSwitches:function\(p\)\{[\s\S]*?return Promise\.resolve\(r\);\}/;
  const all = s.match(new RegExp(re.source, "g")) || [];
  if (all.length !== 1) {
    throw new Error("game.js 中 checkSwitches 桩数量为 " + all.length + "（应为 1），请人工检查");
  }
  const s2 = s.replace(re, fresh);
  try {
    new vm.Script(s2);
  } catch (e) {
    throw new Error("真实开关表补丁后语法错误：" + e.message);
  }
  fs.writeFileSync(file, s2);
  return {
    changed: true,
    msg: "game.js 的 checkSwitches 已替换为官方真实开关表（" + Object.keys(d.switches).length + " 项）"
  };
}

async function fetchOfficial(ids, gameVersion) {
  const body = {
    gameId: "xyzwprod", nickName: "", gameTp: "minigame", platform: "minigame",
    gameVersion: gameVersion, uniqueId: "", channel: "hortor", openId: "",
    scene: 1001, defCustomParams: {}, switchIdList: ids
  };
  const r = await fetch(API, {
    method: "POST",
    headers: { accept: "*/*", "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const j = await r.json();
  if (!j.meta || j.meta.errCode !== 0 || !Array.isArray(j.data) || j.data.length !== ids.length) {
    throw new Error("官方接口返回异常：" + JSON.stringify(j).slice(0, 300));
  }
  const out = {};
  ids.forEach((k, i) => { out[k] = j.data[i] === 1 ? 1 : 0; });
  return out;
}

async function main() {
  const checkOnly = process.argv.includes("--check");
  const old = readSwitches();
  const ids = Object.keys(old.switches);
  const fresh = await fetchOfficial(ids, old._gameVersion);
  const diffs = ids
    .filter(k => old.switches[k] !== fresh[k])
    .map(k => ({ name: k, old: old.switches[k], now: fresh[k] }));
  const ones = Object.values(fresh).filter(v => v === 1).length;
  console.log("[switches] 官方返回 " + ids.length + " 项：开 " + ones + " / 关 " + (ids.length - ones) +
    "；与本地快照差异 " + diffs.length + " 项");
  if (diffs.length) console.log(JSON.stringify(diffs, null, 2));
  if (checkOnly) return;
  old.switches = fresh;
  old._fetchedAt = new Date().toISOString();
  old._count = ids.length;
  fs.writeFileSync(JSON_PATH, JSON.stringify(old, null, 2) + "\n");
  console.log("[switches] 已写回 " + path.relative(process.cwd(), JSON_PATH));
  const r = applyToGameJs(GAME_JS, old);
  console.log("[switches] " + r.msg);
}

if (require.main === module) {
  main().catch(e => { console.error("[switches] 失败：" + e.message); process.exit(1); });
}
module.exports = { readSwitches, buildCsStub, applyToGameJs, fetchOfficial };
