/**
 * 把明文 wx 客户端包同步到 public/wxgame（静态托管用）。
 * 用法：node scripts/build-wxgame.cjs
 * 源目录：环境变量 WXGAME_SRC，默认 D:/tmp/xyzw-poc/wx363（解密后的 2.50.3-wx 包）
 *
 * 只做三件事：
 *  1. 复制客户端文件（game.js / assets / subpackages / odcres / subContext.js / app-config.json）
 *  2. 给 game.js 打 HSDK 桩补丁（广告 SDK 在浏览器里会卡死/跨域失败）
 *  3. 生成 files.json（shim 启动时把包内文件预载进内存 FS）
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
    'pay:function(){return Promise.resolve({stub:1});},saveImage:function(){return Promise.resolve({stub:1});}' +
    '}),function(){window.boot();';
  if (s.indexOf(anchor) < 0) {
    if (s.indexOf("[wxgame] stub HSDK init") > 0) {
      console.log("[wxgame] game.js 已打过 HSDK 补丁，跳过");
      return;
    }
    throw new Error("game.js 未找到 HSDK 锚点，客户端版本可能变了");
  }
  s = s.replace(anchor, stub);
  try {
    new vm.Script(s);
  } catch (e) {
    throw new Error("HSDK 补丁后语法错误：" + e.message);
  }
  fs.writeFileSync(file, s);
  console.log("[wxgame] HSDK.init 已替换为桩");
}

if (!fs.existsSync(SRC)) throw new Error("源目录不存在：" + SRC);
fs.mkdirSync(DEST, { recursive: true });
for (const name of ENTRIES) copy(path.join(SRC, name), path.join(DEST, name));
patchGameJs(path.join(DEST, "game.js"));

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
