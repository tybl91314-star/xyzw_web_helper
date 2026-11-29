<template>
  <div class="overview-page">
    <main class="overview-main">
      <div class="overview-container">
        <section class="overview-header">
          <h1>概况</h1>
          <p>当前账号的角色与资源概览</p>
        </section>

        <!-- 复用原先首页里的身份牌组件与数据 -->
        <section class="overview-identity">
          <IdentityCard embedded />
        </section>
      </div>
    </main>
  </div>
</template>

<script setup>
import { onMounted } from "vue";
import { useRouter } from "vue-router";
import { useTokenStore } from "@/stores/tokenStore";
import IdentityCard from "@/components/Common/IdentityCard.vue";

const router = useRouter();
const tokenStore = useTokenStore();

onMounted(() => {
  if (!tokenStore.hasTokens) {
    router.push("/tokens");
    return;
  }
  tokenStore.initTokenStore();
});
</script>

<style scoped lang="scss">
.overview-page {
  min-height: 100vh;
  background: var(--bg-secondary);
}

.overview-main {
  padding: var(--spacing-xl);
}

.overview-container {
  max-width: 1400px;
  margin: 0 auto;
}

.overview-header {
  margin-bottom: var(--spacing-xl);

  h1 {
    font-size: var(--font-size-2xl);
    font-weight: var(--font-weight-bold);
    color: var(--text-primary);
    margin: 0 0 var(--spacing-xs);
  }

  p {
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
    margin: 0;
  }
}

.overview-identity {
  margin-bottom: var(--spacing-xl);
}

@media (max-width: 768px) {
  .overview-main {
    padding: var(--spacing-md);
    // 给固定的底部导航留出空间，避免身份牌底部被遮住
    padding-bottom: calc(90px + env(safe-area-inset-bottom));
  }
}
</style>
