// vite.config.js
import { defineConfig } from "file:///D:/App%20Data/IDEA/xyzw/xyzw_web_helper/node_modules/.pnpm/vite@5.4.21_@types+node@20.19.35_sass@1.97.3/node_modules/vite/dist/node/index.js";
import vue from "file:///D:/App%20Data/IDEA/xyzw/xyzw_web_helper/node_modules/.pnpm/@vitejs+plugin-vue@5.2.4_vi_1c3b99b668253218339f5c2e44d65ca8/node_modules/@vitejs/plugin-vue/dist/index.mjs";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
var __vite_injected_original_import_meta_url = "file:///D:/App%20Data/IDEA/xyzw/xyzw_web_helper/vite.config.js";
var __dirname = path.dirname(fileURLToPath(__vite_injected_original_import_meta_url));
async function safeImport(moduleName, humanName) {
  try {
    return await import(moduleName);
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND") {
      console.warn(
        `[vite] Optional dependency "${moduleName}" (${humanName}) not found; continuing without it.`
      );
      return null;
    }
    throw error;
  }
}
var vite_config_default = defineConfig(async ({ command }) => {
  let basicSsl;
  try {
    ({ default: basicSsl } = await import("@vitejs/plugin-basic-ssl"));
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND") {
      throw error;
    }
    console.warn(
      "[vite] '@vitejs/plugin-basic-ssl' not found, starting without HTTPS support."
    );
  }
  const routerModule = await safeImport(
    "unplugin-vue-router/vite",
    "file-based routing"
  );
  const autoImportModule = await safeImport(
    "unplugin-auto-import/vite",
    "auto-imports"
  );
  const componentsModule = await safeImport(
    "unplugin-vue-components/vite",
    "component auto-registration"
  );
  const componentsResolversModule = componentsModule ? await safeImport(
    "unplugin-vue-components/resolvers",
    "component resolvers"
  ) : null;
  const unoCssModule = await safeImport("unocss/vite", "UnoCSS");
  const vueDevToolsModule = await safeImport(
    "vite-plugin-vue-devtools",
    "Vue DevTools"
  );
  const vueI18nModule = await safeImport(
    "@intlify/unplugin-vue-i18n/vite",
    "Vue I18n pre-compiler"
  );
  const routerPlugin = routerModule?.default?.({
    routesFolder: "src/views",
    logs: true,
    exclude: ["**/components/**", "**/test**.vue", "**/**Modal.vue"],
    importMode: "async",
    dts: "src/typed-router.d.ts"
  });
  const autoImportPlugin = autoImportModule?.default?.({
    imports: ["vue", "vue-router", "vue-i18n"],
    dts: "src/auto-imports.d.ts"
  });
  const { ArcoResolver } = componentsResolversModule ?? {};
  const componentsPlugin = componentsModule?.default?.({
    dirs: ["src/components"],
    dts: command === "serve" ? "components.d.ts" : false,
    resolvers: ArcoResolver ? [
      ArcoResolver({
        importStyle: false
      })
    ] : []
  });
  const unoCssPlugin = unoCssModule?.default?.();
  const vueDevToolsPlugin = vueDevToolsModule?.default?.();
  const vueI18nPlugin = vueI18nModule?.default?.({
    module: "vue-i18n",
    include: path.resolve(__dirname, "./src/locales/**")
  });
  const plugins = [
    routerPlugin && { ...routerPlugin, enforce: "pre" },
    vue(),
    vueDevToolsPlugin,
    basicSsl && basicSsl(),
    unoCssPlugin,
    autoImportPlugin,
    componentsPlugin,
    vueI18nPlugin,
    {
      name: "copy-worker",
      closeBundle() {
        try {
          const src = path.resolve(__dirname, "worker.js");
          const dest = path.resolve(__dirname, "dist/_worker.js");
          if (fs.existsSync(src)) {
            if (!fs.existsSync(path.dirname(dest))) {
              fs.mkdirSync(path.dirname(dest), { recursive: true });
            }
            fs.copyFileSync(src, dest);
            console.log("\n[copy-worker] worker.js copied to dist/_worker.js");
          } else {
            console.warn("\n[copy-worker] worker.js not found at " + src);
          }
        } catch (e) {
          console.error("\n[copy-worker] Error copying worker.js:", e);
        }
      }
    }
  ].filter(Boolean);
  return {
    plugins,
    build: {
      minify: "esbuild",
      sourcemap: false,
      target: "es2018"
    },
    esbuild: {
      drop: ["debugger"]
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
        "@components": path.resolve(__dirname, "src/components"),
        "@views": path.resolve(__dirname, "src/views"),
        "@assets": path.resolve(__dirname, "src/assets"),
        "@utils": path.resolve(__dirname, "src/utils"),
        "@api": path.resolve(__dirname, "src/api"),
        "@stores": path.resolve(__dirname, "src/stores")
      }
    },
    server: {
      port: 3e3,
      open: true,
      host: true,
      proxy: {
        // 微信登录接口代理
        "/api/weixin": {
          target: "https://open.weixin.qq.com",
          changeOrigin: true,
          rewrite: (path2) => path2.replace(/^\/api\/weixin/, ""),
          secure: true,
          headers: {
            "User-Agent": "Mozilla/5.0 (Linux; Android 7.0; Mi-4c Build/NRD90M; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/53.0.2785.49 Mobile MQQBrowser/6.2 TBS/043632 Safari/537.36 MicroMessenger/6.6.1.1220(0x26060135) NetType/WIFI Language/zh_CN",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
            Referer: "https://open.weixin.qq.com/"
          }
        },
        // 微信扫码状态轮询代理
        "/api/weixin-long": {
          target: "https://long.open.weixin.qq.com",
          changeOrigin: true,
          rewrite: (path2) => path2.replace(/^\/api\/weixin-long/, ""),
          secure: true,
          headers: {
            "User-Agent": "Mozilla/5.0 (Linux; Android 7.0; Mi-4c Build/NRD90M; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/53.0.2785.49 Mobile MQQBrowser/6.2 TBS/043632 Safari/537.36 MicroMessenger/6.6.1.1220(0x26060135) NetType/WIFI Language/zh_CN",
            Accept: "*/*",
            Referer: "https://open.weixin.qq.com/"
          }
        },
        // Hortor登录接口代理
        "/api/hortor": {
          target: "https://comb-platform.hortorgames.com",
          changeOrigin: true,
          rewrite: (path2) => path2.replace(/^\/api\/hortor/, ""),
          secure: true,
          headers: {
            "User-Agent": "Mozilla/5.0 (Linux; Android 12; 23117RK66C Build/V417IR; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/95.0.4638.74 Mobile Safari/537.36",
            Accept: "*/*",
            Host: "comb-platform.hortorgames.com",
            Connection: "keep-alive",
            "Content-Type": "text/plain; charset=utf-8",
            Origin: "https://open.weixin.qq.com",
            Referer: "https://open.weixin.qq.com/"
          }
        }
      }
    },
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: '@use "@/assets/styles/variables.scss" as vars;'
        }
      }
    }
  };
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcuanMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCJEOlxcXFxBcHAgRGF0YVxcXFxJREVBXFxcXHh5endcXFxceHl6d193ZWJfaGVscGVyXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ZpbGVuYW1lID0gXCJEOlxcXFxBcHAgRGF0YVxcXFxJREVBXFxcXHh5endcXFxceHl6d193ZWJfaGVscGVyXFxcXHZpdGUuY29uZmlnLmpzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCA9IFwiZmlsZTovLy9EOi9BcHAlMjBEYXRhL0lERUEveHl6dy94eXp3X3dlYl9oZWxwZXIvdml0ZS5jb25maWcuanNcIjtpbXBvcnQgeyBkZWZpbmVDb25maWcgfSBmcm9tIFwidml0ZVwiO1xyXG5pbXBvcnQgdnVlIGZyb20gXCJAdml0ZWpzL3BsdWdpbi12dWVcIjtcclxuaW1wb3J0IHBhdGggZnJvbSBcInBhdGhcIjtcclxuICBpbXBvcnQgZnMgZnJvbSBcImZzXCI7XHJcbmltcG9ydCB7IGZpbGVVUkxUb1BhdGggfSBmcm9tIFwidXJsXCI7XHJcblxyXG5jb25zdCBfX2Rpcm5hbWUgPSBwYXRoLmRpcm5hbWUoZmlsZVVSTFRvUGF0aChpbXBvcnQubWV0YS51cmwpKTtcclxuXHJcbmFzeW5jIGZ1bmN0aW9uIHNhZmVJbXBvcnQobW9kdWxlTmFtZSwgaHVtYW5OYW1lKSB7XHJcbiAgdHJ5IHtcclxuICAgIHJldHVybiBhd2FpdCBpbXBvcnQobW9kdWxlTmFtZSk7XHJcbiAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgIGlmIChlcnJvcj8uY29kZSA9PT0gXCJFUlJfTU9EVUxFX05PVF9GT1VORFwiKSB7XHJcbiAgICAgIGNvbnNvbGUud2FybihcclxuICAgICAgICBgW3ZpdGVdIE9wdGlvbmFsIGRlcGVuZGVuY3kgXCIke21vZHVsZU5hbWV9XCIgKCR7aHVtYW5OYW1lfSkgbm90IGZvdW5kOyBjb250aW51aW5nIHdpdGhvdXQgaXQuYCxcclxuICAgICAgKTtcclxuICAgICAgcmV0dXJuIG51bGw7XHJcbiAgICB9XHJcbiAgICB0aHJvdyBlcnJvcjtcclxuICB9XHJcbn1cclxuXHJcbmV4cG9ydCBkZWZhdWx0IGRlZmluZUNvbmZpZyhhc3luYyAoeyBjb21tYW5kIH0pID0+IHtcbiAgbGV0IGJhc2ljU3NsO1xyXG4gIHRyeSB7XHJcbiAgICAoeyBkZWZhdWx0OiBiYXNpY1NzbCB9ID0gYXdhaXQgaW1wb3J0KFwiQHZpdGVqcy9wbHVnaW4tYmFzaWMtc3NsXCIpKTtcclxuICB9IGNhdGNoIChlcnJvcikge1xyXG4gICAgaWYgKGVycm9yPy5jb2RlICE9PSBcIkVSUl9NT0RVTEVfTk9UX0ZPVU5EXCIpIHtcclxuICAgICAgdGhyb3cgZXJyb3I7XHJcbiAgICB9XHJcbiAgICBjb25zb2xlLndhcm4oXHJcbiAgICAgIFwiW3ZpdGVdICdAdml0ZWpzL3BsdWdpbi1iYXNpYy1zc2wnIG5vdCBmb3VuZCwgc3RhcnRpbmcgd2l0aG91dCBIVFRQUyBzdXBwb3J0LlwiLFxyXG4gICAgKTtcclxuICB9XHJcblxyXG4gIGNvbnN0IHJvdXRlck1vZHVsZSA9IGF3YWl0IHNhZmVJbXBvcnQoXHJcbiAgICBcInVucGx1Z2luLXZ1ZS1yb3V0ZXIvdml0ZVwiLFxyXG4gICAgXCJmaWxlLWJhc2VkIHJvdXRpbmdcIixcclxuICApO1xyXG4gIGNvbnN0IGF1dG9JbXBvcnRNb2R1bGUgPSBhd2FpdCBzYWZlSW1wb3J0KFxyXG4gICAgXCJ1bnBsdWdpbi1hdXRvLWltcG9ydC92aXRlXCIsXHJcbiAgICBcImF1dG8taW1wb3J0c1wiLFxyXG4gICk7XHJcbiAgY29uc3QgY29tcG9uZW50c01vZHVsZSA9IGF3YWl0IHNhZmVJbXBvcnQoXHJcbiAgICBcInVucGx1Z2luLXZ1ZS1jb21wb25lbnRzL3ZpdGVcIixcclxuICAgIFwiY29tcG9uZW50IGF1dG8tcmVnaXN0cmF0aW9uXCIsXHJcbiAgKTtcclxuICBjb25zdCBjb21wb25lbnRzUmVzb2x2ZXJzTW9kdWxlID0gY29tcG9uZW50c01vZHVsZVxyXG4gICAgPyBhd2FpdCBzYWZlSW1wb3J0KFxyXG4gICAgICAgIFwidW5wbHVnaW4tdnVlLWNvbXBvbmVudHMvcmVzb2x2ZXJzXCIsXHJcbiAgICAgICAgXCJjb21wb25lbnQgcmVzb2x2ZXJzXCIsXHJcbiAgICAgIClcclxuICAgIDogbnVsbDtcclxuICBjb25zdCB1bm9Dc3NNb2R1bGUgPSBhd2FpdCBzYWZlSW1wb3J0KFwidW5vY3NzL3ZpdGVcIiwgXCJVbm9DU1NcIik7XHJcbiAgY29uc3QgdnVlRGV2VG9vbHNNb2R1bGUgPSBhd2FpdCBzYWZlSW1wb3J0KFxyXG4gICAgXCJ2aXRlLXBsdWdpbi12dWUtZGV2dG9vbHNcIixcclxuICAgIFwiVnVlIERldlRvb2xzXCIsXHJcbiAgKTtcclxuICBjb25zdCB2dWVJMThuTW9kdWxlID0gYXdhaXQgc2FmZUltcG9ydChcclxuICAgIFwiQGludGxpZnkvdW5wbHVnaW4tdnVlLWkxOG4vdml0ZVwiLFxyXG4gICAgXCJWdWUgSTE4biBwcmUtY29tcGlsZXJcIixcclxuICApO1xyXG5cclxuICBjb25zdCByb3V0ZXJQbHVnaW4gPSByb3V0ZXJNb2R1bGU/LmRlZmF1bHQ/Lih7XHJcbiAgICByb3V0ZXNGb2xkZXI6IFwic3JjL3ZpZXdzXCIsXHJcbiAgICBsb2dzOiB0cnVlLFxyXG4gICAgZXhjbHVkZTogW1wiKiovY29tcG9uZW50cy8qKlwiLCBcIioqL3Rlc3QqKi52dWVcIiwgXCIqKi8qKk1vZGFsLnZ1ZVwiXSxcclxuICAgIGltcG9ydE1vZGU6IFwiYXN5bmNcIixcclxuICAgIGR0czogXCJzcmMvdHlwZWQtcm91dGVyLmQudHNcIixcclxuICB9KTtcclxuXHJcbiAgY29uc3QgYXV0b0ltcG9ydFBsdWdpbiA9IGF1dG9JbXBvcnRNb2R1bGU/LmRlZmF1bHQ/Lih7XHJcbiAgICBpbXBvcnRzOiBbXCJ2dWVcIiwgXCJ2dWUtcm91dGVyXCIsIFwidnVlLWkxOG5cIl0sXHJcbiAgICBkdHM6IFwic3JjL2F1dG8taW1wb3J0cy5kLnRzXCIsXHJcbiAgfSk7XHJcblxyXG4gIGNvbnN0IHsgQXJjb1Jlc29sdmVyIH0gPSBjb21wb25lbnRzUmVzb2x2ZXJzTW9kdWxlID8/IHt9O1xyXG4gIGNvbnN0IGNvbXBvbmVudHNQbHVnaW4gPSBjb21wb25lbnRzTW9kdWxlPy5kZWZhdWx0Py4oe1xuICAgIGRpcnM6IFtcInNyYy9jb21wb25lbnRzXCJdLFxuICAgIGR0czogY29tbWFuZCA9PT0gXCJzZXJ2ZVwiID8gXCJjb21wb25lbnRzLmQudHNcIiA6IGZhbHNlLFxuICAgIHJlc29sdmVyczogQXJjb1Jlc29sdmVyXG4gICAgICA/IFtcclxuICAgICAgICAgIEFyY29SZXNvbHZlcih7XHJcbiAgICAgICAgICAgIGltcG9ydFN0eWxlOiBmYWxzZSxcclxuICAgICAgICAgIH0pLFxyXG4gICAgICAgIF1cclxuICAgICAgOiBbXSxcclxuICB9KTtcclxuXHJcbiAgY29uc3QgdW5vQ3NzUGx1Z2luID0gdW5vQ3NzTW9kdWxlPy5kZWZhdWx0Py4oKTtcclxuICBjb25zdCB2dWVEZXZUb29sc1BsdWdpbiA9IHZ1ZURldlRvb2xzTW9kdWxlPy5kZWZhdWx0Py4oKTtcclxuICBjb25zdCB2dWVJMThuUGx1Z2luID0gdnVlSTE4bk1vZHVsZT8uZGVmYXVsdD8uKHtcclxuICAgIG1vZHVsZTogXCJ2dWUtaTE4blwiLFxyXG4gICAgaW5jbHVkZTogcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgXCIuL3NyYy9sb2NhbGVzLyoqXCIpLFxyXG4gIH0pO1xyXG5cclxuICBjb25zdCBwbHVnaW5zID0gW1xyXG4gICAgcm91dGVyUGx1Z2luICYmIHsgLi4ucm91dGVyUGx1Z2luLCBlbmZvcmNlOiBcInByZVwiIH0sXHJcbiAgICB2dWUoKSxcclxuICAgIHZ1ZURldlRvb2xzUGx1Z2luLFxyXG4gICAgYmFzaWNTc2wgJiYgYmFzaWNTc2woKSxcclxuICAgIHVub0Nzc1BsdWdpbixcclxuICAgIGF1dG9JbXBvcnRQbHVnaW4sXHJcbiAgICBjb21wb25lbnRzUGx1Z2luLFxyXG4gICAgdnVlSTE4blBsdWdpbixcclxuICAgIHtcclxuICAgICAgbmFtZTogXCJjb3B5LXdvcmtlclwiLFxyXG4gICAgICBjbG9zZUJ1bmRsZSgpIHtcclxuICAgICAgICB0cnkge1xyXG4gICAgICAgICAgY29uc3Qgc3JjID0gcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgXCJ3b3JrZXIuanNcIik7XHJcbiAgICAgICAgICAvLyBDbG91ZGZsYXJlIFBhZ2VzIEFkdmFuY2VkIE1vZGUgZXhwZWN0cyBfd29ya2VyLmpzXHJcbiAgICAgICAgICBjb25zdCBkZXN0ID0gcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgXCJkaXN0L193b3JrZXIuanNcIik7XHJcbiAgICAgICAgICBpZiAoZnMuZXhpc3RzU3luYyhzcmMpKSB7XHJcbiAgICAgICAgICAgIGlmICghZnMuZXhpc3RzU3luYyhwYXRoLmRpcm5hbWUoZGVzdCkpKSB7XHJcbiAgICAgICAgICAgICAgZnMubWtkaXJTeW5jKHBhdGguZGlybmFtZShkZXN0KSwgeyByZWN1cnNpdmU6IHRydWUgfSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgZnMuY29weUZpbGVTeW5jKHNyYywgZGVzdCk7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKFwiXFxuW2NvcHktd29ya2VyXSB3b3JrZXIuanMgY29waWVkIHRvIGRpc3QvX3dvcmtlci5qc1wiKTtcclxuICAgICAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUud2FybihcIlxcbltjb3B5LXdvcmtlcl0gd29ya2VyLmpzIG5vdCBmb3VuZCBhdCBcIiArIHNyYyk7XHJcbiAgICAgICAgICB9XHJcbiAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgY29uc29sZS5lcnJvcihcIlxcbltjb3B5LXdvcmtlcl0gRXJyb3IgY29weWluZyB3b3JrZXIuanM6XCIsIGUpO1xyXG4gICAgICAgIH1cclxuICAgICAgfSxcclxuICAgIH0sXHJcbiAgXS5maWx0ZXIoQm9vbGVhbik7XHJcblxyXG4gIHJldHVybiB7XG4gICAgcGx1Z2lucyxcbiAgICBidWlsZDoge1xuICAgICAgbWluaWZ5OiBcImVzYnVpbGRcIixcbiAgICAgIHNvdXJjZW1hcDogZmFsc2UsXG4gICAgICB0YXJnZXQ6IFwiZXMyMDE4XCIsXG4gICAgfSxcbiAgICBlc2J1aWxkOiB7XG4gICAgICBkcm9wOiBbXCJkZWJ1Z2dlclwiXSxcbiAgICB9LFxuICAgIHJlc29sdmU6IHtcbiAgICAgIGFsaWFzOiB7XHJcbiAgICAgICAgXCJAXCI6IHBhdGgucmVzb2x2ZShfX2Rpcm5hbWUsIFwic3JjXCIpLFxyXG4gICAgICAgIFwiQGNvbXBvbmVudHNcIjogcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgXCJzcmMvY29tcG9uZW50c1wiKSxcclxuICAgICAgICBcIkB2aWV3c1wiOiBwYXRoLnJlc29sdmUoX19kaXJuYW1lLCBcInNyYy92aWV3c1wiKSxcclxuICAgICAgICBcIkBhc3NldHNcIjogcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgXCJzcmMvYXNzZXRzXCIpLFxyXG4gICAgICAgIFwiQHV0aWxzXCI6IHBhdGgucmVzb2x2ZShfX2Rpcm5hbWUsIFwic3JjL3V0aWxzXCIpLFxyXG4gICAgICAgIFwiQGFwaVwiOiBwYXRoLnJlc29sdmUoX19kaXJuYW1lLCBcInNyYy9hcGlcIiksXHJcbiAgICAgICAgXCJAc3RvcmVzXCI6IHBhdGgucmVzb2x2ZShfX2Rpcm5hbWUsIFwic3JjL3N0b3Jlc1wiKSxcclxuICAgICAgfSxcclxuICAgIH0sXHJcbiAgICBzZXJ2ZXI6IHtcclxuICAgICAgcG9ydDogMzAwMCxcclxuICAgICAgb3BlbjogdHJ1ZSxcclxuICAgICAgaG9zdDogdHJ1ZSxcclxuICAgICAgcHJveHk6IHtcclxuICAgICAgICAvLyBcdTVGQUVcdTRGRTFcdTc2N0JcdTVGNTVcdTYzQTVcdTUzRTNcdTRFRTNcdTc0MDZcclxuICAgICAgICBcIi9hcGkvd2VpeGluXCI6IHtcclxuICAgICAgICAgIHRhcmdldDogXCJodHRwczovL29wZW4ud2VpeGluLnFxLmNvbVwiLFxyXG4gICAgICAgICAgY2hhbmdlT3JpZ2luOiB0cnVlLFxyXG4gICAgICAgICAgcmV3cml0ZTogKHBhdGgpID0+IHBhdGgucmVwbGFjZSgvXlxcL2FwaVxcL3dlaXhpbi8sIFwiXCIpLFxyXG4gICAgICAgICAgc2VjdXJlOiB0cnVlLFxyXG4gICAgICAgICAgaGVhZGVyczoge1xyXG4gICAgICAgICAgICBcIlVzZXItQWdlbnRcIjpcclxuICAgICAgICAgICAgICBcIk1vemlsbGEvNS4wIChMaW51eDsgQW5kcm9pZCA3LjA7IE1pLTRjIEJ1aWxkL05SRDkwTTsgd3YpIEFwcGxlV2ViS2l0LzUzNy4zNiAoS0hUTUwsIGxpa2UgR2Vja28pIFZlcnNpb24vNC4wIENocm9tZS81My4wLjI3ODUuNDkgTW9iaWxlIE1RUUJyb3dzZXIvNi4yIFRCUy8wNDM2MzIgU2FmYXJpLzUzNy4zNiBNaWNyb01lc3Nlbmdlci82LjYuMS4xMjIwKDB4MjYwNjAxMzUpIE5ldFR5cGUvV0lGSSBMYW5ndWFnZS96aF9DTlwiLFxyXG4gICAgICAgICAgICBBY2NlcHQ6XHJcbiAgICAgICAgICAgICAgXCJ0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLGFwcGxpY2F0aW9uL3htbDtxPTAuOSxpbWFnZS93ZWJwLCovKjtxPTAuOFwiLFxyXG4gICAgICAgICAgICBSZWZlcmVyOiBcImh0dHBzOi8vb3Blbi53ZWl4aW4ucXEuY29tL1wiLFxyXG4gICAgICAgICAgfSxcclxuICAgICAgICB9LFxyXG4gICAgICAgIC8vIFx1NUZBRVx1NEZFMVx1NjI2Qlx1NzgwMVx1NzJCNlx1NjAwMVx1OEY2RVx1OEJFMlx1NEVFM1x1NzQwNlxyXG4gICAgICAgIFwiL2FwaS93ZWl4aW4tbG9uZ1wiOiB7XHJcbiAgICAgICAgICB0YXJnZXQ6IFwiaHR0cHM6Ly9sb25nLm9wZW4ud2VpeGluLnFxLmNvbVwiLFxyXG4gICAgICAgICAgY2hhbmdlT3JpZ2luOiB0cnVlLFxyXG4gICAgICAgICAgcmV3cml0ZTogKHBhdGgpID0+IHBhdGgucmVwbGFjZSgvXlxcL2FwaVxcL3dlaXhpbi1sb25nLywgXCJcIiksXHJcbiAgICAgICAgICBzZWN1cmU6IHRydWUsXHJcbiAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgIFwiVXNlci1BZ2VudFwiOlxyXG4gICAgICAgICAgICAgIFwiTW96aWxsYS81LjAgKExpbnV4OyBBbmRyb2lkIDcuMDsgTWktNGMgQnVpbGQvTlJEOTBNOyB3dikgQXBwbGVXZWJLaXQvNTM3LjM2IChLSFRNTCwgbGlrZSBHZWNrbykgVmVyc2lvbi80LjAgQ2hyb21lLzUzLjAuMjc4NS40OSBNb2JpbGUgTVFRQnJvd3Nlci82LjIgVEJTLzA0MzYzMiBTYWZhcmkvNTM3LjM2IE1pY3JvTWVzc2VuZ2VyLzYuNi4xLjEyMjAoMHgyNjA2MDEzNSkgTmV0VHlwZS9XSUZJIExhbmd1YWdlL3poX0NOXCIsXHJcbiAgICAgICAgICAgIEFjY2VwdDogXCIqLypcIixcclxuICAgICAgICAgICAgUmVmZXJlcjogXCJodHRwczovL29wZW4ud2VpeGluLnFxLmNvbS9cIixcclxuICAgICAgICAgIH0sXHJcbiAgICAgICAgfSxcclxuICAgICAgICAvLyBIb3J0b3JcdTc2N0JcdTVGNTVcdTYzQTVcdTUzRTNcdTRFRTNcdTc0MDZcclxuICAgICAgICBcIi9hcGkvaG9ydG9yXCI6IHtcclxuICAgICAgICAgIHRhcmdldDogXCJodHRwczovL2NvbWItcGxhdGZvcm0uaG9ydG9yZ2FtZXMuY29tXCIsXHJcbiAgICAgICAgICBjaGFuZ2VPcmlnaW46IHRydWUsXHJcbiAgICAgICAgICByZXdyaXRlOiAocGF0aCkgPT4gcGF0aC5yZXBsYWNlKC9eXFwvYXBpXFwvaG9ydG9yLywgXCJcIiksXHJcbiAgICAgICAgICBzZWN1cmU6IHRydWUsXHJcbiAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgIFwiVXNlci1BZ2VudFwiOlxyXG4gICAgICAgICAgICAgIFwiTW96aWxsYS81LjAgKExpbnV4OyBBbmRyb2lkIDEyOyAyMzExN1JLNjZDIEJ1aWxkL1Y0MTdJUjsgd3YpIEFwcGxlV2ViS2l0LzUzNy4zNiAoS0hUTUwsIGxpa2UgR2Vja28pIFZlcnNpb24vNC4wIENocm9tZS85NS4wLjQ2MzguNzQgTW9iaWxlIFNhZmFyaS81MzcuMzZcIixcclxuICAgICAgICAgICAgQWNjZXB0OiBcIiovKlwiLFxyXG4gICAgICAgICAgICBIb3N0OiBcImNvbWItcGxhdGZvcm0uaG9ydG9yZ2FtZXMuY29tXCIsXHJcbiAgICAgICAgICAgIENvbm5lY3Rpb246IFwia2VlcC1hbGl2ZVwiLFxyXG4gICAgICAgICAgICBcIkNvbnRlbnQtVHlwZVwiOiBcInRleHQvcGxhaW47IGNoYXJzZXQ9dXRmLThcIixcclxuICAgICAgICAgICAgT3JpZ2luOiBcImh0dHBzOi8vb3Blbi53ZWl4aW4ucXEuY29tXCIsXHJcbiAgICAgICAgICAgIFJlZmVyZXI6IFwiaHR0cHM6Ly9vcGVuLndlaXhpbi5xcS5jb20vXCIsXHJcbiAgICAgICAgICB9LFxyXG4gICAgICAgIH0sXHJcbiAgICAgIH0sXHJcbiAgICB9LFxyXG4gICAgY3NzOiB7XHJcbiAgICAgIHByZXByb2Nlc3Nvck9wdGlvbnM6IHtcclxuICAgICAgICBzY3NzOiB7XHJcbiAgICAgICAgICBhZGRpdGlvbmFsRGF0YTogJ0B1c2UgXCJAL2Fzc2V0cy9zdHlsZXMvdmFyaWFibGVzLnNjc3NcIiBhcyB2YXJzOycsXHJcbiAgICAgICAgfSxcclxuICAgICAgfSxcclxuICAgIH0sXHJcbiAgfTtcclxufSk7XHJcbiJdLAogICJtYXBwaW5ncyI6ICI7QUFBNlMsU0FBUyxvQkFBb0I7QUFDMVUsT0FBTyxTQUFTO0FBQ2hCLE9BQU8sVUFBVTtBQUNmLE9BQU8sUUFBUTtBQUNqQixTQUFTLHFCQUFxQjtBQUo2SixJQUFNLDJDQUEyQztBQU01TyxJQUFNLFlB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
