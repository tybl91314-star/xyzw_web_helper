<template>
  <n-modal
    :show="show"
    preset="card"
    title="怪异塔助力（伙伴同行）"
    style="width: 94%; max-width: 760px"
    :mask-closable="!submitting"
    @update:show="(value) => emit('update:show', value)"
  >
    <div class="evo-help-body">
      <p class="evo-help-tip">
        每组 = <strong>1 个被助力号</strong> + 最多 <strong>3 个助力号</strong>；
        每个号每期只能助力 1 次，被助力号最多被 3 个号助力。
        被助力方选账号时会自动取分享码并在助力后领取可领的奖励；填写分享码则只做助力。
      </p>
      <p class="evo-help-scope">
        可选账号来自上方勾选的账号范围，当前 <strong>{{ tokens.length }}</strong> 个；
        已当过被助力方的号不会在别组再当被助力方，已当过助力号的号不会在别组再当助力号
        （同一个号在 A 组当被助力方、在 B 组当助力号是允许的）
      </p>

      <div v-for="(group, index) in groups" :key="group.key" class="evo-group">
        <div class="evo-group-head">
          <span class="evo-group-title">第 {{ index + 1 }} 组</span>
          <n-button
            v-if="groups.length > 1"
            size="tiny"
            quaternary
            type="error"
            :disabled="submitting"
            @click="removeGroup(index)"
          >
            删除
          </n-button>
        </div>

        <div class="evo-row">
          <span class="evo-label">被助力方</span>
          <n-radio-group
            v-model:value="group.mode"
            size="small"
            :disabled="submitting"
            @update:value="() => (group.targetTokenId = null)"
          >
            <n-radio-button value="account">选择账号</n-radio-button>
            <n-radio-button value="code">填写分享码</n-radio-button>
          </n-radio-group>
        </div>

        <div class="evo-row">
          <span class="evo-label"></span>
          <n-select
            v-if="group.mode === 'account'"
            v-model:value="group.targetTokenId"
            :options="targetOptions(group)"
            clearable
            size="small"
            placeholder="选择被助力账号"
            :disabled="submitting"
            class="evo-select"
            @update:value="(value) => onTargetChange(group, value)"
          />
          <n-input
            v-else
            v-model:value="group.shareCode"
            size="small"
            clearable
            placeholder="粘贴 32 位好友分享码"
            :disabled="submitting"
            class="evo-select"
            :status="group.shareCode && !isValidCode(group.shareCode) ? 'error' : undefined"
          />
        </div>

        <div class="evo-row">
          <span class="evo-label">助力账号</span>
          <n-select
            v-model:value="group.helperTokenIds"
            :options="helperOptions(group)"
            :max-tag-count="3"
            multiple
            clearable
            size="small"
            placeholder="最多选择 3 个助力账号"
            :disabled="submitting"
            class="evo-select"
            @update:value="(value) => limitHelpers(group, value)"
          />
        </div>
      </div>

      <div class="evo-actions-row">
        <n-button size="small" dashed :disabled="submitting" @click="addGroup">
          + 添加一组
        </n-button>
        <span class="evo-counter">
          共 {{ groups.length }} 组，{{ totalHelpers }} 个助力号
        </span>
      </div>

      <div v-if="conflictText" class="evo-error">{{ conflictText }}</div>
    </div>

    <div class="evo-footer">
      <n-button :disabled="submitting" @click="emit('update:show', false)">取消</n-button>
      <n-button
        type="primary"
        :loading="submitting"
        :disabled="!canSubmit"
        @click="handleSubmit"
      >
        开始助力
      </n-button>
    </div>
  </n-modal>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { EVO_MAX_HELPERS, isValidEvoShareCode } from "@/utils/batch/evoTowerHelp.js";

const props = defineProps({
  show: { type: Boolean, default: false },
  tokens: { type: Array, default: () => [] },
  submitting: { type: Boolean, default: false },
});

const emit = defineEmits(["update:show", "submit"]);

let seq = 0;
const createGroup = () => ({
  key: `g${(seq += 1)}`,
  mode: "account",
  targetTokenId: null,
  shareCode: "",
  helperTokenIds: [],
});

const groups = ref([createGroup()]);

const tokenOptions = computed(() =>
  props.tokens.map((token) => ({ label: token.name || token.id, value: token.id })),
);

const totalHelpers = computed(() =>
  groups.value.reduce((sum, group) => sum + (group.helperTokenIds?.length || 0), 0),
);

/**
 * 去重按「角色」分别算，不做整体互斥：
 * - 被助力方：同一个号只能被当成一次被助力方（其它组不能再选）
 * - 助力号：同一个号每期只能助力一次（其它组不能再选）
 * - 但「A 组被助力、B 组当助力号」是允许的：被助力不消耗助力次数
 */
const targetUsage = computed(() => {
  const usage = new Map();
  groups.value.forEach((group, index) => {
    const id = group.mode === "account" ? group.targetTokenId : null;
    if (id && !usage.has(id)) usage.set(id, index + 1);
  });
  return usage;
});

const helperUsage = computed(() => {
  const usage = new Map();
  groups.value.forEach((group, index) => {
    (group.helperTokenIds || []).forEach((id) => {
      if (!usage.has(id)) usage.set(id, index + 1);
    });
  });
  return usage;
});

const ownGroupNo = (group) => groups.value.findIndex((item) => item.key === group.key) + 1;

/** 被助力方下拉：排除其它组已当被助力方的号；同组的助力号也不能当被助力方 */
const targetOptions = (group) => {
  const own = ownGroupNo(group);
  const helpersInGroup = new Set(group.helperTokenIds || []);
  return tokenOptions.value.filter((option) => {
    if (helpersInGroup.has(option.value)) return false;
    const usedIn = targetUsage.value.get(option.value);
    return !usedIn || usedIn === own;
  });
};

/** 助力号下拉：排除其它组已当助力号的号；本组被助力方不能给自己助力 */
const helperOptions = (group) => {
  const own = ownGroupNo(group);
  const target = group.mode === "account" ? group.targetTokenId : null;
  return tokenOptions.value.filter((option) => {
    if (option.value === target) return false;
    const usedIn = helperUsage.value.get(option.value);
    return !usedIn || usedIn === own;
  });
};

/** 新选中的被助力方，从其它组的被助力方位置剔除（不影响它们当助力号） */
const pruneOtherTargets = (group, id) => {
  if (!id) return;
  groups.value.forEach((other) => {
    if (other === group) return;
    if (other.targetTokenId === id) other.targetTokenId = null;
  });
};

/** 新选中的助力号，从其它组的助力号列表里剔除（不影响它们当被助力方） */
const pruneOtherHelpers = (group, ids) => {
  const picked = new Set((ids || []).filter(Boolean));
  if (!picked.size) return;
  groups.value.forEach((other) => {
    if (other === group) return;
    if ((other.helperTokenIds || []).some((id) => picked.has(id))) {
      other.helperTokenIds = other.helperTokenIds.filter((id) => !picked.has(id));
    }
  });
};

const onTargetChange = (group, value) => {
  group.targetTokenId = value || null;
  pruneOtherTargets(group, value);
};

const limitHelpers = (group, value) => {
  const helpers = (Array.isArray(value) ? value : []).slice(0, EVO_MAX_HELPERS);
  group.helperTokenIds = helpers;
  pruneOtherHelpers(group, helpers);
};

const isValidCode = (code) => isValidEvoShareCode(code);

const conflictText = computed(() => {
  const nameOf = (id) => props.tokens.find((token) => token.id === id)?.name || id;
  const helperSeen = new Map();
  const targetSeen = new Map();
  for (let index = 0; index < groups.value.length; index += 1) {
    const group = groups.value[index];
    const targetId = group.mode === "account" ? group.targetTokenId : null;
    if (targetId) {
      if (targetSeen.has(targetId)) {
        return `账号「${nameOf(targetId)}」同时被选为第 ${targetSeen.get(targetId)} 组和第 ${
          index + 1
        } 组的被助力方`;
      }
      targetSeen.set(targetId, index + 1);
    }
    for (const id of group.helperTokenIds || []) {
      if (helperSeen.has(id)) {
        return `账号「${nameOf(id)}」同时出现在第 ${helperSeen.get(id)} 组和第 ${
          index + 1
        } 组，每个号每期只能助力一次`;
      }
      helperSeen.set(id, index + 1);
    }
  }
  return "";
});

const canSubmit = computed(() => {
  if (props.submitting || conflictText.value) return false;
  return groups.value.every((group) => {
    const validTarget =
      group.mode === "account" ? Boolean(group.targetTokenId) : isValidCode(group.shareCode);
    return validTarget && (group.helperTokenIds || []).length > 0;
  });
});

const addGroup = () => {
  groups.value.push(createGroup());
};

const removeGroup = (index) => {
  groups.value.splice(index, 1);
  if (!groups.value.length) groups.value.push(createGroup());
};

const handleSubmit = () => {
  if (!canSubmit.value) return;
  emit(
    "submit",
    groups.value.map((group) => ({
      mode: group.mode,
      targetTokenId: group.mode === "account" ? group.targetTokenId : null,
      shareCode: group.mode === "code" ? group.shareCode.trim() : "",
      helperTokenIds: [...(group.helperTokenIds || [])].filter(Boolean),
    })),
  );
};

// 打开弹窗时重置为一条空白组，避免上次的配置误触发
watch(
  () => props.show,
  (visible) => {
    if (visible) groups.value = [createGroup()];
  },
);
</script>

<style scoped>
.evo-help-body {
  max-height: 62vh;
  overflow-y: auto;
  padding-right: 4px;
}

.evo-help-tip {
  margin: 0 0 8px;
  font-size: 12px;
  line-height: 1.6;
  color: #666;
}

.evo-help-scope {
  margin: 0 0 12px;
  font-size: 12px;
  color: #2080f0;
}

.evo-group {
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 10px 12px 4px;
  margin-bottom: 10px;
  background: #fafafa;
}

.evo-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.evo-group-title {
  font-size: 13px;
  font-weight: 600;
  color: #333;
}

.evo-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.evo-label {
  flex: 0 0 68px;
  font-size: 12px;
  color: #666;
}

.evo-select {
  flex: 1 1 auto;
  min-width: 0;
}

.evo-actions-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 4px 0 8px;
}

.evo-counter {
  font-size: 12px;
  color: #888;
}

.evo-error {
  font-size: 12px;
  color: #d03050;
  margin-bottom: 6px;
}

.evo-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 14px;
}
</style>
