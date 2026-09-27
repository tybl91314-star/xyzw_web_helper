// 图鉴数据监控 独立版入口：自带 BON 编解码 + lz4 解密，不依赖游戏页全局变量
import { g_utils } from "../src/utils/bonProtocol.js";

(function () {
  "use strict";
  var TAG = "[图鉴数据监控]";
  var win = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

  // 只抓图鉴相关的响应：role_getroleinfo（含图鉴字段）+ 所有 book 协议
  var CMD_FILTER = /role_getroleinfo|book/i;
  var IGNORE = /^(_sys|heart)/i;

  var logs = [];
  var capturing = true; // 默认自动抓取：勾选脚本后刷新页面即可捕获登录期 role_getroleinfo
  var recvCount = 0; // 收到的全部帧数（不过滤，用于诊断 hook 是否生效）
  var parseErrCount = 0;
  var lastCmd = "-";

  function record(dir, cmd, params) {
    if (!capturing) return;
    if (!cmd || IGNORE.test(cmd) || !CMD_FILTER.test(cmd)) return;
    var json = "";
    try {
      json = JSON.stringify(params);
    } catch (e) {
      json = String(params);
    }
    // 超长响应（如 role_getroleinforesp 全量角色数据）截断，避免主线程卡顿引发游戏断线重连
    if (json.length > 4000) {
      json = json.substring(0, 4000) + "…(已截断,总长" + json.length + "字符)";
    }
    logs.push({ time: new Date().toLocaleTimeString(), dir: dir, cmd: cmd, json: json });
    if (logs.length > 50) logs.shift();
    render();
    console.log(TAG, dir, cmd, json ? json.substring(0, 500) : "");
  }

  // ---------- 发送方向 ----------
  function hookSend(ws, method) {
    var original = ws[method];
    if (!original || ws["_bookmon_hooked_" + method]) return;
    ws["_bookmon_hooked_" + method] = true;
    ws[method] = function (data) {
      try {
        var parsed = data;
        if (typeof data === "string") {
          try { parsed = JSON.parse(data); } catch (e) {}
        }
        if (parsed && typeof parsed === "object") {
          var cmd = parsed.cmd || "";
          var params = null;
          try {
            if (parsed.body != null && typeof parsed.body === "object" && !(parsed.body instanceof win.Uint8Array)) {
              params = parsed.body;
            } else if (parsed.body != null) {
              params = g_utils.bon.decode(parsed.body);
            }
          } catch (e) {}
          record("send", cmd, params);
        }
      } catch (e) {}
      return original.apply(this, arguments);
    };
  }

  // ---------- 接收方向：用自带 g_utils.parse 解帧（自动解密+lz4+bon） ----------
  function handlePacket(packet) {
    if (!packet || typeof packet !== "object") return;
    var cmd = packet.cmd || "";
    recvCount++;
    if (cmd && cmd !== lastCmd) lastCmd = cmd;
    var params = null;
    try {
      params = packet.rawData !== undefined ? packet.rawData : packet.body;
    } catch (e) {}
    record("recv", cmd, params);
  }

  function parseFrame(data, ctx) {
    try {
      if (typeof data === "string") {
        try { handlePacket(JSON.parse(data)); } catch (e) {}
        return;
      }
      var buffer = data instanceof ArrayBuffer ? data : null;
      if (!buffer && data && data.buffer instanceof ArrayBuffer) buffer = data.buffer;
      if (buffer) {
        handlePacket(g_utils.parse(buffer, "auto"));
      } else {
        console.log(TAG, "recv 未识别的数据类型:", ctx, data && data.constructor && data.constructor.name);
      }
    } catch (e) {
      // 解析失败必须暴露出来，否则 recv 静默丢失
      parseErrCount++;
      console.log(TAG, "recv 解析失败:", ctx, e && e.message, "长度:",
        data && (data.byteLength || data.length || "?"));
    }
  }

  function onMessageData(data) {
    try {
      if (data instanceof Blob) {
        data.arrayBuffer().then(function (b) { parseFrame(b, "blob"); }).catch(function (e) {
          console.log(TAG, "blob 读取失败:", e && e.message);
        });
      } else {
        parseFrame(data, "frame");
      }
    } catch (e) {}
  }

  function hookRecv(ws) {
    if (ws["_bookmon_recv_hooked"]) return;
    ws["_bookmon_recv_hooked"] = true;
    ws.addEventListener("message", function (evt) {
      onMessageData(evt.data);
    });
  }

  // ---------- 原型级挂接：游戏用的可能是包装对象，真 socket 在内部。
  // 拦截 WebSocket.prototype.send，任何真实 socket 一发包就会暴露，
  // 立刻在它身上挂 message 监听（发包后响应未回，时序安全）。 ----------
  function hookRealSocket(ws) {
    if (!ws || ws["_bookmon_recv_hooked"]) return;
    if (typeof ws.readyState !== "number") return; // 非真实 WebSocket
    hookRecv(ws);
    realSocketHooked = true;
    console.log(TAG, "已挂接真实 WebSocket:", ws.url, "readyState=" + ws.readyState);
  }

  var protoPatched = false;
  var realSocketHooked = false;

  function patchWebSocketProto() {
    var WP = win.WebSocket && win.WebSocket.prototype;
    if (!WP || WP["_bookmon_patched"]) return;
    WP["_bookmon_patched"] = true;
    protoPatched = true;
    // 1) send：真实 socket 一发包即暴露
    var origSend = WP.send;
    WP.send = function (data) {
      try { hookRealSocket(this); } catch (e) {}
      return origSend.apply(this, arguments);
    };
    // 2) addEventListener：游戏注册 message 监听时即暴露
    var origAdd = WP.addEventListener;
    WP.addEventListener = function (type, fn) {
      if (type === "message") {
        try { hookRealSocket(this); } catch (e) {}
      }
      return origAdd.apply(this, arguments);
    };
    // 3) onmessage setter：游戏用 onmessage 赋值时即暴露
    try {
      var desc = Object.getOwnPropertyDescriptor(WP, "onmessage");
      if (desc && desc.set) {
        Object.defineProperty(WP, "onmessage", {
          get: desc.get,
          set: function (fn) {
            try { hookRealSocket(this); } catch (e) {}
            return desc.set.call(this, fn);
          },
          configurable: true,
        });
      }
    } catch (e) {}
    console.log(TAG, "WebSocket.prototype 已挂接 (send/addEventListener/onmessage)");
  }

  function findSockets() {
    var candidates = [
      win.ws, win.h5websocket && win.h5websocket.ws, win.h5websocket,
      win.gameWs, win.WebSocketClient, win._ws, win.gameSocket,
    ];
    var found = [];
    for (var i = 0; i < candidates.length; i++) {
      var ws = candidates[i];
      if (ws && typeof ws.send === "function") found.push(ws);
    }
    return found;
  }

  function doHook() {
    patchWebSocketProto();
    var sockets = findSockets();
    for (var i = 0; i < sockets.length; i++) {
      var ws = sockets[i];
      if (typeof ws.sendAsync === "function") hookSend(ws, "sendAsync");
      hookSend(ws, "send");
      if (typeof ws.addEventListener === "function") hookRecv(ws);
    }
    return sockets.length;
  }

  setInterval(function () { doHook(); }, 3000);

  // ---------- UI ----------
  var panel = null;
  function preview(json) {
    return json && json.length > 300 ? json.substring(0, 300) + "…(" + json.length + "字符)" : json;
  }
  function render() {
    if (!panel) return;
    var box = panel.querySelector("#bookmon-logs");
    var html = "";
    for (var i = Math.max(0, logs.length - 40); i < logs.length; i++) {
      var e = logs[i];
      html += '<div style="padding:2px 0;border-bottom:1px dashed #666;">'
        + '<b style="color:' + (e.dir === "recv" ? "#8cf;" : "#8f8;") + '">' + e.dir + "</b> "
        + '<b style="color:#fc6;">' + e.cmd + "</b> "
        + '<span style="color:#ccc;">' + escapeHtml(preview(e.json)) + "</span></div>";
    }
    box.innerHTML = html || '<div style="color:#999;">暂无记录（刷新游戏页面，等 recv 记录出现）</div>';
    box.scrollTop = box.scrollHeight;
    panel.querySelector("#bookmon-count").textContent = logs.length;
    panel.querySelector("#bookmon-diag").innerHTML =
      "proto挂接:" + (protoPatched ? "<b style='color:#8f8;'>是</b>" : "<b style='color:#f88;'>否</b>")
      + " | 真实socket:" + (realSocketHooked ? "<b style='color:#8f8;'>已挂接</b>" : "<b style='color:#f88;'>未发现</b>")
      + " | 收到帧:<b>" + recvCount + "</b>"
      + (parseErrCount ? "<b style='color:#f88;'> 解析失败:" + parseErrCount + "</b>" : "")
      + " (最近:" + escapeHtml(lastCmd) + ")";
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function buildPanel() {
    panel = document.createElement("div");
    panel.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:999999;width:460px;max-height:70vh;"
      + "background:rgba(20,20,20,.92);color:#eee;font-size:12px;font-family:monospace;"
      + "border:1px solid #555;border-radius:6px;padding:8px;box-shadow:0 2px 10px rgba(0,0,0,.5);";
    panel.innerHTML =
      '<div style="margin-bottom:4px;"><b>图鉴数据监控(独立版)</b> '
      + '已捕获 <span id="bookmon-count" style="color:#ff0;">0</span> 条 '
      + '<span id="bookmon-state" style="color:#8f8;">（自动监控中）</span></div>'
      + '<div id="bookmon-diag" style="margin-bottom:4px;color:#8cf;">诊断: 检查中...</div>'
      + '<div style="margin-bottom:4px;color:#fa0;">刷新游戏页面即可自动抓取登录数据</div>'
      + '<div style="margin-bottom:4px;">'
      + '<button id="bookmon-toggle" style="margin-right:4px;">暂停监控</button>'
      + '<button id="bookmon-copy" style="margin-right:4px;">复制日志</button>'
      + '<button id="bookmon-clear" style="margin-right:4px;">清空</button>'
      + '<button id="bookmon-hide">收起</button></div>'
      + '<div id="bookmon-logs" style="overflow-y:auto;max-height:52vh;"></div>';
    document.body.appendChild(panel);

    panel.querySelector("#bookmon-toggle").onclick = function () {
      capturing = !capturing;
      this.textContent = capturing ? "暂停监控" : "恢复监控";
      panel.querySelector("#bookmon-state").textContent = capturing ? "（自动监控中）" : "（已暂停）";
    };
    panel.querySelector("#bookmon-copy").onclick = function () {
      var text = logs.map(function (e) {
        return e.time + " [" + e.dir + "] " + e.cmd + " " + e.json;
      }).join("\n\n");
      console.log(TAG, "=== 全部捕获日志 ===\n" + text);
      try { navigator.clipboard.writeText(text); this.textContent = "已复制"; } catch (e) {}
    };
    panel.querySelector("#bookmon-clear").onclick = function () { logs = []; render(); };
    panel.querySelector("#bookmon-hide").onclick = function () {
      var box = panel.querySelector("#bookmon-logs");
      box.style.display = box.style.display === "none" ? "block" : "none";
    };
    setInterval(render, 1000); // 定时刷新诊断行
    render();
  }

  function init() {
    if (document.body) {
      patchWebSocketProto();
      buildPanel();
      doHook();
      console.log(TAG, "独立版面板已加载（自动监控）。勾选状态下刷新游戏页面，等 recv role_getroleinfo 出现后点【复制日志】。");
    } else {
      setTimeout(init, 500);
    }
  }
  init();
})();
