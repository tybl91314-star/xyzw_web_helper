// 闯关活动抓包 独立版入口：自带 BON 编解码 + lz4 解密，不依赖游戏页全局变量。
// 目的：抓出“周年烧烤闯关”实际使用的协议、actId 与参数（用于分析换皮闯关为何 20002）。
import { g_utils } from "../src/utils/bonProtocol.js";

(function () {
  "use strict";
  var TAG = "[闯关活动抓包]";
  var win = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

  // 只抓闯关/活动相关协议（towers_*、activity_*、*egame*），降低噪音
  var CMD_FILTER = /./;
  var IGNORE = /^(_sys|heart)/i;

  var logs = [];
  var capturing = true;
  var recvCount = 0;
  var sendCount = 0;
  var parseErrCount = 0;
  var decodeErrCount = 0;
  var lastCmd = "-";

  function toJson(value) {
    var json = "";
    try {
      json = JSON.stringify(value);
    } catch (e) {
      json = String(value);
    }
    if (json && json.length > 8000) {
      json = json.substring(0, 8000) + "…(已截断,总长" + json.length + "字符)";
    }
    return json;
  }

  function record(dir, cmd, params, note) {
    if (!capturing) return;
    if (!cmd || IGNORE.test(cmd) || !CMD_FILTER.test(cmd)) return;
    var json = toJson(params);
    logs.push({
      time: new Date().toLocaleTimeString(),
      dir: dir,
      cmd: cmd,
      json: (note ? "(" + note + ") " : "") + json,
    });
    if (logs.length > 120) logs.shift();
    render();
    console.log(TAG, dir, cmd, json ? json.substring(0, 600) : "");
  }

  // ---------- 出站：先试逻辑消息（cmd + body），再试真实 socket 上的二进帧 ----------
  function decodeLogical(data) {
    if (!data) return null;
    var parsed = data;
    if (typeof data === "string") {
      try {
        parsed = JSON.parse(data);
      } catch (e) {
        return null;
      }
    }
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.cmd) return null;
    var params = null;
    try {
      if (parsed.body != null && typeof parsed.body === "object" &&
        !(parsed.body instanceof win.Uint8Array) && !(parsed.body instanceof ArrayBuffer)) {
        params = parsed.body;
      } else if (parsed.body != null) {
        params = g_utils.bon.decode(parsed.body);
      }
    } catch (e) {
      decodeErrCount++;
    }
    return { cmd: parsed.cmd, params: params };
  }

  // 把任意二进数据拷贝成独立 ArrayBuffer 副本。
  // 必须拷贝！g_utils.parse 的解密是原地 XOR 改写字节，直接解原始 buffer
  // 会把游戏待处理/待发送的封包改坏，导致登录失败（v1.0/v1.1 的教训）。
  function copyToArrayBuffer(data) {
    try {
      if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) {
        return data.slice(0);
      }
      if (data && data.buffer instanceof ArrayBuffer) {
        var offset = data.byteOffset || 0;
        var length = data.byteLength || data.length || 0;
        if (!length) return null;
        return data.buffer.slice(offset, offset + length);
      }
    } catch (e) {}
    return null;
  }

  function decodeBinaryFrame(data) {
    var buffer = copyToArrayBuffer(data);
    if (!buffer || !buffer.byteLength) return null;
    try {
      var packet = g_utils.parse(buffer, "auto");
      if (!packet || !packet.cmd) return null;
      var params = packet.rawData !== undefined ? packet.rawData : packet.body;
      return { cmd: packet.cmd, params: params };
    } catch (e) {
      decodeErrCount++;
      return null;
    }
  }

  function hookSend(ws, method) {
    var original = ws[method];
    if (!original || ws["_towercap_hooked_" + method]) return;
    ws["_towercap_hooked_" + method] = true;
    ws[method] = function (data) {
      try {
        sendCount++;
        var logical = decodeLogical(data);
        if (logical) record("send", logical.cmd, logical.params, "逻辑层");
        else {
          var frame = decodeBinaryFrame(data);
          if (frame) record("send", frame.cmd, frame.params, "帧解码");
        }
      } catch (e) {}
      return original.apply(this, arguments);
    };
  }

  // ---------- 入站 ----------
  function handlePacket(packet) {
    if (!packet || typeof packet !== "object") return;
    var cmd = packet.cmd || "";
    recvCount++;
    if (cmd && cmd !== lastCmd) lastCmd = cmd;
    var params = null;
    try {
      params = packet.rawData !== undefined ? packet.rawData : packet.body;
    } catch (e) {}
    record("recv", cmd, params, "");
  }

  function parseFrame(data) {
    try {
      if (typeof data === "string") {
        try {
          handlePacket(JSON.parse(data));
        } catch (e) {}
        return;
      }
      // 拷贝后再解密，绝不动游戏手里的原始 buffer
      var buffer = copyToArrayBuffer(data);
      if (buffer) handlePacket(g_utils.parse(buffer, "auto"));
    } catch (e) {
      parseErrCount++;
      console.log(TAG, "recv 解析失败:", e && e.message);
    }
  }

  function onMessageData(data) {
    try {
      if (data instanceof Blob) {
        data.arrayBuffer().then(function (buffer) {
          parseFrame(buffer);
        }).catch(function (e) {
          console.log(TAG, "blob 读取失败:", e && e.message);
        });
      } else {
        parseFrame(data);
      }
    } catch (e) {}
  }

  function hookRecv(ws) {
    if (ws["_towercap_recv_hooked"]) return;
    ws["_towercap_recv_hooked"] = true;
    ws.addEventListener("message", function (evt) {
      onMessageData(evt.data);
    });
  }

  function hookRealSocket(ws) {
    if (!ws || ws["_towercap_recv_hooked"]) return;
    if (typeof ws.readyState !== "number") return;
    hookRecv(ws);
    realSocketHooked = true;
    console.log(TAG, "已挂接真实 WebSocket:", ws.url);
  }

  var protoPatched = false;
  var realSocketHooked = false;

  function patchWebSocketProto() {
    var WP = win.WebSocket && win.WebSocket.prototype;
    if (!WP || WP["_towercap_patched"]) return;
    WP["_towercap_patched"] = true;
    protoPatched = true;
    var origSend = WP.send;
    WP.send = function (data) {
      try {
        hookRealSocket(this);
        sendCount++;
        // 真实 socket 直接发出的是加密封包，尝试解出 cmd + 参数
        var frame = decodeBinaryFrame(data);
        if (frame) record("send", frame.cmd, frame.params, "裸socket");
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
    var origAdd = WP.addEventListener;
    WP.addEventListener = function (type, fn) {
      if (type === "message") {
        try {
          hookRealSocket(this);
        } catch (e) {}
      }
      return origAdd.apply(this, arguments);
    };
    try {
      var desc = Object.getOwnPropertyDescriptor(WP, "onmessage");
      if (desc && desc.set) {
        Object.defineProperty(WP, "onmessage", {
          get: desc.get,
          set: function (fn) {
            try {
              hookRealSocket(this);
            } catch (e) {}
            return desc.set.call(this, fn);
          },
          configurable: true,
        });
      }
    } catch (e) {}
    console.log(TAG, "WebSocket.prototype 已挂接");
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

  setInterval(function () {
    doHook();
  }, 3000);

  // ---------- UI ----------
  var panel = null;

  function preview(json) {
    return json && json.length > 260 ? json.substring(0, 260) + "…" : json;
  }

  function escapeHtml(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function render() {
    if (!panel) return;
    var box = panel.querySelector("#towercap-logs");
    var html = "";
    for (var i = Math.max(0, logs.length - 40); i < logs.length; i++) {
      var entry = logs[i];
      html += '<div style="padding:2px 0;border-bottom:1px dashed #666;">'
        + '<b style="color:' + (entry.dir === "recv" ? "#8cf;" : "#8f8;") + '">' + entry.dir + "</b> "
        + '<b style="color:#fc6;">' + escapeHtml(entry.cmd) + "</b> "
        + '<span style="color:#ccc;">' + escapeHtml(preview(entry.json)) + "</span></div>";
    }
    box.innerHTML = html || '<div style="color:#999;">暂无记录（进游戏点开周年烧烤并点一次挑战）</div>';
    box.scrollTop = box.scrollHeight;
    panel.querySelector("#towercap-count").textContent = logs.length;
    if (ball) ball.textContent = "抓包\n" + logs.length;
    panel.querySelector("#towercap-diag").innerHTML =
      "proto挂接:" + (protoPatched ? "<b style='color:#8f8;'>是</b>" : "<b style='color:#f88;'>否</b>")
      + " | 真实socket:" + (realSocketHooked ? "<b style='color:#8f8;'>已挂接</b>" : "<b style='color:#f88;'>未发现</b>")
      + " | 出站:<b>" + sendCount + "</b> 入站:<b>" + recvCount + "</b>"
      + (parseErrCount || decodeErrCount
        ? "<b style='color:#fa0;'> 解析失败:" + parseErrCount + "/解码失败:" + decodeErrCount + "</b>"
        : "")
      + " (最近:" + escapeHtml(lastCmd) + ")";
  }

  function buildPanel() {
    panel = document.createElement("div");
    panel.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:999999;width:480px;max-height:70vh;"
      + "background:rgba(20,20,20,.92);color:#eee;font-size:12px;font-family:monospace;"
      + "border:1px solid #555;border-radius:6px;padding:8px;box-shadow:0 2px 10px rgba(0,0,0,.5);";
    panel.innerHTML =
      '<div style="margin-bottom:4px;"><b>闯关活动抓包</b> '
      + '已捕获 <span id="towercap-count" style="color:#ff0;">0</span> 条</div>'
      + '<div id="towercap-diag" style="margin-bottom:4px;color:#8cf;">诊断: 检查中...</div>'
      + '<div style="margin-bottom:4px;color:#fa0;">操作：进游戏 → 周年庆典 → 周年烧烤 → 点开关卡并点【挑战】打一场 → 回这里点【复制日志】</div>'
      + '<div style="margin-bottom:4px;">'
      + '<button id="towercap-copy" style="margin-right:4px;">复制日志</button>'
      + '<button id="towercap-clear" style="margin-right:4px;">清空</button>'
      + '<button id="towercap-hide">收起</button></div>'
      + '<div id="towercap-logs" style="overflow-y:auto;max-height:52vh;"></div>';
    document.body.appendChild(panel);

    panel.querySelector("#towercap-copy").onclick = function () {
      var text = logs.map(function (entry) {
        return entry.time + " [" + entry.dir + "] " + entry.cmd + " " + entry.json;
      }).join("\n");
      console.log(TAG, "=== 全部捕获日志 ===\n" + text);
      try {
        navigator.clipboard.writeText(text);
        this.textContent = "已复制";
      } catch (e) {}
    };
    panel.querySelector("#towercap-clear").onclick = function () {
      logs = [];
      render();
    };
    panel.querySelector("#towercap-hide").onclick = collapsePanel;
    setInterval(render, 1000);
    render();
  }

  // ---------- 小球模式：收起成可拖动的小图标，单击恢复面板 ----------
  var ball = null;

  function buildBall() {
    ball = document.createElement("div");
    ball.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:999999;width:46px;height:46px;"
      + "background:rgba(20,20,20,.92);color:#ff0;font-size:12px;font-weight:bold;font-family:monospace;"
      + "border:2px solid #888;border-radius:50%;display:none;cursor:grab;"
      + "user-select:none;-webkit-user-select:none;text-align:center;line-height:15px;"
      + "box-shadow:0 2px 8px rgba(0,0,0,.5);padding-top:8px;box-sizing:border-box;white-space:pre;";
    ball.textContent = "抓包0";
    document.body.appendChild(ball);

    ball.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var startX = e.clientX;
      var startY = e.clientY;
      var rect = ball.getBoundingClientRect();
      var offsetX = startX - rect.left;
      var offsetY = startY - rect.top;
      var moved = false;
      ball.style.cursor = "grabbing";

      function onMove(ev) {
        var dx = ev.clientX - startX;
        var dy = ev.clientY - startY;
        if (!moved && Math.abs(dx) + Math.abs(dy) > 6) moved = true;
        if (moved) {
          var x = Math.max(0, Math.min(win.innerWidth - 50, ev.clientX - offsetX));
          var y = Math.max(0, Math.min(win.innerHeight - 50, ev.clientY - offsetY));
          ball.style.left = x + "px";
          ball.style.top = y + "px";
          ball.style.right = "auto";
          ball.style.bottom = "auto";
        }
      }
      function onUp() {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        ball.style.cursor = "grab";
        // 没有拖动 → 视为点击，展开面板
        if (!moved) expandPanel();
      }
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
    });
  }

  function collapsePanel() {
    if (!ball) buildBall();
    panel.style.display = "none";
    ball.style.display = "block";
    render();
  }

  function expandPanel() {
    if (ball) ball.style.display = "none";
    panel.style.display = "block";
    render();
  }

  function init() {
    if (document.body) {
      patchWebSocketProto();
      buildPanel();
      doHook();
      console.log(TAG, "面板已加载。进周年烧烤点一次挑战后，点【复制日志】。");
    } else {
      setTimeout(init, 500);
    }
  }

  init();
})();
