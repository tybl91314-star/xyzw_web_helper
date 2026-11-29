import "@arco-design/web-vue/dist/arco.css";
import "virtual:uno.css";
import "./assets/styles/global.scss";

import { createApp } from "vue";
import { createPinia } from "pinia";
import naive from "naive-ui";
import { Capacitor, registerPlugin } from "@capacitor/core";
import router from "./router";
import App from "./App.vue";
// import { i18n } from './locales';

// 创建应用实例
const app = createApp(App);

// 使用插件
app.use(createPinia());
app.use(router);
app.use(naive);
// app.use(i18n)

// 全局主题应用：从 localStorage 读取并设置 data-theme 属性
const applyTheme = () => {
  const saved = localStorage.getItem("theme") || "auto";
  if (saved === "dark") {
    document.documentElement.setAttribute("data-theme", "dark");
  } else if (saved === "light") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    const prefersDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (prefersDark)
      document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");

    // 跟随系统变更
    if (window.matchMedia) {
      window
        .matchMedia("(prefers-color-scheme: dark)")
        .addEventListener("change", (e) => {
          const t = localStorage.getItem("theme") || "auto";
          if (t === "auto") {
            if (e.matches)
              document.documentElement.setAttribute("data-theme", "dark");
            else document.documentElement.removeAttribute("data-theme");
          }
        });
    }
  }
};

applyTheme();

// Android 端 WebView 是 edge-to-edge：状态栏透明浮在网页内容上，
// 但 Android WebView 的 env(safe-area-inset-top) 通常返回 0，游戏画面会顶到通知栏。
// 这里向原生插件取一次真实状态栏高度（CSS px）注入到 :root；取不到时
// CSS 里的 28px 兜底仍会生效，浏览器（非原生）则完全不产生多余黑边。
if (Capacitor.isNativePlatform()) {
  document.documentElement.classList.add("is-native-app");
  try {
    const NativeHttp = registerPlugin("NativeHttp");
    NativeHttp.getSystemBarInsets()
      .then((insets) => {
        const root = document.documentElement;
        if (Number.isFinite(insets?.top) && insets.top > 0) {
          root.style.setProperty("--native-status-bar-height", `${insets.top}px`);
        }
        if (Number.isFinite(insets?.bottom) && insets.bottom > 0) {
          root.style.setProperty("--native-nav-bar-height", `${insets.bottom}px`);
        }
      })
      .catch(() => {});
  } catch (_) {
    // 插件缺失时忽略，交给 CSS 兜底
  }
}

// 挂载应用
app.mount("#app");
