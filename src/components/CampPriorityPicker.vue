<template>
  <div class="camp-priority-picker" :class="{ 'is-disabled': disabled }">
    <n-tag
      v-for="(value, index) in modelValue"
      :key="value"
      size="small"
      type="primary"
      round
      :closable="!disabled && canRemove(value)"
      class="camp-priority-chip"
      @close="remove(value)"
    >
      <span v-if="sortable" class="camp-priority-rank">{{ index + 1 }}</span>
      {{ labelOf(value) }}
      <template v-if="sortable && !isPinned(value)">
        <button
          type="button"
          class="camp-priority-move"
          :disabled="disabled || !canMove(index, -1)"
          @click.stop="move(index, -1)"
        >
          ↑
        </button>
        <button
          type="button"
          class="camp-priority-move"
          :disabled="disabled || !canMove(index, 1)"
          @click.stop="move(index, 1)"
        >
          ↓
        </button>
      </template>
    </n-tag>
    <n-tag
      v-for="option in unselectedOptions"
      :key="`add-${option.value}`"
      size="small"
      round
      :bordered="false"
      class="camp-priority-add"
      @click="add(option.value)"
    >
      + {{ option.label }}
    </n-tag>
  </div>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  options: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  // false = 只用来选范围，不显示序号、不允许调整顺序
  sortable: { type: Boolean, default: true },
  // 最少保留几项（钉住的项不计入，允许只剩钉住项时用 0）
  minItems: { type: Number, default: 1 },
  // 固定钉在末尾、不可删除也不可移动的项（如“敌方战力”）
  pinnedValue: { type: [String, Number], default: null },
});
const emit = defineEmits(["update:modelValue"]);

const labelOf = (value) =>
  props.options.find((option) => option.value === value)?.label ?? String(value);

const isPinned = (value) => props.pinnedValue !== null && value === props.pinnedValue;

const unselectedOptions = computed(() =>
  props.options.filter(
    (option) => !props.modelValue.includes(option.value) && !isPinned(option.value),
  ),
);

const canRemove = (value) => {
  if (isPinned(value)) return false;
  return props.modelValue.length > props.minItems;
};

const canMove = (index, offset) => {
  if (props.disabled || !props.sortable) return false;
  if (isPinned(props.modelValue[index])) return false;
  const target = index + offset;
  if (target < 0 || target >= props.modelValue.length) return false;
  // 不允许把其他项挤到钉住项后面
  if (isPinned(props.modelValue[target])) return false;
  return true;
};

const add = (value) => {
  if (props.disabled) return;
  const pinnedIndex = props.pinnedValue === null
    ? -1
    : props.modelValue.indexOf(props.pinnedValue);
  const next = [...props.modelValue];
  if (pinnedIndex >= 0) next.splice(pinnedIndex, 0, value);
  else next.push(value);
  emit("update:modelValue", next);
};

const remove = (value) => {
  // 钉住的项不可删；其余项至少保留 minItems 个
  if (props.disabled || !canRemove(value)) return;
  emit("update:modelValue", props.modelValue.filter((item) => item !== value));
};

const move = (index, offset) => {
  if (!canMove(index, offset)) return;
  const target = index + offset;
  const next = [...props.modelValue];
  [next[index], next[target]] = [next[target], next[index]];
  emit("update:modelValue", next);
};
</script>

<style scoped>
.camp-priority-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  min-height: 28px;
}

.camp-priority-picker.is-disabled {
  opacity: 0.7;
}

.camp-priority-chip :deep(.n-tag__content) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.camp-priority-rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  color: #2f6fb3;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

.camp-priority-move {
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}

.camp-priority-move:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.camp-priority-add {
  cursor: pointer;
  color: #6b7785;
  background: #f2f4f8;
}

.camp-priority-picker.is-disabled .camp-priority-add {
  cursor: not-allowed;
}
</style>
