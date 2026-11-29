/**
 * 把明文 wx 客户端包同步到 public/wxgame（静态托管用）。
 * 用法：node scripts/build-wxgame.cjs
 * 源目录：环境变量 WXGAME_SRC，默认 D:/tmp/xyzw-poc/wx363（解密后的 2.50.3-wx 包）
 *
 * 只做六件事：
 *  1. 复制客户端文件（game.js / assets / subpackages / odcres / subContext.js / app-config.json）
 *  2. 给 game.js 打 HSDK 桩补丁（广告 SDK 在浏览器里会卡死/跨域失败）+ isLast 补丁
 *  3. 给 shim.js 打设置补丁（音乐/音效/震动/点击特效：首次默认全关，之后记住用户选择）
 *  4. 给 shim.js 打高分屏 DPR 补丁（画布按 devicePixelRatio 渲染，避免画面发虚）
 *  5. 给 index.html 打画布显示尺寸锁（避免物理像素被当 CSS 尺寸 → 画面放大只显示局部）
 *  6. 生成 files.json（shim 启动时把包内文件预载进内存 FS）
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = process.env.WXGAME_SRC || "D:/tmp/xyzw-poc/wx363";
const DEST = path.resolve(__dirname, "../public/wxgame");
const ENTRIES = ["game.js", "app-config.json", "subContext.js", "assets", "odcres", "subpackages"];

function copy(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) copy(path.join(src, name), path.join(dest, name));
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function listFiles(dir, base, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) listFiles(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

/** HSDK（广告/支付/平台登录 SDK）在浏览器里没有真实宿主：
 *  - init 会挂起 → 启动链卡死在 LauncherInit
 *  - weakLogin / login 会走平台接口，浏览器里必然 net error，且会重试到 LoadingError
 *  这里统一换成桩，平台登录放行，真正的账号登录仍由 bin → /login/authuser 完成 */
// 官方开关服务 POST https://comb-platform.hortorgames.com/comb-custom-switch-server/api/v1/switch/multi/status
// 按 switchIdList 同序返回 1/0/-1；HSDK PlatformWX.checkSwitches 用 `1===v?1:0` 归一化（-1 等价 0）。
// 浏览器直连该接口无 CORS 头，真实 HSDK 会 fetch 失败并退回只有 14 项的内置默认表，
// 导致 HortorSwitch._switchResult 缺 195 个开关 → CHECK_SWITCH 恒 false（限时活动、月赛助威等模块误判）。
// 这里把「官方接口成功时归一化后的完整 209 项真实表」内置进桩（数据见 scripts/switches-official.json），
// 等价于模拟真实 fetch 成功分支，无需运行时代理。刷新用：node scripts/fetch-switches.cjs
const { buildCsStub, applyToGameJs } = require("./fetch-switches.cjs");
const CS_STUB = buildCsStub();

function patchGameJs(file) {
  let s = fs.readFileSync(file, "utf8");
  const anchor = "window.HSDK=e,function(){window.boot();";
  const stub =
    'window.HSDK=e,Object.assign(e,{' +
    'init:function(){console.log("[wxgame] stub HSDK init");try{window._hortor_callOnLoad(false,true);}catch(x){}return Promise.resolve({stub:1});},' +
    'login:function(){console.log("[wxgame] stub HSDK login");return Promise.resolve({id:"wxgame",name:"wxgame",authed:true});},' +
    'weakLogin:function(){console.log("[wxgame] stub HSDK weakLogin");return Promise.resolve({id:"wxgame",name:"wxgame",authed:true});},' +
    'tryLogin:function(){return Promise.resolve();},onLogin:function(){},logout:function(){return Promise.resolve();},' +
    'tga:{track:function(){},login:function(){},setUserProperties:function(){}},' +
    'pay:function(){return Promise.resolve({stub:1});},saveImage:function(){return Promise.resolve({stub:1});},' +
    CS_STUB +
    '}),function(){window.boot();';
  if (s.indexOf(anchor) < 0) {
    if (s.indexOf("[wxgame] stub HSDK init") < 0) {
      throw new Error("game.js 未找到 HSDK 锚点，客户端版本可能变了");
    }
    // 已打过 HSDK 桩：把 checkSwitches 统一升级/刷新成当前官方真实开关表（幂等）
    const r = applyToGameJs(file);
    console.log("[wxgame] " + r.msg);
  } else {
    s = s.replace(anchor, stub);
    try {
      new vm.Script(s);
    } catch (e) {
      throw new Error("HSDK 补丁后语法错误：" + e.message);
    }
    fs.writeFileSync(file, s);
    console.log("[wxgame] HSDK.init 已替换为桩");
  }

  // isLast 补丁：消除浏览器里误报的"当前游戏版本不是最新"弹窗。
  // 游戏用 manifest.isLast 判断 IsLastVersion（= !!isNative || isLast）。
  // 浏览器 shim 里 isNative=false、官方 manifest 又不返回 isLast → 恒 false → 弹更新提示。
  // 而该更新走 wx.getUpdateManager（shim 里是 noop），点了无效；本地包版本与官方一致(2.50.3)。
  // 这里把 IsLastVersion 直接设为 true。注意：不要在文件头加注释标记，会破坏 game.js 加载。
  const isLastOld = "g.GlobalVarManager.instance.set(a.GlobalVarKey.IsLastVersion,!!this.isNative||null!==(e=u.isLast)&&void 0!==e&&e)";
  const isLastNew = "g.GlobalVarManager.instance.set(a.GlobalVarKey.IsLastVersion,!0)";
  let s2 = fs.readFileSync(file, "utf8");
  if (s2.indexOf(isLastOld) >= 0) {
    if (s2.split(isLastOld).length - 1 !== 1) throw new Error("IsLastVersion 锚点不唯一，请人工检查");
    s2 = s2.replace(isLastOld, isLastNew);
    try { new vm.Script(s2); } catch (e) { throw new Error("isLast 补丁后语法错误：" + e.message); }
    fs.writeFileSync(file, s2);
    console.log("[wxgame] IsLastVersion 强制为 true（消除版本过低误报）");
  } else if (s2.indexOf(isLastNew) >= 0) {
    console.log("[wxgame] IsLastVersion 已是 true，跳过");
  } else {
    console.warn("[wxgame] 未找到 IsLastVersion 锚点，客户端版本可能变了（版本过低弹窗可能仍在）");
  }
}

/** shim.js 由本项目维护（不在 ENTRIES，源包同步不会覆盖它），这里做幂等补丁：
 *  让设置面板「音乐 / 音效 / 震动 / 点击特效」首次进入默认全关、之后记住用户选择。
 *  客户端 LocalStorage.getBool(StorageKey.MUSIC_OPEN, !0) 缺省 true（全开）；
 *  SaveType GLOBAL → key 无前缀；cc.sys.localStorage.getItem → wx.getStorageSync → shim。
 *  持久化走顶层缓存的浏览器原生 localStorage + 独立 key（不能碰被 Cocos 替换后的
 *  window.localStorage，其 setItem 会回调 wx.setStorageSync("wx_storage") 无限递归）。
 *
 *  整块替换策略：把 shim 的「初始化块」与「storage API 块」替换成下面的目标态，
 *  因此旧版「每次全关」补丁会自动升级，重复运行结果一致（幂等）。 */
const SHIM_INIT_BLOCK = `  // license="true"：跳过首次进入的「用户协议与隐私政策」确认弹窗
  // （游戏用 LocalStorage.getBool("license") 判断，值是字符串 "true"，不能给布尔）
  //
  // 设置面板「音乐 / 音效 / 震动 / 点击特效」：首次进入默认全关，之后记住用户的选择。
  // 客户端用 LocalStorage.getBool(StorageKey.MUSIC_OPEN, !0) 等，缺省 true（全开）；
  // SaveType GLOBAL → key 无前缀；读写经 cc.sys.localStorage → wx.get/setStorageSync → 这里。
  //
  // 关键点：shim.js 在 index.html 里先于 game.js 同步加载，此刻 window.localStorage 还是
  // 浏览器原生实现；game.js 启动后 Cocos 适配层会替换它，替换后的 setItem 会回调
  // wx.setStorageSync("wx_storage",...) 造成无限递归（JSON 指数膨胀至 OOM 卡死）。
  // 所以在顶层缓存原生引用，之后只用它、且只用独立 key，绝不碰 wx_storage 体系。
  var rawLocalStorage = null;
  try { rawLocalStorage = window.localStorage; } catch (e) {}
  var SETTINGS_STORE_KEY = "wxgame_settings_v1";
  var DEFAULT_OFF_SETTINGS = {
    MUSIC_OPEN: "false",
    SOUND_OPEN: "false",
    VIBRATE_OPEN: "false",
    CLICK_EFFECT_OPEN: "false"
  };

  function loadSavedSettings() {
    try {
      var raw = rawLocalStorage && rawLocalStorage.getItem(SETTINGS_STORE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== "object") return null;
      var out = {};
      Object.keys(DEFAULT_OFF_SETTINGS).forEach(function (k) {
        if (obj[k] === "true" || obj[k] === "false") out[k] = obj[k];
      });
      return Object.keys(out).length ? out : null;
    } catch (e) { return null; }
  }
  function saveSettings(vals) {
    try { rawLocalStorage && rawLocalStorage.setItem(SETTINGS_STORE_KEY, JSON.stringify(vals)); } catch (e) {}
  }

  // savedSettings === null 表示「从未保存过」= 首次进入；否则完全以用户保存的值为准。
  // 想恢复出厂全关：在控制台执行 localStorage.removeItem("wxgame_settings_v1")。
  var savedSettings = loadSavedSettings();
  var storage = { license: "true" };
  try { storage = JSON.parse(localStorage.getItem("wx_storage") || "{}") || {}; } catch (e) { storage = {}; }
  Object.keys(DEFAULT_OFF_SETTINGS).forEach(function (k) {
    storage[k] = savedSettings && (k in savedSettings) ? savedSettings[k] : DEFAULT_OFF_SETTINGS[k];
  });
  if (!savedSettings) {
    savedSettings = {};
    Object.keys(DEFAULT_OFF_SETTINGS).forEach(function (k) { savedSettings[k] = DEFAULT_OFF_SETTINGS[k]; });
    saveSettings(savedSettings);
  }

  // 同源的其它游戏实例（多账号 iframe）改了设置 → 同步到本实例内存，切屏时状态一致
  try {
    window.addEventListener("storage", function (ev) {
      if (!ev.key || ev.key !== SETTINGS_STORE_KEY || !ev.newValue) return;
      try {
        var obj = JSON.parse(ev.newValue);
        if (!obj || typeof obj !== "object") return;
        savedSettings = savedSettings || {};
        Object.keys(DEFAULT_OFF_SETTINGS).forEach(function (k) {
          if (obj[k] === "true" || obj[k] === "false") {
            savedSettings[k] = obj[k];
            storage[k] = obj[k];
          }
        });
      } catch (e) {}
    });
  } catch (e) {}

`;

const SHIM_STORAGE_BLOCK = `    getStorageSync: function (k) {
      // 游戏启动早期会 clearStorage 清缓存，license 不能在 storage 里兜（会被清掉），这里固定返回已同意
      if (k === "license") return "true";
      if (k in storage) return storage[k];
      // clearStorageSync 之后：回到用户保存的值（或首次默认全关），而不是写死默认
      if (k in DEFAULT_OFF_SETTINGS) {
        return savedSettings && (k in savedSettings) ? savedSettings[k] : DEFAULT_OFF_SETTINGS[k];
      }
      return "";
    },
    // 内存实现 + 四个设置项持久化到原生 localStorage 的独立 key。
    // 注意：不能调被 Cocos 替换后的 window.localStorage.setItem —— 那个 polyfill 会回调
    // wx.setStorageSync("wx_storage",...) 造成无限递归（JSON 指数膨胀至 OOM，见 p62 探针）。
    setStorageSync: function (k, v) {
      storage[k] = v;
      // 用户在设置面板改动 → 立即落盘，之后所有游戏实例 / 重启 App 都保持该选择
      if (k in DEFAULT_OFF_SETTINGS) {
        var val = String(v);
        if (val === "true" || val === "false") {
          savedSettings = savedSettings || {};
          savedSettings[k] = val;
          saveSettings(savedSettings);
        }
      }
    },
    removeStorageSync: function (k) { delete storage[k]; },
    clearStorageSync: function () { storage = {}; },
`;

function replaceBlock(s, startMark, endMark, block, label) {
  const a = s.indexOf(startMark);
  const b = endMark ? s.indexOf(endMark, a) : -1;
  if (a < 0 || (endMark && b < a)) {
    throw new Error("shim.js 未找到「" + label + "」锚点，客户端版本可能变了");
  }
  const end = endMark ? b : a + startMark.length;
  return s.slice(0, a) + block + s.slice(end);
}

function patchShimJs(file) {
  if (!fs.existsSync(file)) {
    console.warn("[wxgame] shim.js 不存在，跳过设置补丁");
    return;
  }
  let s = fs.readFileSync(file, "utf8");
  const target =
    replaceBlock(s, '  // license="true"：', "  // Cocos 的 mini-game 适配层", SHIM_INIT_BLOCK, "初始化块");
  const final = replaceBlock(
    target,
    "    getStorageSync: function (k) {",
    "    getStorageInfoSync: function ()",
    SHIM_STORAGE_BLOCK,
    "storage API 块"
  );
  if (final === s) {
    console.log("[wxgame] shim.js 设置持久化补丁已是新版，跳过");
    return;
  }
  try { new vm.Script(final); } catch (e) { throw new Error("shim 补丁后语法错误：" + e.message); }
  fs.writeFileSync(file, final);
  console.log("[wxgame] shim.js 设置补丁已应用/升级（首次全关 + 记住用户选择）");
}

/* ---------------- 高分屏 DPR 补丁 ----------------
 * 现象：手机高分屏（DPR 2/3）上整个游戏画面发虚。
 * 根因：Cocos mini-game 适配层执行 `window.devicePixelRatio = wx.getSystemInfoSync().devicePixelRatio`，
 *   原版 shim 的 getSystemInfoSync 只返回 pixelRatio、没有 devicePixelRatio 字段 → 被写成 undefined；
 *   随后 cc.view._setupContainer 用 Math.min(_maxPixelRatio, window.devicePixelRatio||1) 得 1，
 *   画布物理像素 = 逻辑像素（如 412x873），浏览器把它拉伸到 1236x2619 显示 → 糊。
 * 修法：① shim 顶层缓存原生 DPR；② getSystemInfoSync 补 devicePixelRatio 字段（用缓存值，
 *   因为此刻 window.devicePixelRatio 可能已被适配层改坏）；③ createCanvas 物理像素按 DPR 放大。
 * 幂等：三处各自独立检测目标态，重复运行结果一致。 */
const DPR_CACHE_ANCHOR = "  var NativeWS = window.WebSocket;\n  window.__NativeWS = NativeWS;";
const DPR_CACHE_BLOCK = `  var NativeWS = window.WebSocket;
  window.__NativeWS = NativeWS;
  // 必须在 game.js 加载前缓存真实设备像素比：Cocos mini-game 适配层会用
  // wx.getSystemInfoSync().devicePixelRatio 覆盖 window.devicePixelRatio（缺字段就写成 undefined），
  // 之后 cc.view._setupContainer 用 Math.min(_maxPixelRatio, window.devicePixelRatio||1) 决定
  // 画布物理像素。缺这个字段 = 按 1 倍渲染，在 DPR=2/3 的手机上被拉伸放大 → 整个画面发虚。
  var NATIVE_DPR = window.devicePixelRatio || 1;`;
const DPR_SYS_OLD = "        pixelRatio: window.devicePixelRatio || 1, statusBarHeight: 0,";
const DPR_SYS_NEW = `        // devicePixelRatio 必须给：Cocos mini-game 适配层用它覆盖 window.devicePixelRatio，
        // 缺字段会被写成 undefined，cc.view 就按 1 倍渲染 → 高分屏画面发虚。
        // 用顶层缓存的 NATIVE_DPR（此时 window.devicePixelRatio 可能已被适配层改坏）。
        pixelRatio: NATIVE_DPR, devicePixelRatio: NATIVE_DPR, statusBarHeight: 0,`;
const DPR_CANVAS_OLD = `        c.width = window.innerWidth || 375;
        c.height = window.innerHeight || 667;`;
const DPR_CANVAS_NEW = `        // 物理像素按设备像素比放大、CSS 尺寸保持 100%（=逻辑像素），高分屏才不会把
        // 一张 1 倍位图拉伸显示。引擎 cc.view._setupContainer 之后会按 devicePixelRatio 重设一次。
        c.width = Math.round((window.innerWidth || 375) * NATIVE_DPR);
        c.height = Math.round((window.innerHeight || 667) * NATIVE_DPR);`;

function patchShimDpr(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  let changed = 0;
  if (!s.includes("var NATIVE_DPR = window.devicePixelRatio || 1;")) {
    if (!s.includes(DPR_CACHE_ANCHOR)) throw new Error("shim.js DPR 补丁：未找到 NativeWS 锚点");
    s = s.replace(DPR_CACHE_ANCHOR, DPR_CACHE_BLOCK);
    changed++;
  }
  if (!s.includes("devicePixelRatio: NATIVE_DPR")) {
    if (!s.includes(DPR_SYS_OLD)) throw new Error("shim.js DPR 补丁：未找到 getSystemInfoSync 的 pixelRatio 行");
    s = s.replace(DPR_SYS_OLD, DPR_SYS_NEW);
    changed++;
  }
  if (!s.includes("c.width = Math.round((window.innerWidth || 375) * NATIVE_DPR);")) {
    if (!s.includes(DPR_CANVAS_OLD)) throw new Error("shim.js DPR 补丁：未找到 createCanvas 的宽高赋值");
    s = s.replace(DPR_CANVAS_OLD, DPR_CANVAS_NEW);
    changed++;
  }
  if (!changed) {
    console.log("[wxgame] shim.js DPR 补丁已是新版，跳过");
    return;
  }
  try { new vm.Script(s); } catch (e) { throw new Error("shim DPR 补丁后语法错误：" + e.message); }
  fs.writeFileSync(file, s);
  console.log("[wxgame] shim.js DPR 补丁已应用（" + changed + " 处）");
}

/** index.html 由本项目维护（不在 ENTRIES，换包不会覆盖），这里仍做幂等补丁防止手工换包残留。
 *  原因：mini-game 适配层只把 canvas.width/height 放大到物理像素，且会清空 canvas 的内联
 *  style、不设 CSS 尺寸 → 画布按「固有尺寸」(= 物理像素) 布局，高分屏上放大 DPR 倍只显示
 *  局部。用 !important 把上屏画布显示尺寸锁为视口逻辑像素，物理像素仍由 shim 按 DPR 放大。 */
const CANVAS_LOCK_ANCHOR = "      canvas {\n        display: block;";
const CANVAS_LOCK_CSS = `      /* 引擎的 mini-game 适配层只按 devicePixelRatio 放大 canvas.width/height（物理像素），
         却会清空 canvas 的内联 style，且不设置 CSS 尺寸。此时画布会以「固有尺寸」
         (= 物理像素，如 1236x2619) 参与布局 → 高分屏上被放大 DPR 倍、只能显示局部。
         用 !important 把上屏画布的显示尺寸锁死为视口逻辑像素（100%），
         物理像素仍由 shim 按 DPR 放大 → 画面既高清又完整。 */
      #GameCanvas {
        position: absolute !important;
        top: 0 !important;
        left: 0 !important;
        width: 100% !important;
        height: 100% !important;
        max-width: 100% !important;
        max-height: 100% !important;
        display: block !important;
      }
`;

function patchIndexHtml(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes("#GameCanvas {")) {
    console.log("[wxgame] index.html 画布显示尺寸锁已是新版，跳过");
    return;
  }
  if (!s.includes(CANVAS_LOCK_ANCHOR)) throw new Error("index.html 未找到 canvas 样式锚点，客户端版本可能变了");
  s = s.replace(CANVAS_LOCK_ANCHOR, CANVAS_LOCK_CSS + CANVAS_LOCK_ANCHOR);
  fs.writeFileSync(file, s);
  console.log("[wxgame] index.html 画布显示尺寸锁已注入");
}

if (!fs.existsSync(SRC)) throw new Error("源目录不存在：" + SRC);
fs.mkdirSync(DEST, { recursive: true });
for (const name of ENTRIES) copy(path.join(SRC, name), path.join(DEST, name));
patchGameJs(path.join(DEST, "game.js"));
patchShimJs(path.join(DEST, "shim.js"));
patchShimDpr(path.join(DEST, "shim.js"));
patchIndexHtml(path.join(DEST, "index.html"));

const files = [];
for (const name of ENTRIES) {
  const full = path.join(DEST, name);
  if (fs.statSync(full).isDirectory()) listFiles(full, DEST, files);
  else files.push(name);
}
files.sort();
fs.writeFileSync(path.join(DEST, "files.json"), JSON.stringify(files));
const total = files.reduce((n, f) => n + fs.statSync(path.join(DEST, f)).size, 0);
console.log(`[wxgame] files.json: ${files.length} 个文件，${(total / 1048576).toFixed(1)} MB`);
