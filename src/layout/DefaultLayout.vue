<template>
  <div class="default-layout">
    <!-- 顶部导航 -->
    <nav class="dashboard-nav">
      <div class="nav-container">
        <div class="nav-brand">
          <img src="/icons/xiaoyugan.png" alt="XYZW" class="brand-logo" />
          <div class="brand-toggle">
            <span class="brand-text">XYZW 控制台</span>
          </div>
        </div>

        <div class="nav-menu">
          <router-link
            to="/admin/dashboard"
            class="nav-item"
            active-class="active"
          >
            <n-icon>
              <Home />
            </n-icon>
            <span>首页</span>
          </router-link>
          <router-link
            to="/admin/game-features"
            class="nav-item"
            active-class="active"
          >
            <n-icon>
              <Cube />
            </n-icon>
            <span>游戏功能</span>
          </router-link>
          <router-link to="/tokens" class="nav-item" active-class="active">
            <n-icon>
              <PersonCircle />
            </n-icon>
            <span>Token管理</span>
          </router-link>
          <router-link
            to="/admin/batch-daily-tasks"
            class="nav-item"
            active-class="active"
          >
            <n-icon>
              <Layers />
            </n-icon>
            <span>批量日常</span>
          </router-link>
          <router-link to="/game" class="nav-item" active-class="active">
            <n-icon>
              <GameController />
            </n-icon>
            <span>游戏画面</span>
          </router-link>
          <router-link
            to="/admin/message-test"
            class="nav-item"
            active-class="active"
          >
            <n-icon>
              <ChatbubbleEllipsesSharp />
            </n-icon>
            <span>消息测试</span>
          </router-link>
          <router-link to="/admin/legion-war" class="nav-item" active-class="active"  v-if="isNowInLegionWarTime()" >
            <n-icon>
              <LockOpen />
            </n-icon>
            <span>实时盐场</span>
          </router-link>
        </div>

        <div class="nav-user">
          <!-- 主题切换按钮 -->
          <ThemeToggle />

          <n-dropdown :options="userMenuOptions" @select="handleUserAction">
            <div class="user-info">
              <n-avatar
                :src="selectedToken?.avatar || '/icons/xiaoyugan.png'"
                size="medium"
                fallback-src="/icons/xiaoyugan.png"
              />
              <span class="username">{{
                selectedToken?.name || "未选择Token"
              }}</span>
              <n-icon>
                <ChevronDown />
              </n-icon>
            </div>
          </n-dropdown>
        </div>
      </div>
    </nav>
    <div class="main">
      <router-view />
    </div>
  </div>
</template>

<script setup>
import {
  useTokenStore,
  selectedToken,
  selectedTokenId,
} from "@/stores/tokenStore";
import ThemeToggle from "@/components/Common/ThemeToggle.vue";
import {
  Home,
  PersonCircle,
  Cube,
  Settings,
  ChevronDown,
  ChatbubbleEllipsesSharp,
  LockOpen,
  Layers,
  GameController,
} from "@vicons/ionicons5";

import { useRouter } from 'vue-router'
import { useMessage } from 'naive-ui'
import { computed, h, ref } from 'vue'
import { isNowInLegionWarTime } from '@/utils/clubBattleUtils'

const tokenStore = useTokenStore();
const router = useRouter();
const message = useMessage();

// ===================== 角色切换菜单 =====================
// 角色列表 > 10 个时先按 Token 分组（分组维护）分类，选择分类后再列该分类下的角色（离开子菜单即返回分类）
const ROLE_MENU_THRESHOLD = 10;
const UNGROUPED_ID = "__ungrouped__";

const roleMenuOptions = computed(() => {
  const tokens = tokenStore.gameTokens || [];
  const roleItem = (t) => ({
    label: `${t.name || "未命名"}`,
    key: `role:${t.id}`,
    icon: t.avatar
      ? () => h("img", { src: t.avatar, style: "width:20px;height:20px;border-radius:50%;object-fit:cover" })
      : undefined,
  });
  if (tokens.length <= ROLE_MENU_THRESHOLD) {
    return tokens.map(roleItem);
  }
  // 按 Token 分组分类（与 Token管理页「分组维护」一致；未入任何分组的归入「未分组」）
  const groups = (tokenStore.tokenGroups || [])
    .slice()
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  const assigned = new Set(groups.flatMap((g) => g.tokenIds || []));
  const opts = [];
  for (const g of groups) {
    const members = (g.tokenIds || [])
      .map((id) => tokens.find((t) => t.id === id))
      .filter(Boolean);
    if (!members.length) continue;
    opts.push({ type: "divider", key: `div:${g.id}` });
    opts.push({
      label: g.name || "未命名分组",
      key: `cat:${g.id}`,
      icon: g.color
        ? () => h("span", { style: `display:inline-block;width:8px;height:8px;border-radius:50%;background:${g.color}` })
        : undefined,
      children: members.map(roleItem),
    });
  }
  const ungrouped = tokens.filter((t) => !assigned.has(t.id));
  if (ungrouped.length) {
    opts.push({ type: "divider", key: "div:ungrouped" });
    opts.push({
      label: `未分组（${ungrouped.length}个）`,
      key: "cat:ungrouped",
      children: ungrouped.map(roleItem),
    });
  }
  return opts;
});

const userMenuOptions = computed(() => [
  {
    label: "重新连接",
    key: "reconnect",
  },
  {
    label: "切换角色",
    key: "switchRole",
    children: roleMenuOptions.value.length
      ? roleMenuOptions.value
      : [{ label: "暂无其他Token", key: "no-role", disabled: true }],
  },
]);

// 切换角色：与当前相同 = 重新连接（先断开再连，selectToken 对已连接的会提前返回，必须先断）；不同 = 断开当前、连接所选
const switchToRole = async (tokenId) => {
  const curId = selectedTokenId.value || tokenStore.selectedToken?.id;
  if (!tokenId) {
    message.warning("请先选择Token");
    return;
  }
  const isSame = tokenId === curId;
  const loading = message.loading(isSame ? "正在重新连接..." : "正在切换角色...", {
    duration: 0,
  });
  try {
    // 同角色也要先断开：selectToken 对 isConnected 的连接会直接返回，不先断就等于没重连
    if (curId) {
      try {
        await tokenStore.closeWebSocketConnectionAsync(curId);
      } catch (e) { /* 旧连接关闭失败不阻断切换 */ }
    }
    tokenStore.selectToken(tokenId, true);
    message.success(isSame ? "已重新连接" : "已切换角色");
  } catch (error) {
    console.error("切换角色失败:", error);
    message.error("操作失败，请稍后重试");
  } finally {
    // 延迟销毁：同步完成时 destroy 可能在 toast 渲染前被调用而失效（naive-ui 同帧创建+销毁会残留）
    setTimeout(() => {
      try { loading.destroy(); } catch (e) { /* ignore */ }
    }, 100);
  }
};

// 方法
const handleUserAction = async (key) => {
  switch (key) {
    case "reconnect": {
      const tokenId = selectedTokenId.value || tokenStore.selectedToken?.id;
      if (!tokenId) {
        message.warning("请先选择Token");
        router.push("/tokens");
        return;
      }

      const reconnecting = message.loading("正在重新连接...", {
        duration: 0,
      });
      try {
        await tokenStore.closeWebSocketConnectionAsync(tokenId);
        tokenStore.selectToken(tokenId, true);
        message.success("已开始重新连接");
      } catch (error) {
        console.error("重新连接失败:", error);
        message.error("重新连接失败，请稍后重试");
      } finally {
        setTimeout(() => {
          try { reconnecting.destroy(); } catch (e) { /* ignore */ }
        }, 100);
      }
      break;
    }
    default: {
      if (String(key).startsWith("role:")) {
        await switchToRole(String(key).slice(5));
      }
      // cat: 开头的是分类节点，展开子菜单选择即可；点击分类本身不动作
      break;
    }
  }
};
</script>

<style scoped lang="scss">
.default-layout {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--bg-secondary);
}

// 导航栏
.dashboard-nav {
  background: var(--bg-primary);
  border-bottom: 1px solid var(--border-light);
  padding: 0 var(--spacing-lg);
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
}

.main {
  min-width: 0;
  min-height: calc(100dvh - 64px);
  background: var(--bg-secondary);
}

.main :deep(> *) {
  min-height: inherit !important;
}

.nav-container {
  display: flex;
  align-items: center;
  height: 64px;
  max-width: 1400px;
  margin: 0 auto;
}

.nav-brand {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
  margin-right: var(--spacing-xl);
}

.brand-logo {
  width: 40px;
  height: 40px;
  border-radius: var(--border-radius-small);
}

.brand-text {
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.brand-toggle {
  display: none;
  align-items: center;
  gap: var(--spacing-xs);
  cursor: pointer;
  font-size: var(--font-size-lg);
}

.brand-toggle .n-icon {
  font-size: inherit;
}

.nav-menu {
  display: flex;
  gap: var(--spacing-md);
  flex: 1;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
  padding: var(--spacing-sm) var(--spacing-md);
  border-radius: var(--border-radius-medium);
  color: var(--text-secondary);
  text-decoration: none;
  transition: all var(--transition-fast);

  &:hover {
    background: var(--bg-tertiary);
    color: var(--text-primary);
  }

  &.active {
    background: var(--primary-color-light);
    color: var(--primary-color);
  }
}

.nav-user {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
}

.user-info {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  padding: var(--spacing-sm);
  border-radius: var(--border-radius-medium);
  cursor: pointer;
  transition: background var(--transition-fast);

  &:hover {
    background: var(--bg-tertiary);
  }
}

.username {
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
}

@media (max-width: 768px) {
  .main {
    min-height: calc(100dvh - 56px - env(safe-area-inset-top));
    padding-bottom: var(--mobile-bottom-nav-gap);
  }

  .main :deep(> *) {
    min-height: calc(
      100dvh - 56px - env(safe-area-inset-top) -
        var(--mobile-bottom-nav-gap)
    ) !important;
  }

  .nav-item span {
    display: none;
  }

  .nav-menu {
    display: none;
  }

  .nav-item {
    padding: var(--spacing-sm);
    flex: 0 0 auto;
  }

  .nav-container {
    height: 56px;
  }

  .dashboard-nav {
    padding-top: env(safe-area-inset-top);
    padding-right: max(var(--spacing-sm), env(safe-area-inset-right));
    padding-left: max(var(--spacing-sm), env(safe-area-inset-left));
  }

  .brand-logo {
    display: none;
  }

  .brand-toggle {
    display: inline-flex;
    cursor: default;
  }

  .nav-brand {
    margin-right: var(--spacing-sm);
  }

  .nav-user {
    gap: var(--spacing-xs);
  }

  .username,
  .user-info > .n-icon {
    display: none;
  }

  .user-info {
    padding: var(--spacing-xs);
  }
}

/* 禁用样式：灰化、鼠标禁止、无hover效果 */
.nav-item.disabled {
  background: #cccccc;
  color: #999999;
  cursor: not-allowed; /* 鼠标样式：禁止 */
  pointer-events: none; /* 可选：直接禁用所有鼠标事件（比阻止click更彻底） */
}
</style>
