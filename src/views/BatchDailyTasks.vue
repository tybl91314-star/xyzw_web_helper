<template>
  <div class="batch-daily-tasks">
    <div class="main-layout">
      <!-- Left Column -->
      <div class="left-column">
        <!-- Header -->
        <div class="page-header">
          <div class="header-overview">
            <h2>批量日常任务</h2>
            <div class="schedule-summary">
              <div class="schedule-count">
                共 {{ scheduledTasks.length }} 个定时任务
              </div>
              <div
                v-if="shortestCountdownTask"
                class="schedule-countdown"
              >
                即将执行：{{ shortestCountdownTask.task.name }} ({{
                  shortestCountdownTask.countdown.formatted
                }})
              </div>
              <div v-else class="schedule-empty">
                暂无定时任务
              </div>
              <div class="schedule-actions">
                <n-button type="primary" size="small" @click="openTaskModal">
                  新增定时任务
                </n-button>
                <n-button size="small" @click="showTasksModal = true">
                  查看定时任务
                </n-button>
                <n-button size="small" @click="exportConfig">
                  导出配置
                </n-button>
                <n-upload
                  :show-file-list="false"
                  accept=".json"
                  :custom-request="importConfig"
                >
                  <n-button size="small">导入配置</n-button>
                </n-upload>
              </div>
            </div>
          </div>
          <div class="batch-actions">
            <n-button
              type="primary"
              @click="startBatch"
              :disabled="isRunning || selectedTokens.length === 0"
              size="medium"
            >
              {{ isRunning ? "执行中..." : "开始执行" }}
            </n-button>
            <n-button
              @click="stopBatch"
              :disabled="!isRunning"
              type="error"
              size="medium"
            >
              停止
            </n-button>
            <n-button
              @click="openTemplateManagerModal"
              type="info"
              size="medium"
            >
              任务模板
            </n-button>
            <n-button @click="openBatchSettings" type="default" size="medium">
              <template #icon>
                <n-icon>
                  <Settings />
                </n-icon>
              </template>
              设置
            </n-button>
          </div>
        </div>

        <!-- Token Selection -->
        <n-card title="账号列表" class="token-list-card">
          <div style="margin-bottom: 16px">
            <!-- 分组管理和选择 -->
            <n-space vertical style="width: 100%">
              <!-- 分组选择部分 -->
              <div
                v-if="tokenGroups.length > 0"
                class="group-selection-section"
              >
                <div
                  style="
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 12px;
                  "
                >
                  <label style="font-weight: 500; color: #333">分组选择</label>
                  <n-button
                    size="small"
                    type="error"
                    text
                    @click="clearAllGroupSelection"
                  >
                    一键清除所有分组选择
                  </n-button>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <div
                v-for="group in sortedManageTokenGroups"
                    :key="group.id"
                    @click="toggleGroupSelection(group.id)"
                    :style="{
                      padding: '8px 12px',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      backgroundColor: isGroupSelected(group.id)
                        ? group.color
                        : 'transparent',
                      border: `2px solid ${group.color}`,
                      color: isGroupSelected(group.id) ? 'white' : group.color,
                      fontWeight: isGroupSelected(group.id) ? '600' : '400',
                      transition: 'all 0.3s ease',
                      userSelect: 'none',
                    }"
                  >
                    {{ group.name }} ({{
                      getValidGroupTokenIds(group.id).length
                    }})
                  </div>
                </div>
              </div>

              <!-- 分组管理按钮 -->
              <div
                style="
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <n-button
                  type="info"
                  size="small"
                  @click="showGroupManageModal = true"
                >
                  管理分组
                </n-button>
                <span
                  v-if="selectedGroups.length > 0"
                  style="font-size: 12px; color: #86909c"
                >
                  已选择 {{ selectedGroups.length }} 个分组，包含
                  {{ selectedTokens.length }} 个账号
                </span>
              </div>
            </n-space>
          </div>

          <!-- 排序按钮组 -->
          <div class="sort-buttons" style="margin-bottom: 12px">
            <n-space align="center">
              <n-button-group size="small">
                <n-button
                  @click="toggleSort('name')"
                  :type="sortConfig.field === 'name' ? 'primary' : 'default'"
                >
                  名称 {{ getSortIcon("name") }}
                </n-button>
                <n-button
                  @click="toggleSort('server')"
                  :type="sortConfig.field === 'server' ? 'primary' : 'default'"
                >
                  服务器 {{ getSortIcon("server") }}
                </n-button>
                <n-button
                  @click="toggleSort('createdAt')"
                  :type="
                    sortConfig.field === 'createdAt' ? 'primary' : 'default'
                  "
                >
                  创建时间 {{ getSortIcon("createdAt") }}
                </n-button>
                <n-button
                  @click="toggleSort('lastUsed')"
                  :type="
                    sortConfig.field === 'lastUsed' ? 'primary' : 'default'
                  "
                >
                  最后使用 {{ getSortIcon("lastUsed") }}
                </n-button>
              </n-button-group>
            </n-space>
          </div>

          <n-space vertical>
            <n-checkbox
              :checked="isAllSelected"
              :indeterminate="isIndeterminate"
              @update:checked="handleSelectAll"
            >
              全选
            </n-checkbox>
            <n-checkbox-group v-model:value="selectedTokens">
              <n-grid
                :x-gap="12"
                :y-gap="8"
                :cols="batchSettings.tokenListColumns"
              >
                <n-grid-item v-for="token in sortedTokens" :key="token.id">
                  <div class="token-row">
                    <n-checkbox
                      :value="token.id"
                      :label="token.name"
                      style="flex: 1"
                    >
                      <div class="token-item">
                        <span>{{ token.name }}</span>
                        <n-tag
                          size="small"
                          :type="getStatusType(token.id)"
                          style="margin-left: 8px"
                        >
                          {{ getStatusText(token.id) }}
                        </n-tag>
                        <!-- 显示token所属的分组 -->
                        <div
                          v-if="tokenStore.getTokenGroups(token.id).length > 0"
                          style="
                            margin-left: 8px;
                            display: inline-flex;
                            gap: 4px;
                            flex-wrap: wrap;
                          "
                        >
                          <n-tag
                            v-for="group in tokenStore.getTokenGroups(token.id)"
                            :key="group.id"
                            size="small"
                            :color="{ color: group.color, textColor: 'white' }"
                            style="font-size: 11px"
                          >
                            {{ group.name }}
                          </n-tag>
                        </div>
                      </div>
                    </n-checkbox>
                    <n-button
                      size="tiny"
                      circle
                      @click.stop="openSettings(token)"
                    >
                      <template #icon>
                        <n-icon>
                          <Settings />
                        </n-icon>
                      </template>
                    </n-button>
                  </div>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </n-space>
        </n-card>

        <!-- Batch Functions -->
        <n-card title="批量功能列表" style="margin-top: 16px">
          <div class="batch-function-tab-grid">
            <n-button
              v-for="tab in batchFunctionTabs"
              :key="tab.value"
              size="small"
              :type="activeBatchFunctionTab === tab.value ? 'primary' : 'default'"
              :secondary="activeBatchFunctionTab === tab.value"
              @click="activeBatchFunctionTab = tab.value"
            >
              {{ tab.label }}
            </n-button>
          </div>
          <n-tabs
            v-model:value="activeBatchFunctionTab"
            class="batch-function-tabs"
            type="line"
            animated
          >
                        <n-tab-pane name="daily" tab="日常">
              <div class="batch-task-grid">
<n-button
                  size="small"
                  @click="batchAddHangUpTime"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键加钟
                </n-button>
<n-button
                  size="small"
                  @click="claimHangUpRewards"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    领取挂机
                </n-button>
<n-button
                  size="small"
                  @click="resetBottles"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    重置罐子
                </n-button>
<n-button
                  size="small"
                  @click="batchlingguanzi"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    领取罐子
                </n-button>
<n-button
                  size="small"
                  @click="batchclubsign"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    俱乐部签到
                </n-button>
<n-button
                  size="small"
                  @click="batcharenafight"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isarenaActivityOpen
                  "
                >
                    竞技场3次
                </n-button>
<n-button
                  size="small"
                  @click="store_purchase"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    黑市采购
                </n-button>
<n-button
                  size="small"
                  @click="collection_claimfreereward"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    领取珍宝阁
                </n-button>
                <n-button
                  size="small"
                  @click="batchGenieSweep"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    灯神扫荡
                </n-button>
              </div>
            </n-tab-pane>
            <n-tab-pane name="weekly" tab="周常">
              <div class="batch-task-grid">
<n-button
                  size="small"
                  @click="activity_claimweeklyfree"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    领取单周福利
                </n-button>
<n-button
                  size="small"
                  @click="batchStudy"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键答题
                </n-button>
<n-button
                  size="small"
                  @click="legion_storebuygoods"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    盐锭买四圣碎片
                </n-button>
<n-button
                  size="small"
                  @click="legionStoreBuySkinCoins"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    盐锭买皮肤币
                </n-button>
              </div>
            </n-tab-pane>
            <n-tab-pane name="monthly" tab="月度">
              <div class="batch-task-grid">
                <n-button
                  size="small"
                  @click="batchTopUpFish"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键钓鱼补齐
                </n-button>
                <n-button
                  size="small"
                  @click="batchTopUpArena"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isarenaActivityOpen
                  "
                >
                  一键竞技场补齐
                </n-button>
                <n-button
                  size="small"
                  @click="openWarGuessModal"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isWarGuessActivityOpen
                  "
                  :title="
                    isWarGuessActivityOpen
                      ? '仅支持手动执行'
                      : warGuessActivityTip
                  "
                >
                  月赛助威
                </n-button>
              </div>
            </n-tab-pane>
            <n-tab-pane name="dungeon" tab="副本">
              <div class="dungeon-task-grid">
<n-button
                  size="small"
                  @click="batchmengjing"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                    一键梦境
                </n-button>
<n-button
                  size="small"
                  @click="batchBuyDreamItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                    购买梦境商品
                </n-button>
<n-button
                  size="small"
                  @click="climbTower"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键爬塔
                </n-button>
<n-button
                  size="small"
                  @click="skinChallenge"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    换皮闯关
                </n-button>
                <n-button
                  size="small"
                  @click="anniversaryWish"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    周年祝福及领取
                </n-button>
                <n-button
                  size="small"
                  @click="anniversaryTasks"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    咸来入境
                </n-button>
                <div class="weird-tower-inline">
                  <n-input-number
                    v-model:value="weirdTowerMaxClimb"
                    class="weird-tower-count-input"
                    size="small"
                    :min="1"
                    :precision="0"
                    :show-button="false"
                    placeholder="次数"
                    :disabled="isRunning"
                  />
                  <span class="weird-tower-count-unit">次</span>
                  <n-button
                    size="small"
                    @click="climbWeirdTower"
                    :disabled="
                      isRunning ||
                      selectedTokens.length === 0 ||
                      !isWeirdTowerActivityOpen
                    "
                  >
                    一键爬怪异塔
                  </n-button>
                </div>
                <n-button
                  size="small"
                  @click="batchWeirdTowerItemMerge"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isWeirdTowerMergeAvailable
                  "
                >
                  一键怪异塔道具合成
                </n-button>
                <n-button
                  size="small"
                  @click="showEvoHelpModal = true"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  怪异塔助力
                </n-button>
<n-button
                  size="small"
                  @click="batchMatchAppointment"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    比赛预约
                </n-button>
<n-button
                  size="small"
                  @click="batchApexGuess"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    逐鹿盐山竞猜
                </n-button>
                <n-button
                  size="small"
                  @click="batchApexVoteTasks"
                  :disabled="isRunning || selectedTokens.length === 0"
                  title="先领取可领的逐鹿盐山任务，再把助威道具全部投给票数第一的队伍，投完再领一次任务奖励"
                >
                    逐鹿盐山任务助威
                </n-button>
<n-popselect
                  :value="footballPick"
                  :options="footballPickOptions"
                  trigger="click"
                  @update:value="onFootballPickChange"
                >
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    title="仅支持手动执行"
                  >
                    咸鱼神杯竞猜({{ footballPickLabel }})
                  </n-button>
                </n-popselect>
<n-button
                  size="small"
                  @click="batchSummerAllStarVote"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    咸鱼神杯投票
                </n-button>
              </div>
            </n-tab-pane>
            <n-tab-pane name="resourceUse" tab="资源使用">
              <div class="batch-task-grid">
<n-button
                  size="small"
                  @click="openHelperModal('box')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    批量开箱
                </n-button>
<n-button
                  size="small"
                  @click="openHelperModal('pointsBox')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    按积分开箱
                </n-button>
<n-button
                  size="small"
                  @click="batchClaimBoxPointReward"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    领取宝箱积分
                </n-button>
<n-button
                  size="small"
                  @click="openHelperModal('fish')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    批量钓鱼
                </n-button>
<n-button
                  size="small"
                  @click="openHelperModal('recruit')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    批量招募
                </n-button>
<div class="invest-inline">
                  <n-input-number
                    v-model:value="helperSettings.investCount"
                    class="invest-count-input"
                    size="small"
                    :min="1"
                    :max="3000"
                    :precision="0"
                    :show-button="false"
                    :disabled="isRunning"
                  />
                  <n-button
                    size="small"
                    @click="helperSettings.investCount = 3000"
                    :disabled="isRunning"
                    title="设为最大（3000，实际按各账号背包数量与3000取小）"
                  >
                    最大
                  </n-button>
                  <n-button
                    size="small"
                    @click="batchActInvest"
                    :disabled="isRunning || selectedTokens.length === 0"
                    title="消耗活动道具投放（上限3000）"
                  >
                    消耗道具投放
                  </n-button>
                </div>
              </div>
            </n-tab-pane>
            <n-tab-pane name="resourceClaim" tab="资源领取">
              <div class="batch-task-grid">
<n-button
                  size="small"
                  @click="batchHeroUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键英雄升星
                </n-button>
<n-button
                  size="small"
                  @click="batchFishSpiritUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键鱼灵升星
                </n-button>
<n-button
                  size="small"
                  @click="batchBookUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键图鉴升星
                </n-button>
<n-button
                  size="small"
                  @click="batchClaimStarRewards"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键领取图鉴奖励
                </n-button>
<n-button
                  size="small"
                  @click="batchMarkMailRead"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    领取邮件并已读
                </n-button>
<n-button
                  size="small"
                  @click="batchDeleteReadMails"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键邮件删除
                </n-button>
<n-button
                  size="small"
                  @click="batchClaimPeachTasks"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    一键领取蟠桃园任务
                </n-button>
<n-button
                  size="small"
                  @click="batchClaimNightmareCompass"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    十殿罗盘奖励领取
                </n-button>
<n-button
                  size="small"
                  @click="batchClaimNightmareGiftPack"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    十殿精选礼包
                </n-button>
<n-button
                  size="small"
                  @click="batchLegacyClaim"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    批量功法残卷领取
                </n-button>
<n-button
                  size="small"
                  @click="showLegacyGiftModal = true"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    批量功法残卷赠送
                </n-button>
                <n-button
                  size="small"
                  @click="cdkeyModalVisible = true"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    兑换码领取
                </n-button>
                <n-button
                  size="small"
                  @click="openBlackMarketModal"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    江湖黑市购买
                </n-button>
                <n-button
                  size="small"
                  @click="openPurchaseListModal"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                    黑市清单设置
                </n-button>
              </div>
            </n-tab-pane>
<n-tab-pane name="pet" tab="宠物">
              <div class="pet-action-box pet-merge-box">
                <div class="pet-merge-row">
                  <span class="pet-control-label">合成最高品质</span>
                  <n-select
                    v-model:value="petMaxQuality"
                    :options="PET_QUALITY_OPTIONS"
                    size="small"
                    class="pet-quality-select"
                    :disabled="isRunning"
                  />
                  <n-button
                    size="small"
                    type="primary"
                    @click="batchPetMerge(petMaxQuality)"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    宠物一键合成
                  </n-button>
                </div>
              </div>
              <div class="pet-secondary-row">
                <n-button
                  size="small"
                  @click="batchPetAtlas"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  宠物图鉴激活
                </n-button>
              </div>
              <div class="pet-action-box pet-first-red-box">
                <div class="pet-first-red-fields">
                  <label class="pet-first-red-field">
                    <span>每轮精炼次数</span>
                    <n-input-number
                      v-model:value="petFirstRedSettings.maxQuenchesPerCycle"
                      :min="6"
                      :max="100"
                      :precision="0"
                      size="small"
                      :disabled="isRunning"
                    />
                  </label>
                  <label class="pet-first-red-field">
                    <span>精炼道具上限</span>
                    <n-input-number
                      v-model:value="petFirstRedSettings.maxQuenchItemUse"
                      :min="10"
                      :max="100000"
                      :step="10"
                      :precision="0"
                      size="small"
                      :disabled="isRunning"
                    />
                  </label>
                </div>
                <n-button
                  size="small"
                  type="warning"
                  class="pet-first-red-button"
                  @click="batchPetFirstRed(
                    petFirstRedSettings.maxQuenchesPerCycle,
                    petFirstRedSettings.maxQuenchItemUse,
                  )"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  <span>最大收益</span>
                  <span>宠物首红</span>
                </n-button>
                <div class="function-hint pet-first-red-hint">
                  处理当前上阵宠物：已有红色词条直接退出；否则升级至50级，每轮精炼达到设定总次数仍未出红则重生后重试（总次数包含前6次开槽）。
                </div>
              </div>
            </n-tab-pane>
<n-tab-pane name="camp" tab="营地">
              <div class="camp-normal-attack-box">
                <div class="camp-normal-attack-title">玩家目标攻打设置（仅用于“一键攻打”）</div>
                <div class="camp-priority-grid">
                  <div class="camp-priority-row">
                    <span class="camp-priority-name">维度先后顺序</span>
                    <CampPriorityPicker
                      v-model="campAttackSettings.dimensionOrder"
                      :options="CAMP_DIMENSION_OPTIONS"
                      :disabled="isRunning"
                      :min-items="0"
                      :pinned-value="CAMP_PINNED_DIMENSION"
                    />
                    <span class="camp-priority-note">
                      当前生效：{{ campDimensionText }}；敌方战力固定最后、不可移除，区域 / 身份 / 难度删除后只用于筛选范围
                    </span>
                  </div>
                  <div class="camp-priority-row">
                    <span class="camp-priority-name">区域优先级</span>
                    <CampPriorityPicker
                      v-model="campAttackSettings.regionPriority"
                      :options="CAMP_REGION_OPTIONS"
                      :disabled="isRunning"
                      :sortable="campDimensionActive('region')"
                    />
                    <span v-if="!campDimensionActive('region')" class="camp-priority-note">
                      未加入维度顺序，只筛选范围
                    </span>
                  </div>
                  <div class="camp-priority-row">
                    <span class="camp-priority-name">身份优先级</span>
                    <CampPriorityPicker
                      v-model="campAttackSettings.identityPriority"
                      :options="CAMP_IDENTITY_OPTIONS"
                      :disabled="isRunning"
                      :sortable="campDimensionActive('identity')"
                    />
                    <span v-if="!campDimensionActive('identity')" class="camp-priority-note">
                      未加入维度顺序，只筛选范围
                    </span>
                  </div>
                  <div class="camp-priority-row">
                    <span class="camp-priority-name">难度优先级</span>
                    <CampPriorityPicker
                      v-model="campAttackSettings.difficultyPriority"
                      :options="CAMP_DIFFICULTY_OPTIONS"
                      :disabled="isRunning"
                      :sortable="campDimensionActive('difficulty')"
                    />
                    <span v-if="!campDimensionActive('difficulty')" class="camp-priority-note">
                      未加入维度顺序，只筛选范围
                    </span>
                  </div>
                </div>
                <div class="camp-controls">
                  <label>
                    <span>连续失败几次换目标</span>
                    <n-input-number
                      v-model:value="campAttackSettings.consecutiveFailLimit"
                      :min="1"
                      :max="10"
                      :precision="0"
                      size="small"
                    />
                  </label>
                  <n-button
                    type="primary"
                    size="small"
                    @click="batchCampAttack"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    一键攻打
                  </n-button>
                </div>
                <div class="camp-normal-attack-hint">
                  只打所选区域 / 身份 / 难度的目标；按「维度先后顺序」逐项比较，敌方战力始终最后比较，同一维度内按各自的优先级顺序；未加入维度顺序的维度只用于筛选范围、不参与排序；同一目标连续失败达到阈值后换下一个；凑满 3 次成功或攻打次数用完后自动打空投收尾；结束时会自动领取声望升级任务。
                </div>
              </div>
              <div class="camp-independent-actions">
                <n-button
                  type="primary"
                  size="small"
                  @click="batchCampAirdropAttack"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键攻打空投
                </n-button>
                <n-button
                  type="primary"
                  size="small"
                  @click="batchCampBonfireLottery"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键篝火抽奖
                </n-button>
              </div>
            </n-tab-pane>
          </n-tabs>
        </n-card>
      </div>

      <!-- Right Column - Execution Log -->
      <div class="right-column">
        <n-card class="log-card">
          <template #header>
            <div class="custom-card-header">
              <div class="card-title">
                {{
                  currentRunningTokenName
                    ? `正在执行: ${currentRunningTokenName}`
                    : "执行日志"
                }}
                <span
                  style="margin-left: 12px; font-size: 12px; color: #86909c"
                >
                  {{ logs.length }}/{{ batchSettings.maxLogEntries || 1000 }}
                </span>
              </div>
              <div class="log-header-controls">
                <div class="log-control-row">
                  <n-checkbox v-model:checked="autoScrollLog" size="small">
                    自动滚动
                  </n-checkbox>
                  <n-checkbox v-model:checked="filterErrorsOnly" size="small">
                    只看错误
                  </n-checkbox>
                  <n-tag v-if="errorCount > 0" type="error" size="small">
                    {{ errorCount }} 个错误
                  </n-tag>
                </div>
                <div class="log-control-row">
                  <n-button size="small" @click="clearLogs"> 清空日志 </n-button>
                  <n-button size="small" @click="copyLogs"> 复制日志 </n-button>
                </div>
              </div>
            </div>
          </template>
          <n-progress
            type="line"
            :percentage="currentProgress"
            :indicator-placement="'inside'"
            processing
          />
          <div class="log-container" ref="logContainer">
            <div
              v-for="(log, index) in filteredLogs"
              :key="index"
              class="log-item"
              :class="log.type"
            >
              <span class="time">{{ log.time }}</span>
              <span class="message">{{ log.message }}</span>
            </div>
          </div>
        </n-card>
      </div>
    </div>

    <!-- Settings Modal -->
    <n-modal
      v-model:show="showSettingsModal"
      preset="card"
      :title="`任务设置 - ${currentSettingsTokenName}`"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">竞技场阵容</label>
            <n-select
              v-model:value="currentSettings.arenaFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">爬塔阵容</label>
            <n-select
              v-model:value="currentSettings.towerFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS阵容</label>
            <n-select
              v-model:value="currentSettings.bossFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS次数</label>
            <n-select
              v-model:value="currentSettings.bossTimes"
              :options="bossTimesOptions"
              size="small"
            />
          </div>
          <div class="setting-switches">
            <div class="switch-row">
              <span class="switch-label">领罐子</span
              ><n-switch v-model:value="currentSettings.claimBottle" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领挂机</span
              ><n-switch v-model:value="currentSettings.claimHangUp" />
            </div>
            <div class="switch-row">
              <span class="switch-label">竞技场</span
              ><n-switch v-model:value="currentSettings.arenaEnable" />
            </div>
            <div class="switch-row">
              <span class="switch-label">开宝箱</span
              ><n-switch v-model:value="currentSettings.openBox" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领取邮件奖励</span
              ><n-switch v-model:value="currentSettings.claimEmail" />
            </div>
            <div class="switch-row">
              <span class="switch-label">黑市购买物品</span
              ><n-switch v-model:value="currentSettings.blackMarketPurchase" />
            </div>
            <div class="switch-row">
              <span class="switch-label">付费招募</span
              ><n-switch v-model:value="currentSettings.payRecruit" />
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button type="primary" @click="saveSettings">保存设置</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Task Template Modal -->
    <n-modal
      v-model:show="showTaskTemplateModal"
      preset="card"
      :title="currentTemplateId ? '编辑任务模板' : '任务模板设置'"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">模板名称</label>
            <n-input
              v-model:value="currentTemplateName"
              placeholder="请输入模板名称"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">竞技场阵容</label>
            <n-select
              v-model:value="currentTemplate.arenaFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">爬塔阵容</label>
            <n-select
              v-model:value="currentTemplate.towerFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS阵容</label>
            <n-select
              v-model:value="currentTemplate.bossFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS次数</label>
            <n-select
              v-model:value="currentTemplate.bossTimes"
              :options="bossTimesOptions"
              size="small"
            />
          </div>
          <div class="setting-switches">
            <div class="switch-row">
              <span class="switch-label">领罐子</span
              ><n-switch v-model:value="currentTemplate.claimBottle" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领挂机</span
              ><n-switch v-model:value="currentTemplate.claimHangUp" />
            </div>
            <div class="switch-row">
              <span class="switch-label">竞技场</span
              ><n-switch v-model:value="currentTemplate.arenaEnable" />
            </div>
            <div class="switch-row">
              <span class="switch-label">开宝箱</span
              ><n-switch v-model:value="currentTemplate.openBox" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领取邮件奖励</span
              ><n-switch v-model:value="currentTemplate.claimEmail" />
            </div>
            <div class="switch-row">
              <span class="switch-label">黑市购买物品</span
              ><n-switch v-model:value="currentTemplate.blackMarketPurchase" />
            </div>
            <div class="switch-row">
              <span class="switch-label">付费招募</span
              ><n-switch v-model:value="currentTemplate.payRecruit" />
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showTaskTemplateModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button @click="saveTaskTemplate" type="primary">保存模板</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Apply Template Modal -->
    <n-modal
      v-model:show="showApplyTemplateModal"
      preset="card"
      title="应用任务模板"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">选择模板</label>
            <n-select
              v-model:value="selectedTemplateId"
              :options="taskTemplates"
              label-field="name"
              value-field="id"
              placeholder="请选择要应用的模板"
              size="small"
              style="width: 100%"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">选择账号</label>

            <!-- 分组快速选择 -->
            <div
              style="
                margin-bottom: 12px;
                border-bottom: 1px solid #eee;
                padding-bottom: 8px;
              "
            >
              <div style="font-size: 12px; color: #86909c; margin-bottom: 8px">
                快速选择分组：
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <n-button
                v-for="group in sortedManageTokenGroups"
                  :key="group.id"
                  size="small"
                  @click="
                    () => {
                      const groupTokenIds = getValidGroupTokenIds(group.id);
                      groupTokenIds.forEach((id) => {
                        if (!selectedTokensForApply.includes(id)) {
                          selectedTokensForApply.push(id);
                        }
                      });
                    }
                  "
                  :style="{
                    borderColor: group.color,
                    color: group.color,
                  }"
                  ghost
                >
                  {{ group.name }}
                </n-button>
                <div
                  v-if="tokenGroups.length === 0"
                  style="font-size: 12px; color: #ccc"
                >
                  暂无分组
                </div>
              </div>
            </div>

            <n-checkbox
              :checked="isAllSelectedForApply"
              :indeterminate="isIndeterminateForApply"
              @update:checked="handleSelectAllForApply"
            >
              全选
            </n-checkbox>
            <n-checkbox-group
              v-model:value="selectedTokensForApply"
              style="margin-top: 8px"
            >
              <n-grid :cols="2" :x-gap="12" :y-gap="8">
                <n-grid-item v-for="token in sortedTokens" :key="token.id">
                  <n-checkbox :value="token.id">{{ token.name }}</n-checkbox>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showApplyTemplateModal = false">取消</n-button>
          <n-button
            @click="applyTemplate"
            type="success"
            :disabled="
              !selectedTemplateId || selectedTokensForApply.length === 0
            "
            >应用模板</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- Template Manager Modal -->
    <n-modal
      v-model:show="showTemplateManagerModal"
      preset="card"
      title="任务模板管理"
      class="task-template-manager-modal"
    >
      <div class="settings-content">
        <div class="template-manager-toolbar">
          <div class="template-manager-buttons">
            <n-button type="primary" @click="openNewTemplateModal"
              >新增模板</n-button
            >
            <n-button
              @click="openApplyTemplateModal"
              type="success"
              >应用模板</n-button
            >
            <n-button
              @click="openAccountTemplateModal"
              type="info"
              >查看账号模板引用</n-button
            >
          </div>
          <n-input
            v-model:value="taskTemplateSearch"
            placeholder="搜索模板"
            clearable
            size="small"
            class="template-manager-search"
          />
        </div>

        <!-- Template List -->
        <div
          class="template-list"
          style="max-height: 400px; overflow-y: auto; margin-bottom: 16px"
        >
          <n-card
            v-for="template in filteredTaskTemplates"
            :key="template.id"
            size="small"
            style="margin-bottom: 12px"
          >
            <div class="template-manager-item">
              <div class="template-manager-item-info">
                <h4 style="margin: 0; margin-bottom: 8px">
                  {{ template.name }}
                </h4>
                <div style="font-size: 12px; color: #86909c">
                  创建时间: {{ new Date(template.createdAt).toLocaleString() }}
                  <span v-if="template.updatedAt"
                    >, 更新时间:
                    {{ new Date(template.updatedAt).toLocaleString() }}</span
                  >
                </div>
              </div>
              <div class="template-manager-item-actions">
                <n-button size="small" @click="openEditTemplateModal(template)"
                  >编辑</n-button
                >
                <n-button
                  size="small"
                  type="error"
                  @click="deleteTaskTemplate(template.id)"
                  >删除</n-button
                >
              </div>
            </div>
          </n-card>
          <div
            v-if="filteredTaskTemplates.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无模板
          </div>
        </div>

        <!-- Actions -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showTemplateManagerModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Account Template References Modal -->
    <n-modal
      v-model:show="showAccountTemplateModal"
      preset="card"
      title="账号模板引用查看"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <div
          class="modal-header-actions"
          style="
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
          "
        >
          <div>
            <span>共 {{ filteredAccountTemplates.length }} 个账号</span>
          </div>
          <div style="display: flex; gap: 8px; align-items: center">
            <label style="font-size: 12px; color: #86909c">按模板筛选:</label>
            <n-select
              v-model:value="selectedTemplateForFilter"
              :options="taskTemplates"
              label-field="name"
              value-field="id"
              placeholder="全部模板"
              size="small"
              @update:value="filterAccountTemplates"
              style="width: 180px"
            />
          </div>
        </div>

        <!-- Account Template List -->
        <div
          class="account-template-list"
          style="max-height: 400px; overflow-y: auto; margin-bottom: 16px"
        >
          <n-card
            v-for="item in filteredAccountTemplates"
            :key="item.tokenId"
            size="small"
            style="margin-bottom: 12px"
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
              "
            >
              <div>
                <h4 style="margin: 0; margin-bottom: 4px">
                  {{ item.tokenName }}
                </h4>
              </div>
              <div>
                <n-tag
                  :type="item.templateId ? 'success' : 'default'"
                  size="small"
                >
                  {{ item.templateName }}
                </n-tag>
              </div>
            </div>
          </n-card>
          <div
            v-if="filteredAccountTemplates.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无账号数据
          </div>
        </div>

        <!-- Actions -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showAccountTemplateModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- 兑换码领取 -->
    <n-modal
      v-model:show="cdkeyModalVisible"
      preset="card"
      title="兑换码领取"
      style="width: 90%; max-width: 560px"
    >
      <div class="settings-content">
        <div class="setting-item" style="display: block">
          <label class="setting-label">兑换码（多个用逗号分隔，支持中英文逗号）</label>
          <n-input
            v-model:value="cdkeyInput"
            type="textarea"
            :rows="5"
            placeholder="例如：5ZNVIP2026,wuzhounian2026"
            style="margin-top: 8px"
          />
          <n-text depth="3" style="font-size: 12px; display: block; margin-top: 6px">
            按顺序逐个兑换，失败（无效/已兑换/过期）会记录在日志中，不影响后续兑换码。
          </n-text>
        </div>
        <div class="modal-actions" style="margin-top: 16px; text-align: right">
          <n-button @click="cdkeyModalVisible = false" style="margin-right: 12px">取消</n-button>
          <n-button type="primary" @click="confirmCdkeyClaim">开始兑换</n-button>
        </div>
      </div>
    </n-modal>

    <!-- 江湖黑市购买 -->
    <n-modal
      v-model:show="blackMarketModalVisible"
      preset="card"
      title="江湖黑市购买"
      style="width: 90%; max-width: 620px"
    >
      <div class="settings-content">
        <div class="setting-item" style="display: block">
          <n-checkbox-group v-model:value="selectedMarketIndexes">
            <div style="display: flex; flex-direction: column; gap: 10px">
              <n-checkbox
                v-for="goods in blackMarketPayGoods"
                :key="goods.index"
                :value="goods.index"
              >
                <span class="market-goods-label">
                  <span class="market-goods-title">{{ goods.title }}</span>
                  <span class="market-goods-detail">
                    <span class="market-goods-price">{{ goods.price }} 金砖</span>
                    <span v-if="goods.rewardText" class="market-goods-reward">
                      {{ goods.rewardText }}
                    </span>
                  </span>
                </span>
              </n-checkbox>
            </div>
          </n-checkbox-group>
        </div>
        <div class="setting-item" style="margin-top: 12px; display: block">
          <label class="setting-label">免费项（自动领取，无需勾选）</label>
          <n-text depth="3" style="font-size: 12px">
            {{ freeAutoClaimText }}
          </n-text>
        </div>
        <div class="modal-actions" style="margin-top: 16px; text-align: right">
          <n-button @click="blackMarketModalVisible = false" style="margin-right: 12px">
            取消
          </n-button>
          <n-button type="primary" @click="confirmBlackMarketPurchase">
            开始购买
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- 黑市清单设置（采购清单） -->
    <n-modal
      v-model:show="purchaseListModalVisible"
      preset="card"
      title="黑市清单设置"
      style="width: 92%; max-width: 640px"
    >
      <div class="settings-content">
        <div class="purchase-list-rows">
          <div
            v-for="item in purchaseListItems"
            :key="item.itemId"
            class="purchase-list-row"
          >
            <n-checkbox v-model:checked="item.enabled" />
            <div class="purchase-list-info">
              <div class="purchase-list-name">{{ item.title }}</div>
              <div class="purchase-list-sub">
                <span class="purchase-list-normal">正常 {{ item.normalDiscount }} 折</span>
                <span v-if="item.hint" class="purchase-list-hint">{{ item.hint }}</span>
              </div>
            </div>
            <div class="purchase-list-stepper">
              <n-input-number
                v-model:value="item.discount"
                :min="1"
                :max="item.normalDiscount"
                :precision="0"
                :show-button="false"
                size="small"
                :disabled="!item.enabled"
                class="purchase-list-discount"
              >
                <template #suffix>折</template>
              </n-input-number>
              <n-button
                class="purchase-list-step-btn"
                size="small"
                :disabled="!item.enabled || Number(item.discount) <= 1"
                @click="adjustDiscount(item, -1)"
              >
                −
              </n-button>
              <n-button
                class="purchase-list-step-btn"
                size="small"
                :disabled="!item.enabled || Number(item.discount) >= item.normalDiscount"
                @click="adjustDiscount(item, 1)"
              >
                +
              </n-button>
            </div>
          </div>
        </div>
        <div class="purchase-list-count">
          <span class="purchase-list-count-label">预计采购总次数</span>
          <n-input-number
            v-model:value="purchaseListCount"
            :min="1"
            :max="15"
            :precision="0"
            size="small"
            style="width: 104px"
          />
          <n-text depth="3" class="purchase-list-count-tip">默认 2</n-text>
        </div>
        <n-text depth="3" style="font-size: 12px; display: block; margin-top: 8px">
          设置会写入每个选中账号的黑市采购清单（服务端保存），之后游戏内「采购清单」即按此条件自动采购。
        </n-text>
        <div class="modal-actions" style="margin-top: 16px; text-align: right">
          <n-button @click="purchaseListModalVisible = false" style="margin-right: 12px">
            取消
          </n-button>
          <n-button type="primary" @click="confirmPurchaseList">确认</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Legacy Gift Modal -->
    <n-modal
      v-model:show="showLegacyGiftModal"
      preset="card"
      title="批量功法残卷赠送"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <!-- 接收者ID输入 -->
          <div class="setting-item">
            <label class="setting-label">接收者ID</label>
            <n-space>
              <n-input-number
                v-model:value="recipientIdInput"
                placeholder="ID"
                :show-button="false"
                @update:value="clearRecipientError"
                style="width: 180px"
              />
              <n-input
                v-model:value="securityPassword"
                placeholder="请输入安全密码"
                type="password"
                @input="clearRecipientError"
                style="width: 180px"
              />
              <n-button
                type="primary"
                @click="queryRecipientInfo"
                :disabled="
                  !recipientIdInput || isQueryingRecipient || !securityPassword
                "
              >
                查询
              </n-button>
            </n-space>
            <n-text
              v-if="recipientIdError"
              type="error"
              style="margin-top: 5px; display: block"
            >
              {{ recipientIdError }}
            </n-text>
          </div>

          <!-- 接收者信息展示 -->
          <div class="setting-item" v-if="recipientInfo">
            <label class="setting-label">接收者信息</label>
            <div class="recipient-info recipient-info--compact">
              <!-- 头像部分 -->
              <div class="avatar-container recipient-avatar">
                <img
                  v-if="recipientInfo.avatarUrl && !avatarLoadError"
                  :src="recipientInfo.avatarUrl"
                  alt="角色头像"
                  class="recipient-avatar__image"
                  @error="handleAvatarError"
                  @load="handleAvatarLoad"
                />
                <!-- 头像加载失败或未设置时的 fallback -->
                <div
                  v-else
                  class="avatar-fallback recipient-avatar__fallback"
                >
                  {{ (recipientInfo.name || "未知角色")[0] || "?" }}
                </div>
                <!-- 加载指示器 -->
                <div
                  v-if="isAvatarLoading"
                  class="avatar-loading"
                  style="
                    position: absolute;
                    top: 0;
                    left: 0;
                    width: 100%;
                    height: 100%;
                    background: rgba(0, 0, 0, 0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 50%;
                  "
                >
                  <div
                    class="loading-spinner"
                    style="
                      width: 30px;
                      height: 30px;
                      border: 3px solid rgba(255, 255, 255, 0.3);
                      border-top: 3px solid white;
                      border-radius: 50%;
                      animation: spin 1s linear infinite;
                    "
                  ></div>
                </div>
              </div>

              <!-- 角色信息部分 -->
              <div class="recipient-summary">
                <div class="recipient-summary__row recipient-summary__primary">
                  <strong>{{ recipientInfo.name || "未知角色" }}</strong>
                  <span>ID：{{ recipientInfo.roleId }}</span>
                </div>
                <div class="recipient-summary__row">
                  <span>服务器：{{ recipientInfo.serverName || "未知" }}</span>
                  <span class="recipient-summary__power">
                    战力：{{ recipientInfo.power }}{{ recipientInfo.powerUnit }}
                  </span>
                </div>
                <div class="recipient-summary__row">
                  <span>军团：{{ recipientInfo.legionName || "无" }}</span>
                  <span>军团ID：{{ recipientInfo.legionId || "无" }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- 赠送数量 -->
          <div class="setting-item">
            <label class="setting-label">赠送数量</label>
            <div class="legacy-gift-quantity-row">
              <n-radio-group v-model:value="giftMode" name="legacy-gift-mode">
                <n-radio-button value="all">所有</n-radio-button>
                <n-radio-button value="specific">指定数量</n-radio-button>
              </n-radio-group>
              <n-input-number
                v-if="giftMode === 'specific'"
                v-model:value="giftQuantityWan"
                class="legacy-gift-quantity-input"
                :min="0.1"
                :max="100"
                :step="0.1"
                :precision="1"
                placeholder="0.1 - 100"
              >
                <template #suffix>万</template>
              </n-input-number>
            </div>
            <n-text depth="3" style="font-size: 12px">
              <template v-if="giftMode === 'specific'">
                指定数量：按填写数量赠送，但不超过每个账号的库存和当前可赠额度；单次最多9999，超过时自动分批。
              </template>
              <template v-else>
                所有：按每个账号的库存和可赠额度赠送；单次最多9999，超过时自动分批。
              </template>
            </n-text>
          </div>
        </div>

        <!-- 操作按钮 -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showLegacyGiftModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button
            type="primary"
            @click="confirmLegacyGift"
            :disabled="!recipientIdInput || !recipientInfo"
          >
            开始赠送
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- Helper Modal (开箱/钓鱼/招募/按积分开箱) -->
    <n-modal
      v-model:show="showHelperModal"
      preset="card"
      :title="helperModalTitle"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item" v-if="helperType === 'box'">
            <label class="setting-label">宝箱类型</label>
            <n-select
              v-model:value="helperSettings.boxType"
              :options="boxTypeOptions"
              size="small"
            />
          </div>
          <div class="setting-item" v-if="helperType === 'fish'">
            <label class="setting-label">鱼竿类型</label>
            <n-select
              v-model:value="helperSettings.fishType"
              :options="fishTypeOptions"
              size="small"
            />
          </div>
          <div class="setting-item" v-if="helperType === 'pointsBox'">
            <label class="setting-label">目标积分</label>
            <n-input-number
              v-model:value="helperSettings.targetPoints"
              :min="1"
              :max="1000000"
              :step="100"
              size="small"
              style="width: 100%"
            />
          </div>
          <n-alert
            v-if="helperType === 'pointsBox'"
            type="info"
            style="margin-bottom: 12px"
          >
            开箱优先级: 木质宝箱(保留200个) → 青铜宝箱 → 黄金宝箱 → 铂金宝箱<br />
            积分: 木质=1分, 青铜=10分, 黄金=20分, 铂金=50分
          </n-alert>
          <div class="setting-item" v-if="helperType !== 'pointsBox'">
            <label class="setting-label">消耗数量（10的倍数）</label>
            <n-input-number
              v-model:value="helperSettings.count"
              :min="10"
              :max="10000"
              :step="10"
              size="small"
            />
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showHelperModal = false" style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="executeHelper">开始执行</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Dream Buy Modal -->
    <n-modal
      v-model:show="showDreamBuyModal"
      preset="card"
      title="梦境商品购买配置"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <n-alert type="info" show-icon style="margin-bottom: 12px">
            请勾选需要购买的商品。只会购买列表中存在的商品。
          </n-alert>

          <div style="display: flex; gap: 12px; margin-bottom: 12px">
            <n-button size="small" type="warning" @click="selectGoldItems">
              一键勾选金币商品
            </n-button>
            <n-button size="small" @click="selectAllItems"> 全选所有 </n-button>
            <n-button size="small" @click="clearAllItems"> 清空选择 </n-button>
          </div>

          <div
            v-for="(merchant, id) in merchantConfig"
            :key="id"
            style="margin-bottom: 16px"
          >
            <div style="font-weight: bold; margin-bottom: 8px">
              {{ merchant.name }}
            </div>
            <n-grid :cols="3" :x-gap="12" :y-gap="8">
              <n-grid-item v-for="(item, index) in merchant.items" :key="index">
                <n-checkbox
                  :value="`${id}-${index}`"
                  :checked="dreamBuyList.includes(`${id}-${index}`)"
                  @update:checked="
                    (checked) => toggleDreamItem(`${id}-${index}`, checked)
                  "
                >
                  {{ item }}
                </n-checkbox>
              </n-grid-item>
            </n-grid>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showDreamBuyModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveDreamBuyConfig"
            >保存配置</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- Tasks List Modal -->
    <n-modal
      v-model:show="showTasksModal"
      preset="card"
      title="定时任务列表"
      style="width: 90%; max-width: 800px"
    >
      <div class="tasks-list" style="max-height: 600px; overflow-y: auto">
        <div
          v-for="task in sortedScheduledTasks"
          :key="task.id"
          class="task-item"
          style="
            margin-bottom: 16px;
            padding: 12px;
            border: 1px solid #e5e7eb;
            border-radius: 8px;
          "
        >
          <div
            style="
              display: flex;
              justify-content: space-between;
              align-items: center;
              margin-bottom: 8px;
            "
          >
            <div style="font-weight: bold">{{ task.name }}</div>
            <n-switch
              v-model:value="task.enabled"
              @update:value="toggleTaskEnabled(task.id, $event)"
            >
            </n-switch>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">运行类型：</span>
            <span>{{
              task.runType === "daily" ? "每天固定时间" : "Cron表达式"
            }}</span>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">运行时间：</span>
            <span>{{
              task.runType === "daily" ? task.runTime : task.cronExpression
            }}</span>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">下次执行：</span>
            <span
              :style="{
                fontWeight: 'bold',
                color: taskCountdowns[task.id]?.isNearExecution
                  ? '#ff4d4f'
                  : '#1677ff',
              }"
            >
              {{
                task.enabled
                  ? taskCountdowns[task.id]?.formatted || "计算中..."
                  : "已禁用"
              }}
            </span>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">选中账号：</span>
            <span>{{ task.selectedTokens.length }} 个</span>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">分批执行：</span>
            <span>
              每批 {{ task.accountBatchSize || defaultTaskForm.accountBatchSize }} 个，间隔
              {{ task.batchIntervalMinutes ?? defaultTaskForm.batchIntervalMinutes }} 分钟
            </span>
          </div>
          <div style="margin-bottom: 8px">
            <span style="color: #6b7280">选中任务：</span>
            <span>{{ task.selectedTasks.length }} 个</span>
          </div>
          <div style="display: flex; gap: 8px">
            <n-button size="tiny" @click="editTask(task)"> 编辑 </n-button>
            <n-button size="tiny" type="error" @click="deleteTask(task.id)">
              删除
            </n-button>
            <n-button
              size="tiny"
              type="info"
              secondary
              :loading="executingTaskIds.includes(task.id)"
              @click="manualExecuteTask(task)"
            >
              立即执行
            </n-button>
          </div>
        </div>
        <div
          v-if="scheduledTasks.length === 0"
          style="text-align: center; padding: 24px; color: #6b7280"
        >
          暂无定时任务
        </div>
      </div>
    </n-modal>

    <!-- Task Modal -->
    <n-modal
      v-model:show="showTaskModal"
      preset="card"
      :title="editingTask ? '编辑定时任务' : '新增定时任务'"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">任务名称</label>
            <n-input
              v-model:value="taskForm.name"
              placeholder="请输入任务名称"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">运行类型</label>
            <n-radio-group
              v-model:value="taskForm.runType"
              @update:value="resetRunType"
            >
              <n-radio value="daily">每天固定时间</n-radio>
              <n-radio value="cron">Cron表达式</n-radio>
            </n-radio-group>
          </div>
          <div class="setting-item" v-if="taskForm.runType === 'daily'">
            <label class="setting-label">运行时间</label>
            <n-time-picker v-model:value="taskForm.runTime" format="HH:mm" />
          </div>
          <div class="setting-item" v-if="taskForm.runType === 'cron'">
            <label class="setting-label">Cron表达式</label>
            <n-input
              v-model:value="taskForm.cronExpression"
              placeholder="请输入Cron表达式"
              @input="parseCronExpression"
            />

            <!-- Cron表达式解析结果 -->
            <div class="cron-parser" v-if="taskForm.cronExpression">
              <div v-if="cronValidation.valid" class="cron-validation success">
                <n-text type="success">✓ {{ cronValidation.message }}</n-text>
              </div>
              <div v-else class="cron-validation error">
                <n-text type="error">✗ {{ cronValidation.message }}</n-text>
              </div>

              <!-- 未来执行时间 -->
              <div
                v-if="cronValidation.valid && cronNextRuns.length > 0"
                class="cron-next-runs"
              >
                <h4>未来5次执行时间：</h4>
                <ul>
                  <li v-for="(run, index) in cronNextRuns" :key="index">
                    {{ run }}
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <div class="setting-item">
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 8px;
              "
            >
              <label class="setting-label">选择账号</label>
              <n-space size="small">
                <n-button size="small" @click="selectAllTokens">
                  全选
                </n-button>
                <n-button size="small" @click="deselectAllTokens">
                  全不选
                </n-button>
              </n-space>
            </div>

            <!-- 分组快速选择 (仅在定时任务中显示) -->
            <div style="margin-bottom: 12px">
              <div
                style="
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                  margin-bottom: 8px;
                "
              >
                <div style="font-size: 12px; color: #86909c">
                  快速选择分组：
                </div>
                <n-button
                  type="primary"
                  size="tiny"
                  text
                  @click="showGroupManageModal = true"
                >
                  管理分组
                </n-button>
              </div>
              <div
                v-if="tokenGroups.length === 0"
                style="font-size: 12px; color: #ccc"
              >
                暂无分组
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <n-button
              v-for="group in sortedManageTokenGroups"
                  :key="group.id"
                  size="small"
                  :type="
                    taskScheduleSelectedGroupIds.includes(group.id)
                      ? 'primary'
                      : 'default'
                  "
                  @click="
                    () => {
                      const index = taskScheduleSelectedGroupIds.indexOf(
                        group.id,
                      );
                      const groupTokenIds = getValidGroupTokenIds(group.id);

                      if (index > -1) {
                        // 取消选择该分组
                        taskScheduleSelectedGroupIds.splice(index, 1);
                        taskForm.selectedTokens =
                          taskForm.selectedTokens.filter(
                            (id) => !groupTokenIds.includes(id),
                          );
                      } else {
                        // 选择该分组
                        taskScheduleSelectedGroupIds.push(group.id);
                        groupTokenIds.forEach((id) => {
                          if (!taskForm.selectedTokens.includes(id)) {
                            taskForm.selectedTokens.push(id);
                          }
                        });
                      }
                    }
                  "
                  :style="{
                    borderColor: group.color,
                  }"
                >
                  {{ group.name }}
                </n-button>
              </div>
            </div>

            <n-checkbox-group v-model:value="taskForm.selectedTokens">
              <n-grid :cols="2" :x-gap="12" :y-gap="8">
                <n-grid-item v-for="token in sortedTokens" :key="token.id">
                  <n-checkbox :value="token.id">{{ token.name }}</n-checkbox>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </div>
          <div class="setting-item scheduled-batch-settings">
            <label class="setting-label">账号分批执行</label>
            <div class="scheduled-batch-fields">
              <div>
                <span>每批账号数量</span>
                <n-input-number
                  v-model:value="taskForm.accountBatchSize"
                  :min="1"
                  :max="1000"
                  :precision="0"
                  size="small"
                />
              </div>
              <div>
                <span>间隔时间（分钟）</span>
                <n-input-number
                  v-model:value="taskForm.batchIntervalMinutes"
                  :min="0"
                  :max="1440"
                  :step="0.5"
                  size="small"
                />
              </div>
            </div>
            <n-text depth="3" style="font-size: 12px">
              每批全部执行结束后再等待；最后一批自动执行剩余账号。
            </n-text>
          </div>
          <div class="setting-item">
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 8px;
              "
            >
              <label class="setting-label">选择任务</label>
              <n-space size="small">
                <n-button size="small" @click="selectAllTasks"> 全选 </n-button>
                <n-button size="small" @click="deselectAllTasks">
                  全不选
                </n-button>
              </n-space>
            </div>

            <n-checkbox-group v-model:value="taskForm.selectedTasks">
              <n-tabs
                type="line"
                animated
                size="small"
                pane-style="padding-top: 12px;"
                default-value="daily"
              >
                <n-tab-pane
                  v-for="group in taskGroupDefinitions"
                  :key="group.name"
                  :name="group.name"
                  :tab="group.label"
                >
                  <n-grid :cols="2" :x-gap="12" :y-gap="8">
                    <n-grid-item
                      v-for="task in groupedAvailableTasks[group.name]"
                      :key="task.value"
                    >
                      <n-checkbox :value="task.value">{{
                        task.label
                      }}</n-checkbox>
                    </n-grid-item>
                  </n-grid>
                </n-tab-pane>

                <n-tab-pane
                  v-if="
                    groupedAvailableTasks['other'] &&
                    groupedAvailableTasks['other'].length > 0
                  "
                  name="other"
                  tab="其他"
                >
                  <n-grid :cols="2" :x-gap="12" :y-gap="8">
                    <n-grid-item
                      v-for="task in groupedAvailableTasks['other']"
                      :key="task.value"
                    >
                      <n-checkbox :value="task.value">{{
                        task.label
                      }}</n-checkbox>
                    </n-grid-item>
                  </n-grid>
                </n-tab-pane>
              </n-tabs>
            </n-checkbox-group>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showTaskModal = false" style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveTask">保存</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Batch Settings Modal -->
    <n-modal
      v-model:show="showBatchSettingsModal"
      preset="card"
      title="任务设置"
      style="width: 90%; max-width: 700px"
    >
      <div class="settings-content">
        <n-grid class="batch-settings-columns" :cols="2" :x-gap="24">
          <!-- 左列：批量操作设置 -->
          <n-grid-item>
            <n-divider title-placement="left" style="margin: 1px 0 8px 0"
              >批量操作设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">开箱数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.boxCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">钓鱼数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.fishCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">招募数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.recruitCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">默认宝箱类型</label>
                <n-select
                  v-model:value="batchSettings.defaultBoxType"
                  :options="boxTypeOptions"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">默认鱼竿类型</label>
                <n-select
                  v-model:value="batchSettings.defaultFishType"
                  :options="fishTypeOptions"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">按积分开箱目标</label>
                <n-input-number
                  v-model:value="batchSettings.targetBoxPoints"
                  :min="1"
                  :max="1000000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">梦境商品购买配置</label>
                <n-button size="small" @click="openDreamBuyModal"
                  >点击配置</n-button
                >
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >智能发车条件设置(0为不限制)</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">保底车辆颜色</label>
                <n-select
                  v-model:value="batchSettings.carMinColor"
                  :options="[
                    { label: '绿·普通', value: 1 },
                    { label: '蓝·稀有', value: 2 },
                    { label: '紫·史诗', value: 3 },
                    { label: '橙·传说', value: 4 },
                    { label: '红·神话', value: 5 },
                    { label: '金·传奇', value: 6 },
                  ]"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">车辆强制刷新保底</label>
                <n-switch
                  v-model:value="batchSettings.useGoldRefreshFallback"
                />
              </div>
            </div>
            <div
              class="settings-grid"
              v-if="batchSettings.useGoldRefreshFallback"
              style="margin-top: 12px"
            >
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">需同时满足所有条件</label>
                <n-switch
                  v-model:value="batchSettings.smartDepartureMatchAll"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">金砖 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureGoldThreshold"
                  :min="0"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">招募令 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureRecruitThreshold"
                  :min="0"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">白玉 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureJadeThreshold"
                  :min="0"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">刷新卷 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureTicketThreshold"
                  :min="0"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >功法赠送设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">接收者ID</label>
                <n-input-number
                  v-model:value="batchSettings.receiverId"
                  placeholder="ID"
                  size="small"
                  style="width: 100px"
                  :show-button="false"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">密码</label>
                <n-input
                  v-model:value="batchSettings.password"
                  type="password"
                  placeholder="密码"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
          </n-grid-item>
          <!-- 右列：延迟与连接设置 -->
          <n-grid-item>
            <n-divider title-placement="left" style="margin: 1px 0 8px 0"
              >延迟设置(ms)</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">命令延迟</label>
                <n-input-number
                  v-model:value="batchSettings.commandDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">任务间延迟</label>
                <n-input-number
                  v-model:value="batchSettings.taskDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">操作延迟</label>
                <n-input-number
                  v-model:value="batchSettings.actionDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">战斗延迟</label>
                <n-input-number
                  v-model:value="batchSettings.battleDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">刷新延迟</label>
                <n-input-number
                  v-model:value="batchSettings.refreshDelay"
                  :min="500"
                  :max="3000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">长延迟</label>
                <n-input-number
                  v-model:value="batchSettings.longDelay"
                  :min="1000"
                  :max="10000"
                  :step="500"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >连接设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">最大并发数</label>
                <n-input-number
                  v-model:value="batchSettings.maxActive"
                  :min="1"
                  :max="20"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">连接超时(ms)</label>
                <n-input-number
                  v-model:value="batchSettings.connectionTimeout"
                  :min="1000"
                  :max="30000"
                  :step="1000"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">重连等待(ms)</label>
                <n-input-number
                  v-model:value="batchSettings.reconnectDelay"
                  :min="100"
                  :max="5000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >系统设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">列表每行数量</label>
                <n-input-number
                  v-model:value="batchSettings.tokenListColumns"
                  :min="1"
                  :max="10"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">最大日志条目</label>
                <n-input-number
                  v-model:value="batchSettings.maxLogEntries"
                  :min="100"
                  :max="5000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">定时刷新页面</label>
                <n-switch v-model:value="batchSettings.enableRefresh" />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
                v-if="batchSettings.enableRefresh"
              >
                <label class="setting-label">刷新间隔(分钟)</label>
                <n-input-number
                  v-model:value="batchSettings.refreshInterval"
                  :min="10"
                  :max="1440"
                  :step="30"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
          </n-grid-item>
        </n-grid>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showBatchSettingsModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveBatchSettings"
            >保存设置</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- War Guess Modal -->
    <n-modal
      v-model:show="showWarGuessModal"
      preset="card"
      title="月赛助威"
      class="war-guess-modal"
      style="width: calc(100% - 24px); max-width: 800px"
    >
      <div class="settings-content">
        <div class="settings-grid" style="display: block">
          <div class="war-guess-toolbar">
            <span class="war-guess-label">拍手器</span>
            <n-input-number
              v-model:value="warGuessCoin"
              placeholder="拍手器"
              :min="1"
              :max="20"
              class="war-guess-count"
            >
            </n-input-number>
            <n-button
              type="primary"
              @click="handleWarGuessCheer"
              :disabled="!selectedWarGuessLegionId || isRunning"
            >
              助威
            </n-button>
            <n-button
              circle
              title="刷新数据"
              aria-label="刷新数据"
              @click="fetchWarGuessRank"
              :loading="warGuessLoading"
            >
              <template #icon>
                <n-icon><Refresh /></n-icon>
              </template>
            </n-button>
          </div>

          <n-data-table
            :columns="warGuessColumns"
            :data="warGuessList"
            :loading="warGuessLoading"
            :row-key="(row) => row.id"
            :checked-row-keys="
              selectedWarGuessLegionId ? [selectedWarGuessLegionId] : []
            "
            @update:checked-row-keys="
              (keys) => (selectedWarGuessLegionId = keys[0])
            "
            :row-props="warGuessRowProps"
            :max-height="400"
            class="war-guess-table"
          />
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showWarGuessModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <EvoTowerHelpModal
      v-model:show="showEvoHelpModal"
      :tokens="evoHelpTokens"
      :submitting="evoHelpSubmitting"
      @submit="handleEvoHelpSubmit"
    />

    <TokenGroupManager v-model:show="showGroupManageModal" />
  </div>
</template>

<script setup>
// Import required dependencies
import TokenGroupManager from "@/components/Common/TokenGroupManager.vue";
import CampPriorityPicker from "@/components/CampPriorityPicker.vue";
import EvoTowerHelpModal from "@/components/EvoTowerHelpModal.vue";
import { createEvoTowerHelpRunner } from "@/utils/batch/evoTowerHelp.js";
import {
  ref,
  computed,
  nextTick,
  reactive,
  watch,
  onMounted,
  onBeforeUnmount,
  h,
} from "vue";
import { useTokenStore, gameTokens, tokenGroups } from "@/stores/tokenStore";
import { $emit } from "@/stores/events/index.ts";
import { DailyTaskRunner } from "@/utils/dailyTaskRunner";
import { accountTaskQueue } from "@/utils/batch/accountTaskQueue.js";
import { createTaskExecutionController } from "@/utils/batch/taskExecution.js";
import { preloadQuestions } from "@/utils/studyQuestionsFromJSON.js";
import { useMessage } from "naive-ui";
import { Refresh, Settings } from "@vicons/ionicons5";
import {
  createAccountBatches,
  getBatchIntervalMs,
} from "@/utils/batch/scheduledTaskBatches.js";

// Import batch task modules
import {
  BLACK_MARKET_CATALOG,
  BLACK_MARKET_PURCHASE_ITEMS,
  BLACK_MARKET_PURCHASE_DEFAULT_COUNT,
} from "@/utils/batch/tasksItem";
import {
  // Constants
  boxTypeOptions,
  fishTypeOptions,
  formationOptions,
  bossTimesOptions,
  availableTasks,
  CarresearchItem,
  FISH_TARGET,
  ARENA_TARGET,
  taskColumns,
  defaultSettings,
  defaultBatchSettings,
  defaultTemplate,
  defaultTaskForm,
  defaultHelperSettings,
  // Cron utilities
  validateCronField,
  validateCronExpression,
  parseCronField,
  calculateNextRuns,
  calculateNextExecutionTime,
  formatTimeDifference,
  matchesCronExpression,
  // Connection manager
  createConnectionManager,
  getActivityStatus,
  getTodayStartSec,
  isTodayAvailable,
  calculateMonthProgress,
  pickArenaTargetId,
  isArenaActivityOpenAt,
  isCarActivityOpenAt,
  isDreamActivityOpenAt,
  isVaultActivityOpenAt,
  isWeirdTowerActivityOpenAt,
  isWeirdTowerMergeAvailableAt,
  // Log utilities
  createLogManager,
  addTaskSaveLog,
  // Car utilities
  normalizeCars,
  gradeLabel,
  isBigPrize,
  countRacingRefreshTickets,
  shouldSendCar,
  canClaim,
  // Task factories
  createTasksHangUp,
  createTasksBottle,
  createTasksTower,
  createTasksCar,
  createTasksItem,
  createTasksDungeon,
  createTasksArena,
  createTasksStore,
  createTasksLegacy,
  createTasksFootball,
  createTasksPKRoom,
  createTasksNightmare,
  createTasksApexGuess,
  createTasksApexVote,
  createTasksSummerAllStarVote,
  createTasksCamp,
  createTasksPet,
  PET_QUALITY_OPTIONS,
  CAMP_DIFFICULTY_OPTIONS,
  CAMP_REGION_OPTIONS,
  CAMP_IDENTITY_OPTIONS,
  CAMP_DIMENSION_OPTIONS,
  CAMP_PINNED_DIMENSION,
  DEFAULT_CAMP_ATTACK_SETTINGS,
  normalizePriorityList,
  normalizeDimensionOrder,
  extractCampAccountMeta,
  groupCampAccounts,
  isClubWarChallengeTime,
  runCampAttackForAccount,
  runCampAirdropAttackForAccount,
  runCampReputationAndTasks,
} from "@/utils/batch";

import { merchantConfig, goldItemsConfig } from "@/utils/dreamConstants";

// Initialize token store, message service, and task runner
const tokenStore = useTokenStore();
const message = useMessage();
const weirdTowerMaxClimb = ref(10);
const petMaxQuality = ref(Number(localStorage.getItem("petMaxQuality")) || 5);
watch(petMaxQuality, (value) => localStorage.setItem("petMaxQuality", String(value)));
const savedPetFirstRedSettings = localStorage.getItem("petFirstRedSettings");
const petFirstRedSettings = reactive({
  maxQuenchesPerCycle: 10,
  maxQuenchItemUse: 500,
  ...(savedPetFirstRedSettings ? JSON.parse(savedPetFirstRedSettings) : {}),
});
watch(
  petFirstRedSettings,
  (value) => localStorage.setItem("petFirstRedSettings", JSON.stringify(value)),
  { deep: true },
);
const activeBatchFunctionTab = ref("daily");
const batchFunctionTabs = [
  { value: "daily", label: "日常" },
  { value: "weekly", label: "周常" },
  { value: "monthly", label: "月度" },
  { value: "dungeon", label: "副本" },
  { value: "resourceUse", label: "资源使用" },
  { value: "resourceClaim", label: "资源领取" },
  { value: "pet", label: "宠物" },
  { value: "camp", label: "营地" },
];

const savedCampAttackSettings = (() => {
  try {
    return JSON.parse(localStorage.getItem("campAttackSettings") || "null");
  } catch {
    return null;
  }
})();
const campAttackSettings = reactive({
  ...DEFAULT_CAMP_ATTACK_SETTINGS,
  ...(savedCampAttackSettings || {}),
});
// 旧版设置迁移：区域优先级曾保存成字符串（如 "321"），难度曾是单选 targetDifficulty
if (
  savedCampAttackSettings &&
  !Array.isArray(savedCampAttackSettings.difficultyPriority) &&
  savedCampAttackSettings.targetDifficulty
) {
  campAttackSettings.difficultyPriority = [Number(savedCampAttackSettings.targetDifficulty)];
}
campAttackSettings.regionPriority = normalizePriorityList(
  campAttackSettings.regionPriority,
  [1, 2, 3],
  [...DEFAULT_CAMP_ATTACK_SETTINGS.regionPriority],
);
campAttackSettings.identityPriority = normalizePriorityList(
  campAttackSettings.identityPriority,
  [1, 2, 3],
  [...DEFAULT_CAMP_ATTACK_SETTINGS.identityPriority],
);
campAttackSettings.difficultyPriority = normalizePriorityList(
  campAttackSettings.difficultyPriority,
  [1, 2, 3],
  [...DEFAULT_CAMP_ATTACK_SETTINGS.difficultyPriority],
);
campAttackSettings.dimensionOrder = normalizeDimensionOrder(
  campAttackSettings.dimensionOrder,
);
delete campAttackSettings.targetDifficulty;
delete campAttackSettings.sparringCount;
delete campAttackSettings.winRateThreshold;
// 攻打次数不再可配（只受每日 10 次上限与今日已用次数限制），清掉历史设置
delete campAttackSettings.maxAttacks;
// 默认设置统一（维度先后顺序 = 区域 > 敌方战力；身份/难度默认只筛选范围）。
// 老版本存过别的默认值，首次加载新版本时强制重置一次，之后以用户自己的调整为准。
if (localStorage.getItem("campAttackDefaultVersion") !== "1") {
  campAttackSettings.regionPriority = [...DEFAULT_CAMP_ATTACK_SETTINGS.regionPriority];
  campAttackSettings.identityPriority = [...DEFAULT_CAMP_ATTACK_SETTINGS.identityPriority];
  campAttackSettings.difficultyPriority = [...DEFAULT_CAMP_ATTACK_SETTINGS.difficultyPriority];
  campAttackSettings.dimensionOrder = [...DEFAULT_CAMP_ATTACK_SETTINGS.dimensionOrder];
  campAttackSettings.consecutiveFailLimit = DEFAULT_CAMP_ATTACK_SETTINGS.consecutiveFailLimit;
  localStorage.setItem("campAttackDefaultVersion", "1");
}
// 维度是否参与排序：从「维度先后顺序」里移除后，该维度只用于筛选范围
const campDimensionActive = (key) => campAttackSettings.dimensionOrder.includes(key);
// 实际生效的排序顺序（自证用，避免界面标签与实际数组不一致时看不出来）
const campDimensionText = computed(() =>
  (campAttackSettings.dimensionOrder || [])
    .map((key) => CAMP_DIMENSION_OPTIONS.find((option) => option.value === key)?.label || key)
    .join(" > "),
);
watch(
  campAttackSettings,
  (value) => localStorage.setItem("campAttackSettings", JSON.stringify(value)),
  { deep: true },
);

// 排序配置（从localStorage读取，与TokenImport共享）
const savedSortConfig = localStorage.getItem("tokenSortConfig");
const sortConfig = ref(
  savedSortConfig
    ? JSON.parse(savedSortConfig)
    : {
        field: "createdAt", // 排序字段：name, server, createdAt, lastUsed
        direction: "asc", // 排序方向：asc, desc
      },
);

// 计算属性 - 从gameData中获取塔相关信息
const evoTowerInfo = computed(() => {
  const data = tokenStore.gameData?.evoTowerInfo || null;
  return data;
});

const weirdTowerData = computed(() => {
  return evoTowerInfo.value?.evoTower || null;
});

const currentTowerId = computed(() => {
  return weirdTowerData.value?.towerId || 0;
});

const towerEnergy = computed(() => {
  return weirdTowerData.value?.energy || 0;
});

// 排序后的游戏角色Token列表
const sortedTokens = computed(() => {
  return [...tokenStore.gameTokens].sort((tokenA, tokenB) => {
    let valueA, valueB;

    // 根据排序字段获取比较值
    switch (sortConfig.value.field) {
      case "name":
        valueA = tokenA.name?.toLowerCase() || "";
        valueB = tokenB.name?.toLowerCase() || "";
        break;
      case "server":
        valueA = tokenA.server?.toLowerCase() || "";
        valueB = tokenB.server?.toLowerCase() || "";
        break;
      case "createdAt":
        valueA = new Date(tokenA.createdAt || 0).getTime();
        valueB = new Date(tokenB.createdAt || 0).getTime();
        break;
      case "lastUsed":
        valueA = new Date(tokenA.lastUsed || 0).getTime();
        valueB = new Date(tokenB.lastUsed || 0).getTime();
        break;
      default:
        valueA = tokenA.name?.toLowerCase() || "";
        valueB = tokenB.name?.toLowerCase() || "";
    }

    // 根据排序方向比较值
    if (valueA < valueB) {
      return sortConfig.value.direction === "asc" ? -1 : 1;
    }
    if (valueA > valueB) {
      return sortConfig.value.direction === "asc" ? 1 : -1;
    }
    return 0;
  });
});

// 切换排序
const toggleSort = (field) => {
  if (sortConfig.value.field === field) {
    // 如果点击的是当前排序字段，则切换排序方向
    sortConfig.value.direction =
      sortConfig.value.direction === "asc" ? "desc" : "asc";
  } else {
    // 如果点击的是新的排序字段，则默认升序
    sortConfig.value.field = field;
    sortConfig.value.direction = "asc";
  }

  // 保存排序设置到localStorage
  localStorage.setItem("tokenSortConfig", JSON.stringify(sortConfig.value));
};

// 获取排序图标
const getSortIcon = (field) => {
  if (sortConfig.value.field !== field) return null;
  return sortConfig.value.direction === "asc" ? "↑" : "↓";
};

const tokens = computed(() => tokenStore.gameTokens);
const activityClock = ref(Date.now());
let activityClockInterval = null;
const refreshActivityClock = () => {
  activityClock.value = Date.now();
};
const isCarActivityOpen = computed(() =>
  isCarActivityOpenAt(activityClock.value),
);
const ismengjingActivityOpen = computed(() =>
  isDreamActivityOpenAt(activityClock.value),
);
const isbaokuActivityOpen = computed(() =>
  isVaultActivityOpenAt(activityClock.value),
);
const isarenaActivityOpen = computed(() =>
  isArenaActivityOpenAt(activityClock.value),
);
const isWeirdTowerActivityOpen = computed(() =>
  isWeirdTowerActivityOpenAt(activityClock.value),
);
const isWeirdTowerMergeAvailable = computed(() =>
  isWeirdTowerMergeAvailableAt(activityClock.value),
);

// 获取本月第四个周日的日期
const getFourthSundayOfMonth = () => {
  const now = new Date(activityClock.value);
  const year = now.getFullYear();
  const month = now.getMonth();

  // 当月第一天
  const firstDay = new Date(year, month, 1);
  const dayOfWeek = firstDay.getDay(); // 0-6

  // 计算第一个周日的日期 (1号是周日则为1，否则为 1 + 7 - dayOfWeek)
  let firstSundayDate = 1 + ((7 - dayOfWeek) % 7);

  // 仅针对2026年3月进行特殊处理
  if (year === 2026 && month === 2 && dayOfWeek === 0) {
    firstSundayDate = 8;
  }

  // 第四个周日 = 第一个周日 + 21天
  return new Date(year, month, firstSundayDate + 21);
};

const isWarGuessActivityOpen = computed(() => {
  const now = new Date(activityClock.value);

  // 手动修正：2026年3月1日开放
  if (
    now.getFullYear() === 2026 &&
    now.getMonth() === 2 &&
    now.getDate() === 1
  ) {
    const hour = now.getHours();
    const minute = now.getMinutes();
    if (hour < 19 || (hour === 19 && minute <= 55)) return true;
  }

  const fourthSunday = getFourthSundayOfMonth();

  // 检查是否是今天
  if (now.getDate() !== fourthSunday.getDate()) return false;

  // 检查时间 00:00 - 19:55
  const hour = now.getHours();
  const minute = now.getMinutes();
  if (hour > 19 || (hour === 19 && minute > 55)) return false;

  return true;
});

const warGuessActivityTip = computed(() => {
  if (isWarGuessActivityOpen.value) return "";

  const fourthSunday = getFourthSundayOfMonth();
  const month = fourthSunday.getMonth() + 1;
  const date = fourthSunday.getDate();
  return `月赛助威仅在每月第四个周日 (${month}月${date}日) 00:00-19:55 开放`;
});

const selectedTokens = ref([]);
const tokenStatus = ref({}); // { tokenId: 'waiting' | 'running' | 'completed' | 'failed' }
const isRunning = ref(false);
const shouldStop = ref(false);

// =====================
// Token分组管理状态
// =====================
const showGroupManageModal = ref(false);
const showGroupSelectModal = ref(false);
const selectedGroups = ref([]); // 选中的分组ID列表
const taskScheduleSelectedGroupIds = ref([]); // 定时任务中通过分组按钮选中的分组ID列表
const sortedManageTokenGroups = computed(() =>
  tokenGroups.value
    .map((group, index) => ({
      group,
      index,
      sortOrder:
        Number.isInteger(group.sortOrder) && group.sortOrder >= 1
          ? group.sortOrder
          : index + 1,
    }))
    .sort((itemA, itemB) => itemA.sortOrder - itemB.sortOrder || itemA.index - itemB.index)
    .map((item) => item.group),
);

// ======================
// War Guess Feature
// ======================
const showWarGuessModal = ref(false);
const warGuessList = ref([]);
const warGuessLoading = ref(false);
const warGuessCoin = ref(20);
const selectedWarGuessLegionId = ref(null);
const currentGuessCount = ref(0);

const formatPower = (power) => {
  if (!power) return "0";
  if (power >= 100000000) {
    return (power / 100000000).toFixed(2) + "亿";
  }
  if (power >= 10000) {
    return (power / 10000).toFixed(2) + "万";
  }
  return power.toString();
};

const warGuessColumns = [
  {
    type: "selection",
    multiple: false,
    width: 36,
  },
  {
    title: "俱乐部",
    key: "name",
    render(row) {
      return h(
        "div",
        {
          style: {
            display: "flex",
            alignItems: "center",
            gap: "6px",
            minWidth: "0",
          },
        },
        [
          h("img", {
            src: row.logo,
            style: {
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              flexShrink: "0",
              objectFit: "cover",
            },
          }),
          h("div", { style: { minWidth: "0" } }, [
            h(
              "div",
              {
                style: {
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontWeight: "500",
                },
              },
              row.name || "未命名俱乐部",
            ),
            h(
              "div",
              {
                style: {
                  color: "#888",
                  fontSize: "11px",
                  whiteSpace: "nowrap",
                },
              },
              `${row.serverId ?? "-"}服 · 红${row.quenchNum ?? 0} · 已助威${row.guessNum ?? 0}`,
            ),
          ]),
        ],
      );
    },
    width: 132,
  },
  {
    title: "战力",
    key: "power",
    render(row) {
      return formatPower(row.power);
    },
    width: 78,
  },
  {
    title: "总热度",
    key: "totalNum",
    render(row) {
      return formatPower(row.totalNum || 0);
    },
    width: 78,
  },
];

const warGuessRowProps = (row) => {
  return {
    style: "cursor: pointer",
    onClick: () => {
      selectedWarGuessLegionId.value = row.id;
    },
  };
};

const openWarGuessModal = () => {
  showWarGuessModal.value = true;
  // Reset selection
  selectedWarGuessLegionId.value = null;
  warGuessList.value = [];

  // Auto fetch if tokens selected
  if (selectedTokens.value.length > 0) {
    fetchWarGuessRank();
  }
};

const fetchWarGuessRank = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择一个账号用于获取月赛助威数据");
    return;
  }

  const tokenId = selectedTokens.value[0];
  const token = tokens.value.find((t) => t.id === tokenId);

  warGuessLoading.value = true;
  try {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在使用 ${token.name} 获取月赛助威数据...`,
      type: "info",
    });

    // Ensure connection
    const status = tokenStore.getWebSocketStatus(tokenId);
    if (status !== "connected") {
      tokenStore.createWebSocketConnection(tokenId, token.token, token.wsUrl);
      await new Promise((r) => setTimeout(r, 2000)); // Wait for connection
    }

    // Fetch rank
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "warguess_getrank",
      { bfId: "" },
      5000,
    );

    if (res && res.list) {
      let list = [];
      if (Array.isArray(res.list)) {
        list = res.list;
      } else {
        list = Object.values(res.list);
      }

      // Sort by totalNum desc
      warGuessList.value = list
        .sort((a, b) => (b.totalNum || 0) - (a.totalNum || 0))
        .slice(0, 20);
    } else {
      message.warning("获取月赛助威数据为空");
    }
  } catch (error) {
    console.error("Fetch rank error:", error);
    message.error("获取月赛助威数据失败: " + error.message);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `获取月赛助威数据失败: ${error.message}`,
      type: "error",
    });
  } finally {
    warGuessLoading.value = false;
  }
};

const handleWarGuessCheer = async () => {
  if (!selectedWarGuessLegionId.value) {
    message.warning("请先选择一个俱乐部");
    return;
  }
  // Close modal
  showWarGuessModal.value = false;
  // Call the batch function
  await batchWarGuessCheer(selectedWarGuessLegionId.value, warGuessCoin.value);
};

// Settings Modal State
const showSettingsModal = ref(false);
const currentSettingsTokenId = ref(null);
const currentSettingsTokenName = ref("");
const currentSettings = reactive({
  arenaFormation: 1,
  towerFormation: 1,
  bossFormation: 1,
  bossTimes: 2,
  claimBottle: true,
  payRecruit: true,
  openBox: true,
  arenaEnable: true,
  claimHangUp: true,
  claimEmail: true,
  blackMarketPurchase: true,
});

// Task Template State
const showTaskTemplateModal = ref(false);
const showApplyTemplateModal = ref(false);
const showTemplateManagerModal = ref(false);
const showAccountTemplateModal = ref(false);
const taskTemplates = ref([]);
const selectedTemplateId = ref(null);
const selectedTokensForApply = ref([]);
const currentTemplateName = ref("");
const currentTemplateId = ref(null); // 用于编辑现有模板
const taskTemplateSearch = ref("");
const currentTemplate = reactive({
  arenaFormation: 1,
  towerFormation: 1,
  bossFormation: 1,
  bossTimes: 2,
  claimBottle: true,
  payRecruit: true,
  openBox: true,
  arenaEnable: true,
  claimHangUp: true,
  claimEmail: true,
  blackMarketPurchase: true,
});

// Account Template References
const accountTemplateReferences = ref([]);
const filteredAccountTemplates = ref([]);
const selectedTemplateForFilter = ref(null);

// Computed for Apply Template
const isAllSelectedForApply = computed(() => {
  return (
    selectedTokensForApply.value.length === sortedTokens.value.length &&
    sortedTokens.value.length > 0
  );
});

const isIndeterminateForApply = computed(() => {
  return (
    selectedTokensForApply.value.length > 0 &&
    selectedTokensForApply.value.length < sortedTokens.value.length
  );
});

// Computed for Template Manager
const filteredTaskTemplates = computed(() => {
  const keyword = taskTemplateSearch.value.trim().toLowerCase();
  if (!keyword) return taskTemplates.value;
  return taskTemplates.value.filter((template) =>
    String(template.name || "")
      .toLowerCase()
      .includes(keyword),
  );
});

// Helper Modal State
const showHelperModal = ref(false);
const helperType = ref("box"); // 'box' | 'fish' | 'recruit'
const helperSettings = reactive({
  boxType: 2001,
  fishType: 1,
  count: 100,
  targetPoints: 1000,
  investCount: 2,
});

const helperModalTitle = computed(() => {
  const titles = {
    box: "批量开宝箱",
    fish: "批量钓鱼",
    recruit: "批量招募",
    pointsBox: "按积分开箱",
  };
  return titles[helperType.value] || "批量助手";
});

// Batch Settings State
const showBatchSettingsModal = ref(false);

const defaultDreamPurchaseList = [];
for (const merchantId in goldItemsConfig) {
  goldItemsConfig[merchantId].forEach((index) => {
    defaultDreamPurchaseList.push(`${merchantId}-${index}`);
  });
}

const batchSettings = reactive({
  dreamPurchaseList: defaultDreamPurchaseList,
  boxCount: 100,
  fishCount: 100,
  recruitCount: 100,
  defaultBoxType: 2001,
  defaultFishType: 1,
  targetBoxPoints: 1000,
  receiverId: "",
  password: "",
  tokenListColumns: 2,
  useGoldRefreshFallback: false,
  // 延迟配置（毫秒）
  commandDelay: 500, // 命令间延迟
  taskDelay: 500, // 任务间延迟
  actionDelay: 300, // 一般操作延迟（开箱、钓鱼、招募等）
  battleDelay: 500, // 战斗延迟（宝库、竞技场等）
  refreshDelay: 1000, // 刷新延迟（发车刷新等）
  longDelay: 3000, // 长延迟（功法赠送等）
  // 其他配置
  maxActive: 2,
  carMinColor: 4,
  connectionTimeout: 10000,
  reconnectDelay: 1000,
  maxLogEntries: 1000,
  // 页面刷新配置
  enableRefresh: false,
  refreshInterval: 360, // 分钟
  smartDepartureGoldThreshold: 0,
  smartDepartureRecruitThreshold: 0,
  smartDepartureJadeThreshold: 0,
  smartDepartureTicketThreshold: 0,
  smartDepartureMatchAll: false,
});

// Load batch settings from localStorage
const loadBatchSettings = () => {
  try {
    const saved = localStorage.getItem("batchSettings");
    if (saved) {
      const parsed = JSON.parse(saved);
      Object.assign(batchSettings, parsed);
    }
  } catch (error) {
    console.error("Failed to load batch settings:", error);
  }
};

// Save batch settings to localStorage
const saveBatchSettings = () => {
  try {
    localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
    message.success("定时批量任务设置已保存");
    showBatchSettingsModal.value = false;
  } catch (error) {
    console.error("Failed to save batch settings:", error);
    message.error("保存设置失败");
  }
};

// Open batch settings modal
const openBatchSettings = () => {
  loadBatchSettings();
  showBatchSettingsModal.value = true;
};

// Load settings on component mount
loadBatchSettings();

// ======================
// Legacy Gift Feature
// ======================

// Legacy Gift Modal State
const showLegacyGiftModal = ref(false);
const recipientIdInput = ref("");
const recipientIdError = ref("");
const recipientInfo = ref(null);
const isQueryingRecipient = ref(false);
const giftMode = ref("all");

// 兑换码领取
const cdkeyModalVisible = ref(false);
const cdkeyInput = ref("");
const confirmCdkeyClaim = async () => {
  // 支持中英文逗号，逐项去空格、去空项、去重（保序）
  const codes = cdkeyInput.value
    .split(/[,，]/)
    .map((code) => code.trim())
    .filter(Boolean)
    .filter((code, index, list) => list.indexOf(code) === index);
  if (!codes.length) {
    message.warning("请先输入兑换码");
    return;
  }
  cdkeyModalVisible.value = false;
  await batchClaimCdkey(codes);
};

// 江湖黑市购买（商品目录写死在 BLACK_MARKET_CATALOG，同期所有账号一致）
const blackMarketModalVisible = ref(false);
const blackMarketGoods = ref(
  BLACK_MARKET_CATALOG.map((g) => ({ ...g, claimed: false })),
);
const goldShopInfo = ref(null);
const marketActId = ref(9);
const goldShopActId = ref(5);
const selectedMarketIndexes = ref([]);

// 勾选区写死列出全部 9 个付费商品（游戏内未上架的也可手动勾选，服务器会拒绝已下架项）
const blackMarketPayGoods = computed(() =>
  blackMarketGoods.value.filter((g) => Number(g.price) > 0),
);
// 自动领取的免费项说明
const freeAutoClaimText = computed(() => {
  const parts = blackMarketGoods.value
    .filter((g) => Number(g.price) === 0)
    .map((g) => `江湖黑市·${g.title}${g.rewardText ? `（${g.rewardText}）` : ""}`);
  parts.push(
    `金砖商店·金砖回馈（${goldShopInfo.value?.rewardText || "金砖×200"}）`,
  );
  return parts.join("、");
});

const openBlackMarketModal = () => {
  blackMarketModalVisible.value = true;
  // 商品目录写死，不校验账号是否买过（有些号买过、有些没买过）；
  // 买过的项提交后服务器会拒绝，日志里按「跳过」记录。
  blackMarketGoods.value = BLACK_MARKET_CATALOG.map((g) => ({ ...g, claimed: false }));
  goldShopInfo.value = null;
  marketActId.value = 9;
  goldShopActId.value = 5;
  // 默认勾选截图那 6 项中的付费 5 项（黑市福利免费，自动领取）
  selectedMarketIndexes.value = blackMarketGoods.value
    .filter((g) => Number(g.price) > 0 && g.inShop !== false)
    .map((g) => g.index);
};

const confirmBlackMarketPurchase = async () => {
  if (!selectedMarketIndexes.value.length) {
    message.warning("请先勾选要购买的商品");
    return;
  }
  blackMarketModalVisible.value = false;
  await batchBlackMarketPurchase({
    marketIndexes: selectedMarketIndexes.value,
    marketGoods: blackMarketGoods.value,
    goldShopInfo: goldShopInfo.value,
    marketActId: marketActId.value,
    goldShopActId: goldShopActId.value,
  });
};

// 黑市清单设置（游戏内「采购清单」，协议 store_setpurchase）
const purchaseListModalVisible = ref(false);
const purchaseListItems = ref([]);
const purchaseListCount = ref(BLACK_MARKET_PURCHASE_DEFAULT_COUNT);

/**
 * 折扣加减（自建步进按钮）
 * 不直接用 InputNumber 的增减按钮：它在 mousedown 时会 activate 输入框，
 * 移动端会导致输入法弹出挡住弹窗。这里用普通按钮改值，输入框不获焦。
 */
const adjustDiscount = (item, delta) => {
  if (!item || !item.enabled) return;
  const max = Number(item.normalDiscount) || 10;
  const current = Number(item.discount) || 0;
  const next = Math.min(max, Math.max(1, Math.round(current) + delta));
  item.discount = next;
};

const openPurchaseListModal = () => {
  // 每次打开都重置为固定默认值（与账号无关，各账号清单一致）
  purchaseListItems.value = BLACK_MARKET_PURCHASE_ITEMS.map((item) => ({
    ...item,
    enabled: true,
    discount: item.defaultDiscount,
  }));
  purchaseListCount.value = BLACK_MARKET_PURCHASE_DEFAULT_COUNT;
  purchaseListModalVisible.value = true;
};

const confirmPurchaseList = async () => {
  const items = purchaseListItems.value
    .filter((item) => item.enabled)
    .map((item) => ({ itemId: item.itemId, discount: Number(item.discount) }));
  if (!items.length) {
    message.warning("请至少勾选一项采购商品");
    return;
  }
  const count = Math.min(
    15,
    Math.max(1, Math.round(Number(purchaseListCount.value) || BLACK_MARKET_PURCHASE_DEFAULT_COUNT)),
  );
  purchaseListModalVisible.value = false;
  await batchSetBlackMarketPurchaseList({ items, purchaseCnt: count });
};
const giftQuantityWan = ref(1);
const securityPassword = ref(""); // 安全密码
// 头像加载状态
const isAvatarLoading = ref(false);
const avatarLoadError = ref(false);

// ======================
// Scheduled Tasks Feature
// ======================

// Scheduled Tasks State Management
const scheduledTasks = ref([]); // List of all scheduled tasks
const sortedScheduledTasks = computed(() =>
  [...scheduledTasks.value].sort((left, right) =>
    String(left?.name || "").localeCompare(String(right?.name || ""), "zh-CN", {
      numeric: false,
      sensitivity: "base",
    }),
  ),
);
const showTaskModal = ref(false); // Control the visibility of the add/edit task modal
const showTasksModal = ref(false); // Control the visibility of the tasks list modal
const editingTask = ref(null); // Currently editing task
const taskForm = reactive({
  name: "", // Task name
  runType: "daily", // 'daily' or 'cron'
  runTime: null, // Daily run time (HH:mm format)
  cronExpression: "", // Cron expression for complex scheduling
  selectedTokens: [], // Selected token IDs
  selectedTasks: [], // Selected task function names
  enabled: true, // Whether the task is enabled
});

// 任务分组定义
const taskGroupDefinitions = [
  {
    name: "daily",
    label: "日常",
    tasks: [
      "startBatch",
      "claimHangUpRewards",
      "batchAddHangUpTime",
      "resetBottles",
      "batchlingguanzi",
      "batchclubsign",
      "batchStudy",
      "batcharenafight",
      "batchSmartSendCar",
      "batchDirectSendCar",
      "batchClaimCars",
      "store_purchase",
      "collection_claimfreereward",
      "activity_claimweeklyfree",
      "batchGenieSweep",
    ],
  },
  {
    name: "dungeon",
    label: "副本",
    tasks: [
      "climbTower",
      "batchmengjing",
      "skinChallenge",
      "anniversaryWish",
      "anniversaryTasks",
      "batchClaimPeachTasks",
      "batchBuyDreamItems",
      "batchMatchAppointment",
      "batchApexGuess",
      "batchApexVoteTasks",
      "batchSummerAllStarVote",
    ],
  },
  {
    name: "pet",
    label: "宠物",
    tasks: ["batchPetMerge", "batchPetAtlas", "batchPetFirstRed"],
  },
  {
    name: "weirdTower",
    label: "怪异塔",
    tasks: ["climbWeirdTower", "batchWeirdTowerItemMerge"],
  },
  {
    name: "resource",
    label: "资源",
    tasks: [
      "batchOpenBox",
      "batchOpenBoxByPoints",
      "batchClaimBoxPointReward",
      "batchFish",
      "batchRecruit",
      "batchActInvest",
      "batchHeroUpgrade",
      "batchFishSpiritUpgrade",
      "batchBookUpgrade",
      "batchClaimStarRewards",
      "batchClaimNightmareCompass",
      "batchClaimNightmareGiftPack",
      "batchMarkMailRead",
      "batchDeleteReadMails",
      "batchClaimCdkey",
      "batchBlackMarketPurchase",
      "legion_storebuygoods",
      "legionStoreBuySkinCoins",
    ],
  },
  {
    name: "legacy",
    label: "功法",
    tasks: ["batchLegacyClaim", "batchLegacyGiftSendEnhanced"],
  },
  {
    name: "monthly",
    label: "月度",
    tasks: ["batchTopUpFish", "batchTopUpArena"],
  },
];

// 计算属性，根据 taskGroupDefinitions 将 availableTasks 分组
const groupedAvailableTasks = computed(() => {
  const groups = {};
  taskGroupDefinitions.forEach((group) => {
    groups[group.name] = availableTasks.filter((task) =>
      group.tasks.includes(task.value),
    );
  });

  // 处理未分组的任务
  const groupedTaskValues = taskGroupDefinitions.flatMap((g) => g.tasks);
  const otherTasks = availableTasks.filter(
    (task) => !groupedTaskValues.includes(task.value),
  );
  if (otherTasks.length > 0) {
    groups["other"] = otherTasks;
  }

  return groups;
});

// Cron表达式解析相关变量
const cronValidation = ref({ valid: true, message: "" });
const cronNextRuns = ref([]);

// 注: availableTasks, CarresearchItem, taskColumns 已从 @/utils/batch 导入

// ======================
// Scheduled Tasks Storage
// ======================

// Track executing tasks for UI loading state
const executingTaskIds = ref([]);

// Manual execute task
const manualExecuteTask = async (task) => {
  if (executingTaskIds.value.includes(task.id)) return;

  // Reset stop flag if not running, to allow manual execution
  if (!isRunning.value && shouldStop.value) {
    shouldStop.value = false;
  }

  executingTaskIds.value.push(task.id);
  try {
    message.info(`开始执行任务: ${task.name}`);
    await executeScheduledTask(task);
    message.success(`任务 ${task.name} 执行完成`);
  } catch (e) {
    console.error(`执行任务 ${task.name} 失败:`, e);
    message.error(`任务 ${task.name} 执行失败`);
  } finally {
    executingTaskIds.value = executingTaskIds.value.filter(
      (id) => id !== task.id,
    );
  }
};

// Load scheduled tasks from localStorage
const loadScheduledTasks = () => {
  try {
    const saved = localStorage.getItem("scheduledTasks");

    if (saved) {
      const parsed = JSON.parse(saved);

      // Ensure we have an array
      scheduledTasks.value = Array.isArray(parsed)
        ? parsed.map((task) => ({
            ...defaultTaskForm,
            ...task,
            selectedTokens: Array.isArray(task.selectedTokens)
              ? task.selectedTokens
              : [],
            selectedTasks: Array.isArray(task.selectedTasks)
              ? task.selectedTasks
              : [],
          }))
        : [];
    } else {
      scheduledTasks.value = [];
    }
  } catch (error) {
    console.error("Failed to load scheduled tasks:", error);
    scheduledTasks.value = [];
  }
};

// Save scheduled tasks to localStorage
const saveScheduledTasks = () => {
  try {
    const dataToSave = JSON.stringify(scheduledTasks.value);

    localStorage.setItem("scheduledTasks", dataToSave);
    // Verify save was successful
    const saved = localStorage.getItem("scheduledTasks");
  } catch (error) {
    console.error("Failed to save scheduled tasks:", error);
  }
};

// Open task modal for adding new task
const openTaskModal = () => {
  editingTask.value = null;
  Object.assign(taskForm, {
    name: "",
    runType: "daily",
    runTime: undefined,
    cronExpression: "",
    selectedTokens: [],
    selectedTasks: [],
    accountBatchSize: defaultTaskForm.accountBatchSize,
    batchIntervalMinutes: defaultTaskForm.batchIntervalMinutes,
    enabled: true,
  });
  taskScheduleSelectedGroupIds.value = [];
  showTaskModal.value = true;
};

// Edit existing task
const editTask = (task) => {
  editingTask.value = task;
  const taskData = { ...task };
  if (
    task.runType === "daily" &&
    task.runTime &&
    typeof task.runTime === "string"
  ) {
    const [hours, minutes] = task.runTime.split(":").map(Number);
    const now = new Date();
    taskData.runTime = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      hours,
      minutes,
    );
  }
  Object.assign(taskForm, defaultTaskForm, taskData);
  taskScheduleSelectedGroupIds.value = [];
  showTaskModal.value = true;
};

// 注: validateCronExpression 已从 @/utils/batch 导入

// Parse cron expression and calculate next execution times
const parseCronExpression = (expression) => {
  // Validate the expression first
  const validation = validateCronExpression(expression);
  cronValidation.value = validation;

  if (!validation.valid) {
    cronNextRuns.value = [];
    return;
  }

  // Parse the expression and calculate next runs
  const cronParts = expression.split(" ").filter(Boolean);
  const [minuteField, hourField, dayOfMonthField, monthField, dayOfWeekField] =
    cronParts;

  // Calculate next 5 execution times
  const nextRuns = calculateNextRuns(
    minuteField,
    hourField,
    dayOfMonthField,
    monthField,
    dayOfWeekField,
    5,
  );
  cronNextRuns.value = nextRuns;
};

// 注: calculateNextRuns 已从 @/utils/batch 导入

// Save task (create or update)
const saveTask = () => {
  if (!taskForm.name) {
    message.warning("请输入任务名称");
    return;
  }

  if (taskForm.runType === "daily" && !taskForm.runTime) {
    message.warning("请选择运行时间");
    return;
  }

  if (taskForm.runType === "cron") {
    if (!taskForm.cronExpression) {
      message.warning("请输入Cron表达式");
      return;
    }

    // Validate cron expression
    const validation = validateCronExpression(taskForm.cronExpression);
    if (!validation.valid) {
      message.warning(validation.message);
      return;
    }
  }

  if (taskForm.selectedTokens.length === 0) {
    message.warning("请选择至少一个账号");
    return;
  }

  if (taskForm.selectedTasks.length === 0) {
    message.warning("请选择至少一个任务");
    return;
  }

  if (
    !Number.isInteger(Number(taskForm.accountBatchSize)) ||
    Number(taskForm.accountBatchSize) < 1
  ) {
    message.warning("每批账号数量必须是大于 0 的整数");
    return;
  }

  if (
    !Number.isFinite(Number(taskForm.batchIntervalMinutes)) ||
    Number(taskForm.batchIntervalMinutes) < 0
  ) {
    message.warning("间隔时间不能小于 0");
    return;
  }

  // Format runTime as string for storage
  let formattedRunTime = null;
  if (taskForm.runType === "daily" && taskForm.runTime) {
    const time = new Date(taskForm.runTime);
    formattedRunTime = time.toLocaleTimeString("zh-CN", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const taskData = {
    id: editingTask.value?.id || "task_" + Date.now(),
    name: taskForm.name,
    runType: taskForm.runType,
    runTime: formattedRunTime,
    cronExpression: taskForm.runType === "cron" ? taskForm.cronExpression : "",
    selectedTokens: [...taskForm.selectedTokens],
    selectedTasks: [...taskForm.selectedTasks],
    accountBatchSize: Number(taskForm.accountBatchSize),
    batchIntervalMinutes: Number(taskForm.batchIntervalMinutes),
    enabled: taskForm.enabled,
  };

  let isNew = !editingTask.value;

  if (editingTask.value) {
    // Update existing task
    const index = scheduledTasks.value.findIndex(
      (t) => t.id === editingTask.value.id,
    );
    if (index !== -1) {
      scheduledTasks.value[index] = taskData;
    }
  } else {
    // Add new task
    scheduledTasks.value.push(taskData);
  }

  saveScheduledTasks();

  // Add log entry for task save
  addTaskSaveLog(taskData, isNew, addLog);

  showTaskModal.value = false;
  message.success("定时任务已保存");
};

// Delete task
const deleteTask = (taskId) => {
  const task = scheduledTasks.value.find((t) => t.id === taskId);
  if (task) {
    scheduledTasks.value = scheduledTasks.value.filter((t) => t.id !== taskId);
    saveScheduledTasks();
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务 ${task.name} 已删除 ===`,
      type: "info",
    });
    message.success("定时任务已删除");
  }
};

// Toggle task enabled state
const toggleTaskEnabled = (taskId, enabled) => {
  const task = scheduledTasks.value.find((t) => t.id === taskId);
  if (task) {
    task.enabled = enabled;
    saveScheduledTasks();
    message.success(`定时任务已${enabled ? "启用" : "禁用"}`);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务 ${task.name} 已${enabled ? "启用" : "禁用"} ===`,
      type: "info",
    });
  }
};

// 注: addTaskSaveLog 已从 @/utils/batch 导入，调用时需传入 addLog

// Reset run type related fields
const resetRunType = () => {
  if (taskForm.runType === "daily") {
    taskForm.cronExpression = "";
  } else {
    taskForm.runTime = undefined;
  }
};

// Select all tokens
const selectAllTokens = () => {
  taskForm.selectedTokens = tokens.value.map((token) => token.id);
};

// Deselect all tokens
const deselectAllTokens = () => {
  taskForm.selectedTokens = [];
};

// Select all tasks
const selectAllTasks = () => {
  taskForm.selectedTasks = availableTasks.map((task) => task.value);
};

// Deselect all tasks
const deselectAllTasks = () => {
  taskForm.selectedTasks = [];
};

// ======================
// Import/Export Config
// ======================

// Export all tokens and scheduled tasks configuration
const exportConfig = () => {
  try {
    // Get all valid token IDs
    const validTokenIds = new Set(tokens.value.map((t) => t.id));

    // Filter scheduled tasks: remove invalid token IDs from selectedTokens
    const filteredScheduledTasks = scheduledTasks.value
      .map((task) => ({
        ...task,
        selectedTokens:
          task.selectedTokens?.filter((tokenId) =>
            validTokenIds.has(tokenId),
          ) || [],
      }))
      .filter((task) => task.selectedTokens.length > 0); // Remove tasks with no valid tokens

    // Gather token settings
    const tokenSettings = [];
    tokens.value.forEach((token) => {
      const settings = localStorage.getItem(`daily-settings:${token.id}`);
      if (settings) {
        try {
          tokenSettings.push({
            tokenId: token.id,
            settings: JSON.parse(settings),
          });
        } catch (e) {
          console.warn(`Failed to parse settings for token ${token.id}`, e);
        }
      }
    });

    const exportData = {
      version: "1.1",
      exportTime: new Date().toISOString(),
      tokens: tokens.value.map((t) => ({
        id: t.id,
        name: t.name,
        token: t.token,
        server: t.server,
        wsUrl: t.wsUrl,
        remark: t.remark,
        importMethod: t.importMethod,
        sourceUrl: t.sourceUrl,
        upgradedToPermanent: true,
        upgradedAt: t.upgradedAt,
        updatedAt: t.updatedAt,
      })),
      scheduledTasks: filteredScheduledTasks,
      batchSettings: {
        boxCount: batchSettings.boxCount,
        fishCount: batchSettings.fishCount,
        recruitCount: batchSettings.recruitCount,
        defaultBoxType: batchSettings.defaultBoxType,
        defaultFishType: batchSettings.defaultFishType,
        carMinColor: batchSettings.carMinColor,
        commandDelay: batchSettings.commandDelay,
        taskDelay: batchSettings.taskDelay,
        actionDelay: batchSettings.actionDelay,
        battleDelay: batchSettings.battleDelay,
        refreshDelay: batchSettings.refreshDelay,
        longDelay: batchSettings.longDelay,
        maxActive: batchSettings.maxActive,
        tokenListColumns: batchSettings.tokenListColumns,
        useGoldRefreshFallback: batchSettings.useGoldRefreshFallback,
        smartDepartureGoldThreshold: batchSettings.smartDepartureGoldThreshold,
        smartDepartureRecruitThreshold:
          batchSettings.smartDepartureRecruitThreshold,
        smartDepartureJadeThreshold: batchSettings.smartDepartureJadeThreshold,
        smartDepartureTicketThreshold:
          batchSettings.smartDepartureTicketThreshold,
        smartDepartureMatchAll: batchSettings.smartDepartureMatchAll,
      },
      tokenSettings: tokenSettings,
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `xyzw_config_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    message.success(
      `导出成功: ${exportData.tokens.length} 个账号, ${exportData.scheduledTasks.length} 个定时任务`,
    );
  } catch (error) {
    console.error("Export failed:", error);
    message.error("导出失败: " + error.message);
  }
};

// Import tokens and scheduled tasks configuration
const importConfig = async ({ file }) => {
  try {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const importData = JSON.parse(e.target.result);

        // Validate structure
        if (
          !importData.version ||
          !importData.tokens ||
          !importData.scheduledTasks
        ) {
          message.error("无效的配置文件格式");
          return;
        }

        let importedTokens = 0;
        let importedTasks = 0;

        // Import tokens
        if (Array.isArray(importData.tokens)) {
          importData.tokens.forEach((token) => {
            // Check if token already exists
            const exists = gameTokens.value.some(
              (t) => t.token === token.token || t.id === token.id,
            );
            if (!exists && token.token) {
              // Add new token directly to gameTokens (useLocalStorage)
              gameTokens.value.push({
                id:
                  token.id ||
                  "token_" + Date.now() + Math.random().toString(36).slice(2),
                name: token.name || "",
                token: token.token,
                server: token.server || "",
                wsUrl: token.wsUrl || null,
                remark: token.remark || "",
                importMethod: "import",
                sourceUrl: token.sourceUrl || null,
                upgradedToPermanent: true,
                upgradedAt: token.upgradedAt || null,
                updatedAt: token.updatedAt || new Date().toISOString(),
                createdAt: new Date().toISOString(),
                lastUsed: new Date().toISOString(),
              });
              importedTokens++;
            }
          });
        }

        // Import scheduled tasks
        if (Array.isArray(importData.scheduledTasks)) {
          importData.scheduledTasks.forEach((task) => {
            // Check if task already exists
            const exists = scheduledTasks.value.some((t) => t.id === task.id);
            if (!exists && task.id) {
              scheduledTasks.value.push(task);
              importedTasks++;
            }
          });
          saveScheduledTasks();
        }

        // Import batch settings if provided
        if (importData.batchSettings) {
          Object.assign(batchSettings, importData.batchSettings);
          saveBatchSettings();
        }

        // Import token settings
        if (Array.isArray(importData.tokenSettings)) {
          importData.tokenSettings.forEach((item) => {
            if (item.tokenId && item.settings) {
              localStorage.setItem(
                `daily-settings:${item.tokenId}`,
                JSON.stringify(item.settings),
              );
            }
          });
        }

        message.success(
          `导入成功: ${importedTokens} 个新账号, ${importedTasks} 个新定时任务`,
        );
      } catch (parseError) {
        console.error("Parse error:", parseError);
        message.error("解析配置文件失败");
      }
    };
    reader.readAsText(file.file);
  } catch (error) {
    console.error("Import failed:", error);
    message.error("导入失败: " + error.message);
  }
};

// ======================
// Scheduled Tasks Countdown
// ======================

// 注: parseCronField, calculateNextExecutionTime, formatTimeDifference 已从 @/utils/batch 导入

// Task countdowns ref
const taskCountdowns = ref({});
const nextExecutionTimes = ref({});

// Update countdowns for all tasks
const updateCountdowns = () => {
  const now = Date.now();

  scheduledTasks.value.forEach((task) => {
    if (!task.enabled) {
      // Clear countdown for disabled tasks
      delete taskCountdowns.value[task.id];
      return;
    }

    if (
      !nextExecutionTimes.value[task.id] ||
      nextExecutionTimes.value[task.id] <= now
    ) {
      // Calculate next execution time if not set or passed
      nextExecutionTimes.value[task.id] = calculateNextExecutionTime(task);
    }

    if (nextExecutionTimes.value[task.id]) {
      const timeDiff = nextExecutionTimes.value[task.id] - now;
      taskCountdowns.value[task.id] = {
        remainingTime: Math.max(0, timeDiff),
        formatted: formatTimeDifference(Math.max(0, timeDiff)),
        isNearExecution: timeDiff < 5 * 60 * 1000, // Less than 5 minutes
      };
    }
  });
};

// 计算最短倒计时任务
const shortestCountdownTask = computed(() => {
  if (scheduledTasks.value.length === 0) return null;

  let shortestTask = null;
  let shortestTime = Infinity;

  // 遍历所有任务，找到倒计时最短的任务
  scheduledTasks.value.forEach((task) => {
    if (!task.enabled) return;

    const countdown = taskCountdowns.value[task.id];
    if (countdown && countdown.remainingTime < shortestTime) {
      shortestTime = countdown.remainingTime;
      shortestTask = {
        task,
        countdown,
      };
    }
  });

  return shortestTask;
});

// Start countdown interval
let countdownInterval = null;

const startCountdown = () => {
  // Clear any existing interval
  if (countdownInterval) {
    clearInterval(countdownInterval);
  }

  // Update countdowns immediately
  updateCountdowns();

  // Update countdowns every second
  countdownInterval = setInterval(updateCountdowns, 1000);
};

// ======================
// Scheduled Tasks Scheduler
// ======================

// Initialize scheduled tasks from localStorage
loadScheduledTasks();

// Watch for changes to scheduledTasks for debugging
watch(
  scheduledTasks,
  (newVal) => {
    // Reset countdowns when tasks change
    nextExecutionTimes.value = {};
    taskCountdowns.value = {};
    updateCountdowns();
  },
  { deep: true },
);

// 修复TimePicker的"Invalid time value"错误：确保runTime的初始值不是null
watch(
  () => showTaskModal.value,
  (isVisible) => {
    if (isVisible && !taskForm.runTime) {
      // 当模态框显示且runTime为null时，将其设置为undefined
      taskForm.runTime = undefined;
    }
  },
);

// Task scheduler variables - moved to component level scope
const intervalId = ref(null);
let lastTaskExecution = null;
let healthCheckInterval = null;
const pageLoadTime = Date.now();

// Health check for the scheduler
const healthCheck = () => {
  // If interval is not running, restart it
  if (!intervalId.value) {
    console.error(
      `[${new Date().toISOString()}] Task scheduler interval is not running, restarting...`,
    );
    startScheduler();
  }

  // 运行状态由实际执行上下文维护，长任务不能被计时器强行标为空闲。

  // Check for page refresh
  if (batchSettings.enableRefresh && batchSettings.refreshInterval > 0) {
    const elapsedMinutes = (Date.now() - pageLoadTime) / 1000 / 60;
    if (elapsedMinutes >= batchSettings.refreshInterval) {
      if (!isRunning.value) {
        console.log(
          `[${new Date().toISOString()}] Refreshing page as scheduled (Interval: ${batchSettings.refreshInterval}m, Elapsed: ${elapsedMinutes.toFixed(1)}m)`,
        );
        window.location.reload();
      } else {
        console.log(
          `[${new Date().toISOString()}] Scheduled refresh postponed due to running task`,
        );
      }
    }
  }
};

// Start the scheduler
const startScheduler = () => {
  // Clear any existing interval first
  if (intervalId.value) {
    clearInterval(intervalId.value);
  }

  // Check every 10 seconds instead of 60 seconds for more timely task execution
  intervalId.value = setInterval(() => {
    try {
      const now = new Date();
      activityClock.value = now.getTime();
      const currentTime = now.toLocaleTimeString("zh-CN", {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });

      // Don't skip all tasks if isRunning is true, just skip individual task execution if already running
      const tasksToRun = scheduledTasks.value.filter((task) => task.enabled);

      if (tasksToRun.length === 0) {
        return;
      }

      tasksToRun.forEach((task) => {
        let shouldRun = false;
        let reason = "";

        if (task.runType === "daily") {
          // Check if current time matches the scheduled time
          const taskTime = task.runTime;
          const nowTime = now.toLocaleTimeString("zh-CN", {
            hour12: false,
            hour: "2-digit",
            minute: "2-digit",
          });
          shouldRun = nowTime === taskTime;
          reason = `currentTime=${nowTime}, taskTime=${taskTime}, match=${shouldRun}`;
        } else if (task.runType === "cron") {
          // Improved cron expression parsing using shared utility
          try {
            shouldRun = matchesCronExpression(task.cronExpression, now);
          } catch (error) {
            console.error(
              `[${new Date().toISOString()}] Error parsing cron expression ${task.cronExpression}:`,
              error,
            );
            addLog({
              time: currentTime,
              message: `=== 解析定时任务 ${task.name} 的Cron表达式失败: ${error.message} ===`,
              type: "error",
            });
            return;
          }
        }

        if (shouldRun) {
          // Check if the task was already executed in the last minute to avoid duplicate execution
          const taskExecutionKey = `${task.id}_${now.getDate()}_${now.getHours()}_${now.getMinutes()}`;
          const lastExecutionKey = localStorage.getItem(
            `lastTaskExecution_${task.id}`,
          );

          if (lastExecutionKey !== taskExecutionKey) {
            // Update last execution time
            localStorage.setItem(
              `lastTaskExecution_${task.id}`,
              taskExecutionKey,
            );

            // Execute the task
            lastTaskExecution = Date.now();
            executeScheduledTask(task);
          } else {
            // Only log once per minute to avoid spamming logs
            // But since we check every 10s, this might log multiple times if we don't track logged state
            // For now, we can skip logging "already executed" to keep logs clean
          }
        }
      });
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] Error in task scheduler:`,
        error,
      );
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 定时任务调度服务发生错误: ${error.message} ===`,
        type: "error",
      });
    }
  }, 10000); // Check every 10 seconds
};

// Token刷新等待处理函数
const handleTokenRefreshWaiting = (data) => {
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `Token刷新限流等待中，预计等待 ${data.waitSeconds} 秒（队列: ${data.queueSize}）`,
    type: "warning",
  });
};

// Debug: Log initial state when component mounts
onMounted(() => {
  refreshActivityClock();
  activityClockInterval = setInterval(refreshActivityClock, 30 * 1000);
  document.addEventListener("visibilitychange", refreshActivityClock);
  // Start the task scheduler after all functions are initialized
  scheduleTaskExecution();
  // Start countdown timer
  startCountdown();
  loadTaskTemplates();
  // 监听Token刷新等待事件
  $emit.on("token:refresh:waiting", handleTokenRefreshWaiting);
});

// Cleanup countdown interval on unmount
onBeforeUnmount(() => {
  if (activityClockInterval) {
    clearInterval(activityClockInterval);
    activityClockInterval = null;
  }
  document.removeEventListener("visibilitychange", refreshActivityClock);

  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }

  // 移除Token刷新等待事件监听
  $emit.off("token:refresh:waiting", handleTokenRefreshWaiting);

  // Cleanup task scheduler intervals
  if (intervalId.value) {
    clearInterval(intervalId.value);
    intervalId.value = null;
    addLog({
      time: new Date().toLocaleTimeString(),
      message: "=== 定时任务调度服务已停止 ===",
      type: "info",
    });
  }

  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
    healthCheckInterval = null;
  }
});

// Task scheduler - ensure it runs properly
const scheduleTaskExecution = () => {
  // Log the start of the scheduler
  addLog({
    time: new Date().toLocaleTimeString(),
    message: "=== 定时任务调度服务已启动 ===",
    type: "info",
  });

  // Start the scheduler
  startScheduler();

  // Health check every 5 minutes instead of 1 hour for more frequent safety checks
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
  }
  healthCheckInterval = setInterval(healthCheck, 5 * 60 * 1000);

  // Initial health check
  healthCheck();
};

// Verify task dependencies - 只验证基础依赖，WebSocket连接由具体任务函数处理
const verifyTaskDependencies = async (task) => {
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始验证定时任务 ${task.name} 的依赖 ===`,
    type: "info",
  });

  // Verify localStorage is available
  try {
    localStorage.setItem("test", "test");
    localStorage.removeItem("test");
    addLog({
      time: new Date().toLocaleTimeString(),
      message: "✅ localStorage可用",
      type: "info",
    });
  } catch (error) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `❌ localStorage不可用: ${error.message}`,
      type: "error",
    });
    return false;
  }

  // Verify token store is available
  if (!tokenStore || !tokenStore.gameTokens) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: "❌ Token存储不可用",
      type: "error",
    });
    return false;
  }

  // Verify task functions exist
  for (const taskName of task.selectedTasks) {
    const resolvedTaskName =
      {
        batchUseItems: "batchWeirdTowerItemMerge",
        batchMergeItems: "batchWeirdTowerItemMerge",
      }[taskName] || taskName;
    const taskFunction = batchTaskRegistry[resolvedTaskName];
    if (typeof taskFunction !== "function") {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `❌ 任务函数不存在: ${taskName}`,
        type: "error",
      });
      return false;
    }
  }

  // 直接使用所有选中的token，WebSocket连接由具体任务函数内部管理
  // ensureConnection函数会自动处理并行连接和连接池管理
  const connectedTokens = task.selectedTokens.map((tokenId) => {
    const tokenName =
      tokenStore.gameTokens.find((t) => t.id === tokenId)?.name || tokenId;
    return { id: tokenId, name: tokenName };
  });

  // Log connection status
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `✅ 将使用 ${connectedTokens.length} 个账号执行任务`,
    type: "info",
  });

  // Store connected tokens for execution
  task.connectedTokens = connectedTokens.map((t) => t.id);

  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 定时任务 ${task.name} 的依赖验证通过，将执行 ${connectedTokens.length} 个账号 ===`,
    type: "success",
  });
  return true;
};

// Execute a scheduled task with dependency verification
const executeScheduledTask = async (task) => {
  task = JSON.parse(JSON.stringify(task));
  const execution = createExecution();
  refreshActivityClock();
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始执行定时任务: ${task.name} ===`,
    type: "info",
  });

  try {
    // Verify dependencies before executing task
    const dependenciesValid = await verifyTaskDependencies(task);
    if (!dependenciesValid) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 定时任务 ${task.name} 依赖验证失败，取消执行 ===`,
        type: "error",
      });
      return;
    }

    // Filter out tokens that don't exist in current tokens.value
    const availableTokens = (
      task.connectedTokens || task.selectedTokens
    ).filter((tokenId) => {
      return tokens.value.some((t) => t.id === tokenId);
    });

    const missingTokens = (task.connectedTokens || task.selectedTokens).filter(
      (tokenId) => {
        return !tokens.value.some((t) => t.id === tokenId);
      },
    );

    if (missingTokens.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `⚠️  跳过不存在的Token: ${missingTokens.join(", ")}`,
        type: "warning",
      });
    }

    if (availableTokens.length === 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 定时任务 ${task.name} 没有可用的Token，取消执行 ===`,
        type: "error",
      });
      return;
    }

    const accountBatches = createAccountBatches(
      availableTokens,
      task.accountBatchSize ?? defaultTaskForm.accountBatchSize,
    );
    const batchIntervalMs = getBatchIntervalMs(
      task.batchIntervalMinutes ?? defaultTaskForm.batchIntervalMinutes,
    );

    for (let batchIndex = 0; batchIndex < accountBatches.length; batchIndex++) {
      if (execution.cancelled) break;

      const currentBatch = accountBatches[batchIndex];
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `定时任务 ${task.name}：执行第 ${batchIndex + 1}/${accountBatches.length} 批，共 ${currentBatch.length} 个账号`,
        type: "info",
      });

      // 同一批内沿用原有执行方式；下一批必须等待本批全部结束。
      const taskPromises = task.selectedTasks.map(async (taskName) => {
      if (execution.cancelled) return;

      if (
        ["batchbaoku45", "batchbaoku13"].includes(taskName) &&
        !isVaultActivityOpenAt(Date.now())
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在宝库开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        ["batchmengjing", "batchBuyDreamItems"].includes(taskName) &&
        !isDreamActivityOpenAt(Date.now())
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在梦境开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        ["batchSmartSendCar", "batchDirectSendCar", "batchClaimCars"].includes(taskName) &&
        !isCarActivityOpenAt(Date.now())
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在发车开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        ["batchTopUpArena", "batcharenafight"].includes(taskName) &&
        !isArenaActivityOpenAt(Date.now())
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在竞技场开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        taskName === "climbWeirdTower" &&
        !isWeirdTowerActivityOpen.value
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在怪异塔开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        [
          "batchWeirdTowerItemMerge",
          "batchUseItems",
          "batchMergeItems",
        ].includes(taskName) &&
        !isWeirdTowerMergeAvailable.value
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在怪异塔合成开放时间)`,
          type: "warning",
        });
        return;
      }

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `执行任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName}`,
        type: "info",
      });

      // Call the task function dynamically
      const resolvedTaskName =
        {
          batchUseItems: "batchWeirdTowerItemMerge",
          batchMergeItems: "batchWeirdTowerItemMerge",
        }[taskName] || taskName;
      const taskFunction = batchTaskRegistry[resolvedTaskName];
      if (typeof taskFunction === "function") {
        // For batch operations, pass isScheduledTask = true
        // 具体的batch任务函数内部会使用ensureConnection管理并行连接
        if (
          [
            "batchOpenBox",
            "batchOpenBoxByPoints",
            "batchFish",
            "batchRecruit",
            "batchLegacyGiftSendEnhanced",
          ].includes(taskName)
        ) {
          await taskFunction.runFor(currentBatch, [true], execution);
        } else {
          await taskFunction.runFor(currentBatch, [], execution);
        }
      } else {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `任务函数不存在: ${taskName}`,
          type: "error",
        });
      }
      });

      await Promise.all(taskPromises);

      const hasNextBatch = batchIndex < accountBatches.length - 1;
      if (hasNextBatch && !execution.cancelled && batchIntervalMs > 0) {
        const intervalMinutes =
          task.batchIntervalMinutes ?? defaultTaskForm.batchIntervalMinutes;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `第 ${batchIndex + 1} 批执行完成，等待 ${intervalMinutes} 分钟后执行下一批`,
          type: "info",
        });
        const nextBatchAt = Date.now() + batchIntervalMs;
        while (!execution.cancelled && Date.now() < nextBatchAt) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(500, nextBatchAt - Date.now())));
        }
      }
    }

    addLog({
      time: new Date().toLocaleTimeString(),
      message: execution.cancelled
        ? `=== 定时任务已停止: ${task.name} ===`
        : `=== 定时任务 ${task.name} 执行结束，失败账号任务数: ${execution.failed} ===`,
      type: execution.cancelled || execution.failed ? "warning" : "success",
    });
  } catch (error) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务执行失败: ${error.message} ===`,
      type: "error",
    });
    console.error(
      `[${new Date().toISOString()}] Error executing scheduled task ${task.name}:`,
      error,
    );
  } finally {
    finishExecution(execution);
  }
};

// 注: boxTypeOptions, fishTypeOptions 已从 @/utils/batch 导入

const openHelperModal = (type) => {
  helperType.value = type;
  showHelperModal.value = true;
};

// 批量功法残卷赠送相关方法
const clearRecipientError = () => {
  recipientIdError.value = "";
};

const validateRecipientId = (value) => {
  if (!value || value === "") {
    return true; // 允许为空，由按钮禁用控制
  }
  if (!Number.isInteger(Number(value)) || Number(value) <= 0) {
    recipientIdError.value = "请输入有效的数字ID";
    return false;
  }
  return true;
};

// 头像处理方法
const handleAvatarLoad = () => {
  isAvatarLoading.value = false;
  avatarLoadError.value = false;
};

const handleAvatarError = () => {
  isAvatarLoading.value = false;
  avatarLoadError.value = true;
};

const resetAvatarState = () => {
  isAvatarLoading.value = true;
  avatarLoadError.value = false;
};

const queryRecipientInfo = async () => {
  // 1. 输入验证
  if (!recipientIdInput.value || recipientIdInput.value === "") {
    recipientIdError.value = "请输入接收者ID";
    return;
  }

  const recipientId = Number(recipientIdInput.value);
  if (!Number.isInteger(recipientId) || recipientId <= 0) {
    recipientIdError.value = "请输入有效的数字ID";
    return;
  }

  // 2. 检查选中账号
  if (selectedTokens.value.length === 0) {
    recipientIdError.value = "请先选择要操作的角色";
    return;
  }

  // 3. 初始化状态
  isQueryingRecipient.value = true;
  recipientIdError.value = "";
  recipientInfo.value = null;
  // 重置头像状态
  resetAvatarState();

  const firstTokenId = selectedTokens.value[0];
  const token = tokens.value.find((t) => t.id === firstTokenId);

  // 记录开始查询
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询接收者信息: 使用账号 ${token.name} (ID: ${firstTokenId}) ===`,
    type: "info",
  });

  await accountTaskQueue.run(firstTokenId, async () => {
    try {
      // 确保WebSocket连接
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `正在建立WebSocket连接...`,
        type: "info",
      });

      // 使用现有的ensureConnection函数，它已经包含了重连机制
      await ensureConnection(firstTokenId);

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `WebSocket连接成功`,
        type: "success",
      });

      // 发送查询命令
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `正在发送查询命令，接收者ID: ${recipientId}`,
        type: "info",
      });

      // 延长超时时间到10秒，确保有足够时间处理
      const resp = await tokenStore.sendMessageWithPromise(
        firstTokenId,
        "rank_getroleinfo",
        {
          bottleType: 0,
          includeBottleTeam: false,
          isSearch: false,
          roleId: recipientId,
        },
        10000,
      );

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `查询命令发送成功，正在处理响应...`,
        type: "info",
      });

      // 处理查询结果
      console.log("rank_getroleinfo 响应结果:", resp);

      // 兼容不同的响应结构
      const roleData = resp?.role || resp?.roleInfo;

      if (roleData) {
        // 构建完整的角色信息，移除等级和VIP字段
        recipientInfo.value = {
          roleId: roleData.roleId || roleData.role?.roleId,
          name: roleData.name || roleData.role?.name,
          // 添加头像URL
          avatarUrl:
            resp?.roleInfo?.headImg ||
            roleData?.headImg ||
            roleData?.role?.headImg ||
            "",
          // 战力转换为亿为单位
          power: (function (p) {
            const billion = 100000000;
            return (p / billion).toFixed(2);
          })(roleData.power || roleData.role?.power || 0),
          powerUnit: "亿",
          // 扩展更多角色信息
          serverName: roleData.serverName || roleData.role?.serverName || "",
          legionName: resp?.legionInfo?.name || "",
          legionId: resp?.legionInfo?.id || 0,
        };

        // 格式化角色名，处理特殊字符
        const displayName = recipientInfo.value.name || "未知角色";

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 查询成功: 找到角色 ${displayName} (ID: ${recipientInfo.value.roleId})，战力: ${recipientInfo.value.power}${recipientInfo.value.powerUnit} ===`,
          type: "success",
        });

        message.success("查询成功");
      } else {
        const errorMsg = "未找到该角色信息";
        recipientIdError.value = errorMsg;

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 查询失败: ${errorMsg} ===`,
          type: "error",
        });

        message.error(errorMsg);
      }
    } catch (error) {
      // 详细的错误处理
      console.error("查询接收者信息失败:", error);

      let errorMsg = "查询失败";
      let logType = "error";

      // 根据错误类型提供更友好的错误信息
      if (error.message.includes("连接失败")) {
        errorMsg = "WebSocket连接失败，请检查网络或账号状态";
      } else if (
        error.message.includes("timeout") ||
        error.message.includes("超时")
      ) {
        errorMsg = "查询超时，请稍后重试";
        logType = "warning";
      } else if (error.message.includes("200160")) {
        errorMsg = "功法系统未开启";
      } else {
        errorMsg = `查询失败: ${error.message}`;
      }

      recipientIdError.value = errorMsg;

      // 记录错误日志
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== ${errorMsg} ===`,
        type: logType,
      });

      // 显示用户友好的错误提示
      message.error(errorMsg);
    } finally {
      isQueryingRecipient.value = false;
      tokenStore.closeWebSocketConnection(firstTokenId);
      releaseConnectionSlot();

      // 记录查询完成
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 查询操作完成 ===`,
        type: "info",
      });
    }
  });
};

const confirmLegacyGift = async () => {
  if (!recipientIdInput.value || !recipientInfo.value) {
    message.error("请先查询并确认接收者信息");
    return;
  }

  if (!securityPassword.value) {
    message.error("请输入安全密码");
    return;
  }

  // 任务函数在第一个异步请求前会同步读取密码与接收者配置；先启动任务，
  // 随即关闭弹窗，避免整批执行期间赠送窗口一直遮挡页面。
  const executionPromise = batchLegacyGiftSendEnhanced();
  showLegacyGiftModal.value = false;
  securityPassword.value = "";
  await executionPromise;
};

const executeHelper = () => {
  if (helperType.value !== "pointsBox") {
    if (helperSettings.count % 10 !== 0 || helperSettings.count < 10) {
      message.warning("消耗数量必须是10的整数倍，最小为10");
      return;
    }
  }
  showHelperModal.value = false;
  if (helperType.value === "box") {
    batchOpenBox();
  } else if (helperType.value === "fish") {
    batchFish();
  } else if (helperType.value === "recruit") {
    batchRecruit();
  } else if (helperType.value === "pointsBox") {
    batchOpenBoxByPoints();
  }
};

// Dream Buy Modal Logic
const showDreamBuyModal = ref(false);
const dreamBuyList = ref([]);

const openDreamBuyModal = () => {
  // Load saved settings
  dreamBuyList.value = batchSettings.dreamPurchaseList || [];
  showDreamBuyModal.value = true;
};

const toggleDreamItem = (itemKey, checked) => {
  if (checked) {
    if (!dreamBuyList.value.includes(itemKey)) {
      dreamBuyList.value.push(itemKey);
    }
  } else {
    dreamBuyList.value = dreamBuyList.value.filter((k) => k !== itemKey);
  }
};

const saveDreamBuyConfig = () => {
  // Save settings
  batchSettings.dreamPurchaseList = [...dreamBuyList.value];
  saveBatchSettings();

  showDreamBuyModal.value = false;
  message.success("梦境购买配置已保存");
};

const selectGoldItems = () => {
  const newSelection = new Set(dreamBuyList.value);

  for (const merchantId in goldItemsConfig) {
    const items = goldItemsConfig[merchantId];
    items.forEach((index) => {
      newSelection.add(`${merchantId}-${index}`);
    });
  }

  dreamBuyList.value = Array.from(newSelection);
};

const selectAllItems = () => {
  const newSelection = new Set(dreamBuyList.value);

  for (const merchantId in merchantConfig) {
    const items = merchantConfig[merchantId].items;
    items.forEach((_, index) => {
      newSelection.add(`${merchantId}-${index}`);
    });
  }

  dreamBuyList.value = Array.from(newSelection);
};

const clearAllItems = () => {
  dreamBuyList.value = [];
};

// 注: formationOptions, bossTimesOptions 已从 @/utils/batch 导入

const loadSettings = (tokenId) => {
  try {
    const raw = localStorage.getItem(`daily-settings:${tokenId}`);
    const defaultSettings = {
      arenaFormation: 1,
      towerFormation: 1,
      bossFormation: 1,
      bossTimes: 2,
      claimBottle: true,
      payRecruit: true,
      openBox: true,
      arenaEnable: true,
      claimHangUp: true,
      claimEmail: true,
      blackMarketPurchase: true,
    };
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings;
  } catch (error) {
    console.error("Failed to load settings:", error);
    return null;
  }
};

const openSettings = (token) => {
  currentSettingsTokenId.value = token.id;
  currentSettingsTokenName.value = token.name;
  const saved = loadSettings(token.id);
  Object.assign(currentSettings, saved);
  showSettingsModal.value = true;
};

const saveSettings = () => {
  if (currentSettingsTokenId.value) {
    localStorage.setItem(
      `daily-settings:${currentSettingsTokenId.value}`,
      JSON.stringify(currentSettings),
    );
    message.success(`已保存 ${currentSettingsTokenName.value} 的设置`);
    showSettingsModal.value = false;
  }
};

// Task Template Functions
const openTaskTemplateModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  // 重置当前模板
  Object.assign(currentTemplate, {
    arenaFormation: 1,
    towerFormation: 1,
    bossFormation: 1,
    bossTimes: 2,
    claimBottle: true,
    payRecruit: true,
    openBox: true,
    arenaEnable: true,
    claimHangUp: true,
    claimEmail: true,
    blackMarketPurchase: true,
  });
  currentTemplateName.value = "";
  showTaskTemplateModal.value = true;
};

const loadTaskTemplates = () => {
  const templates = localStorage.getItem("task-templates");
  const parsed = templates ? JSON.parse(templates) : [];
  taskTemplates.value = parsed;
  return parsed;
};

const openApplyTemplateModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  // 重置选择
  selectedTemplateId.value = null;
  selectedTokensForApply.value = [];
  showApplyTemplateModal.value = true;
};

const handleSelectAllForApply = (checked) => {
  if (checked) {
    selectedTokensForApply.value = sortedTokens.value.map((token) => token.id);
  } else {
    selectedTokensForApply.value = [];
  }
};

const applyTemplate = () => {
  if (!selectedTemplateId.value || selectedTokensForApply.value.length === 0) {
    message.error("请选择模板和要应用的账号");
    return;
  }

  // 找到选中的模板
  const templates = loadTaskTemplates();
  const template = templates.find((t) => t.id === selectedTemplateId.value);
  if (!template) {
    message.error("模板不存在");
    return;
  }

  // 应用模板到选中的账号
  let successCount = 0;
  selectedTokensForApply.value.forEach((tokenId) => {
    // 保存账号设置时同时保存模板ID
    const accountSettings = {
      ...template.settings,
      templateId: template.id, // 记录模板ID
    };
    localStorage.setItem(
      `daily-settings:${tokenId}`,
      JSON.stringify(accountSettings),
    );
    successCount++;
  });

  message.success(`已成功应用模板到 ${successCount} 个账号`);
  showApplyTemplateModal.value = false;
};

// Template Manager Functions
const openTemplateManagerModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  showTemplateManagerModal.value = true;
};

const openEditTemplateModal = (template) => {
  // 加载模板数据到当前编辑模板
  currentTemplateId.value = template.id;
  currentTemplateName.value = template.name;
  Object.assign(currentTemplate, template.settings);
  showTaskTemplateModal.value = true;
};

const updateTaskTemplate = () => {
  if (!currentTemplateName.value.trim()) {
    message.error("请输入模板名称");
    return;
  }

  // 找到并更新模板
  const templates = loadTaskTemplates();
  const templateIndex = templates.findIndex(
    (t) => t.id === currentTemplateId.value,
  );
  if (templateIndex === -1) {
    message.error("模板不存在");
    return;
  }

  // 更新模板
  templates[templateIndex] = {
    ...templates[templateIndex],
    name: currentTemplateName.value.trim(),
    settings: {
      ...currentTemplate,
    },
    updatedAt: new Date().toISOString(),
  };

  // 保存模板到localStorage
  localStorage.setItem("task-templates", JSON.stringify(templates));

  // 更新模板列表
  taskTemplates.value = templates;

  message.success(`已更新模板 "${templates[templateIndex].name}"`);
  showTaskTemplateModal.value = false;

  // 重置编辑状态
  resetTemplateForm();
};

const deleteTaskTemplate = (templateId) => {
  // 确认删除
  if (confirm("确定要删除这个模板吗？")) {
    // 找到并删除模板
    const templates = loadTaskTemplates();
    const filteredTemplates = templates.filter((t) => t.id !== templateId);

    // 保存模板到localStorage
    localStorage.setItem("task-templates", JSON.stringify(filteredTemplates));

    // 更新模板列表
    taskTemplates.value = filteredTemplates;

    message.success("模板已删除");
  }
};

const resetTemplateForm = () => {
  currentTemplateId.value = null;
  currentTemplateName.value = "";
  Object.assign(currentTemplate, {
    arenaFormation: 1,
    towerFormation: 1,
    bossFormation: 1,
    bossTimes: 2,
    claimBottle: true,
    payRecruit: true,
    openBox: true,
    arenaEnable: true,
    claimHangUp: true,
    claimEmail: true,
    blackMarketPurchase: true,
  });
};

const openAccountTemplateModal = () => {
  // 加载账号模板引用关系
  loadAccountTemplateReferences();
  showAccountTemplateModal.value = true;
};

const loadAccountTemplateReferences = () => {
  const templates = loadTaskTemplates();
  const references = [];

  // 遍历所有账号，获取其模板引用
  sortedTokens.value.forEach((token) => {
    const settingsStr = localStorage.getItem(`daily-settings:${token.id}`);
    if (settingsStr) {
      try {
        const settings = JSON.parse(settingsStr);
        const templateId = settings.templateId;
        const template = templates.find((t) => t.id === templateId);

        references.push({
          tokenId: token.id,
          tokenName: token.name,
          templateId: templateId,
          templateName: template ? template.name : "未引用模板",
        });
      } catch (e) {
        console.error(`解析账号 ${token.name} 的设置失败:`, e);
      }
    } else {
      // 没有设置的账号
      references.push({
        tokenId: token.id,
        tokenName: token.name,
        templateId: null,
        templateName: "未引用模板",
      });
    }
  });

  accountTemplateReferences.value = references;
  filteredAccountTemplates.value = references;
};

const filterAccountTemplates = () => {
  if (!selectedTemplateForFilter.value) {
    filteredAccountTemplates.value = accountTemplateReferences.value;
  } else {
    filteredAccountTemplates.value = accountTemplateReferences.value.filter(
      (item) => item.templateId === selectedTemplateForFilter.value,
    );
  }
};

const openNewTemplateModal = () => {
  // 重置表单，准备创建新模板
  resetTemplateForm();
  showTaskTemplateModal.value = true;
};

// 修改saveTaskTemplate函数，支持新增和编辑
const saveTaskTemplate = () => {
  if (!currentTemplateName.value.trim()) {
    message.error("请输入模板名称");
    return;
  }

  const templates = loadTaskTemplates();

  if (currentTemplateId.value) {
    // 更新现有模板
    updateTaskTemplate();
  } else {
    // 创建新模板
    const template = {
      id: Date.now().toString(),
      name: currentTemplateName.value.trim(),
      settings: {
        ...currentTemplate,
      },
      createdAt: new Date().toISOString(),
    };

    // 添加新模板
    templates.push(template);
    localStorage.setItem("task-templates", JSON.stringify(templates));

    // 更新模板列表
    taskTemplates.value = templates;

    message.success(`已保存模板 "${template.name}"`);
    showTaskTemplateModal.value = false;

    // 重置表单
    resetTemplateForm();
  }
};

const currentRunningTokenId = ref(null);
const currentProgress = ref(0);
const logs = ref([]);
const logContainer = ref(null);
const autoScrollLog = ref(true);
const filterErrorsOnly = ref(false);
const errorCount = computed(() => {
  return logs.value.filter((log) => log.type === "error").length;
});

const filteredLogs = computed(() => {
  if (filterErrorsOnly.value) {
    return logs.value.filter((log) => log.type === "error");
  }
  return logs.value;
});

const currentRunningTokenName = computed(() => {
  const t = tokens.value.find((x) => x.id === currentRunningTokenId.value);
  return t ? t.name : "";
});

// Selection logic
const isAllSelected = computed(
  () =>
    selectedTokens.value.length === tokens.value.length &&
    tokens.value.length > 0,
);
const isIndeterminate = computed(
  () =>
    selectedTokens.value.length > 0 &&
    selectedTokens.value.length < tokens.value.length,
);

const handleSelectAll = (checked) => {
  if (checked) {
    selectedTokens.value = tokens.value.map((t) => t.id);
  } else {
    selectedTokens.value = [];
  }
};

const getStatusType = (tokenId) => {
  const status = tokenStatus.value[tokenId];
  if (status === "completed") return "success";
  if (status === "failed") return "error";
  if (status === "running") return "info";
  return "default";
};

const getStatusText = (tokenId) => {
  const status = tokenStatus.value[tokenId];
  if (status === "completed") return "已完成";
  if (status === "failed") return "失败";
  if (status === "running") return "执行中";
  if (status === "stopped") return "已停止";
  return "等待中";
};

/**
 * 切换分组选择状态
 */
const toggleGroupSelection = (groupId) => {
  const index = selectedGroups.value.indexOf(groupId);
  if (index > -1) {
    selectedGroups.value.splice(index, 1);
  } else {
    selectedGroups.value.push(groupId);
  }

  // 更新selectedTokens
  updateSelectedTokensFromGroups();
};

/**
 * 判断分组是否被选中
 */
const isGroupSelected = (groupId) => {
  return selectedGroups.value.includes(groupId);
};

/**
 * 根据选中的分组更新selectedTokens
 */
const updateSelectedTokensFromGroups = () => {
  const tokenIds = new Set();

  selectedGroups.value.forEach((groupId) => {
    const validTokenIds = tokenStore.getValidGroupTokenIds(groupId);
    validTokenIds.forEach((id) => tokenIds.add(id));
  });

  selectedTokens.value = Array.from(tokenIds);
};

/**
 * 一键清除所有分组选择
 */
const clearAllGroupSelection = () => {
  selectedGroups.value = [];
  selectedTokens.value = [];
};

/**
 * 添加token到分组
 */
const addTokenToSelectedGroup = (groupId, tokenId) => {
  tokenStore.addTokenToGroup(groupId, tokenId);
  message.success("已将token添加到分组");
};

/**
 * 从分组移除token
 */
const removeTokenFromSelectedGroup = (groupId, tokenId) => {
  tokenStore.removeTokenFromGroup(groupId, tokenId);
  message.success("已将token从分组移除");
};

/**
 * 获取分组中有效的token ID列表（用于模板中展示）
 */
const getValidGroupTokenIds = (groupId) => {
  return tokenStore.getValidGroupTokenIds(groupId);
};

/**
 * 获取分组中的token列表
 */
const getGroupTokenList = (groupId) => {
  const tokenIds = tokenStore.getValidGroupTokenIds(groupId);
  return tokens.value.filter((t) => tokenIds.includes(t.id));
};

// 注: pickArenaTargetId, FISH_TARGET, ARENA_TARGET, getTodayStartSec, isTodayAvailable, calculateMonthProgress 已从 @/utils/batch 导入

const addLog = (log) => {
  // 添加日志数据到数组
  logs.value.push(log);

  // 限制logs数组大小，防止内存占用过大
  const maxLogEntries = batchSettings.maxLogEntries || 1000;
  if (logs.value.length > maxLogEntries) {
    logs.value = logs.value.slice(-maxLogEntries);
  }

  // 尝试DOM操作，但不依赖nextTick确保日志显示
  // 在后台运行时，浏览器可能会限制DOM操作
  try {
    if (logContainer.value && autoScrollLog.value) {
      // 直接尝试滚动，不使用nextTick
      logContainer.value.scrollTop = logContainer.value.scrollHeight;
    }
  } catch (error) {
    // 忽略DOM操作错误，确保日志数据仍然被记录
    console.warn("Failed to scroll log container:", error);
  }

  // 同时使用nextTick作为后备，确保在页面回到前台时能正确滚动
  nextTick(() => {
    try {
      if (logContainer.value && autoScrollLog.value) {
        logContainer.value.scrollTop = logContainer.value.scrollHeight;
      }
    } catch (error) {
      // 忽略错误
    }
  });
};

watch(autoScrollLog, (newValue) => {
  if (newValue && logContainer.value) {
    nextTick(() => {
      try {
        logContainer.value.scrollTop = logContainer.value.scrollHeight;
      } catch (error) {
        // 忽略DOM操作错误
        console.warn("Failed to scroll log container:", error);
      }
    });
  }
});

const copyLogs = () => {
  if (logs.value.length === 0) {
    message.warning("没有可复制的日志");
    return;
  }
  const logText = logs.value
    .map((log) => `${log.time} ${log.message}`)
    .join("\n");
  navigator.clipboard
    .writeText(logText)
    .then(() => {
      message.success("日志已复制到剪贴板");
    })
    .catch((err) => {
      message.error("复制日志失败: " + err.message);
    });
};

const clearLogs = () => {
  logs.value = [];
  message.success("日志已清空");
};

// 接收者查询也使用同一个连接槽池；批量任务会覆盖为自己的独立管理器。
const recipientConnectionManager = createConnectionManager({ tokenStore, batchSettings, addLog });
const connectionQueue = recipientConnectionManager.connectionQueue;
const releaseConnectionSlot = recipientConnectionManager.releaseConnectionSlot;
const ensureConnection = (id) => recipientConnectionManager.ensureConnection(id, tokens.value);

const createTaskDeps = () => ({
  selectedTokens,
  tokens,
  tokenStatus,
  isRunning,
  shouldStop,
  ensureConnection,
  releaseConnectionSlot,
  connectionQueue,
  batchSettings,
  tokenStore,
  addLog,
  message,
  currentRunningTokenId,
  // 延迟配置
  delayConfig: {
    command: batchSettings.commandDelay,
    task: batchSettings.taskDelay,
    action: batchSettings.actionDelay,
    battle: batchSettings.battleDelay,
    refresh: batchSettings.refreshDelay,
    long: batchSettings.longDelay,
  },
  // 其他特定依赖
  logs,
  logContainer,
  autoScrollLog,
  nextTick,
  shouldSendCar,
  canClaim,
  normalizeCars,
  gradeLabel,
  // 设置相关
  currentSettings,
  helperSettings,
  weirdTowerMaxClimb,
  // 功法赠送相关
  recipientIdInput,
  recipientInfo,
  securityPassword,
  giftMode,
  giftQuantityWan,
  // 竞技场相关辅助函数
  pickArenaTargetId,
  getTodayStartSec,
  isTodayAvailable,
  calculateMonthProgress,
  // 配置加载函数
  loadSettings,
});

const { createExecution, finishExecution, createQueuedTasks, stopAll } =
  createTaskExecutionController({
    createTaskDeps, tokens, selectedTokens, tokenStatus, isRunning,
    tokenStore, addLog, message, loadSettings,
  });

const batchCampOperation = async (airdrop = false) => {
  if (selectedTokens.value.length === 0) return;
  if (!isClubWarChallengeTime()) {
    message.warning("营地挑战仅在周二、周三、周四 08:00-22:00 开放");
    return;
  }

  const execution = createExecution();
  const accountIds = [...new Set(selectedTokens.value)];
  const tokenMap = new Map(tokens.value.map((token) => [token.id, token]));
  const settings = JSON.parse(JSON.stringify(campAttackSettings));
  const operationName = airdrop ? "营地空投" : "营地";
  accountIds.forEach((tokenId) => { tokenStatus.value[tokenId] = "waiting"; });

  const runConnected = async (tokenId, callback) => {
    const token = tokenMap.get(tokenId);
    const manager = createConnectionManager({
      tokenStore,
      batchSettings: execution.deps.batchSettings,
      addLog,
      shouldStop: () => execution.cancelled,
    });
    try {
      await manager.ensureConnection(tokenId, tokens.value);
      return await callback(token);
    } finally {
      tokenStore.closeWebSocketConnection(tokenId);
      manager.releaseConnectionSlot();
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token?.name || tokenId} 连接已关闭  (队列: ${manager.connectionQueue.active}/${execution.deps.batchSettings.maxActive})`,
        type: "info",
      });
    }
  };

  try {
    let groups;
    if (airdrop) {
      // 空投不与俱乐部玩家目标竞争，也不需要按红淬排队。每个账号独立成组，
      // 交给全局连接并发上限同时执行。
      groups = new Map(accountIds.map((tokenId) => {
        const token = tokenMap.get(tokenId);
        return [tokenId, [{
          tokenId,
          tokenName: token?.name || tokenId,
          roleId: 0,
        }]];
      }));
      addLog({
        time: new Date().toLocaleTimeString(),
        message: "营地空投无需读取装备红淬或按俱乐部排队，选中账号并行执行",
        type: "info",
      });
    } else {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: "正在读取账号俱乐部与战力/红淬，用于生成营地队列...",
        type: "info",
      });
      const discovered = await Promise.all(accountIds.map((tokenId) =>
        accountTaskQueue.run(tokenId, async () => {
          tokenStatus.value[tokenId] = "running";
          try {
            return await runConnected(tokenId, async (token) => {
              const roleResponse = await tokenStore.sendMessageWithPromise(tokenId, "role_getroleinfo", {}, 10000);
              const [legionResponse, clubResponse] = await Promise.all([
                tokenStore.sendMessageWithPromise(tokenId, "legion_getinfo", {}, 10000),
                tokenStore.sendMessageWithPromise(tokenId, "club_getinfo", {}, 10000),
              ]);
              const meta = extractCampAccountMeta({ token, roleResponse, legionResponse, clubResponse });
              if (!meta.clubId || meta.clubId === "0") throw new Error("未加入俱乐部或未报名营地");
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${meta.tokenName}：${meta.clubName}，战力 ${meta.power || "-"}，当前装备红淬 ${meta.redQuench}`,
                type: "info",
              });
              return meta;
            });
          } catch (error) {
            tokenStatus.value[tokenId] = "failed";
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${tokenMap.get(tokenId)?.name || tokenId} 营地队列信息读取失败：${error.message}`,
              type: "error",
            });
            return null;
          }
        }, { shouldStop: () => execution.cancelled }),
      ));

      groups = groupCampAccounts(discovered.filter(Boolean));
      for (const group of groups.values()) {
        const names = group
          .map((account) => `${account.tokenName}(战力${account.power || "-"}·红${account.redQuench})`)
          .join(" → ");
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${group[0].clubName} 营地队列：${names}`,
          type: "info",
        });
      }
    }

    await Promise.all([...groups.values()].map(async (group) => {
      for (const account of group) {
        if (execution.cancelled) break;
        await accountTaskQueue.run(account.tokenId, async () => {
          tokenStatus.value[account.tokenId] = "running";
          try {
            await runConnected(account.tokenId, async () => {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `=== ${account.tokenName} 开始${operationName}攻打 ===`,
                type: "info",
              });
              const runner = airdrop
                ? runCampAirdropAttackForAccount
                : runCampAttackForAccount;
              const send = (cmd, params, timeout) =>
                tokenStore.sendMessageWithPromise(account.tokenId, cmd, params, timeout);
              const accountLog = (text, type = "info") => addLog({
                time: new Date().toLocaleTimeString(),
                message: `${account.tokenName} ${text}`,
                type,
              });
              const accountDelay = (minimumMs = 0) => new Promise((resolve) =>
                setTimeout(resolve, Math.max(
                  minimumMs,
                  execution.deps.batchSettings.battleDelay || 500,
                )));
              const result = await runner({
                tokenId: account.tokenId,
                roleId: account.roleId,
                settings,
                shouldStop: () => execution.cancelled,
                send,
                addLog: accountLog,
                delay: accountDelay,
              });
              // 玩家目标打完仍未凑满 3 次成功时，用剩余次数打空投收尾
              let airdropSummary = "";
              if (
                !airdrop &&
                !execution.cancelled &&
                Number(result.aSuccessCnt || 0) < 3
              ) {
                accountLog(
                  `玩家目标阶段结束（今日成功 ${result.aSuccessCnt ?? 0}/3），用剩余次数攻打空投收尾`,
                );
                const air = await runCampAirdropAttackForAccount({
                  roleId: account.roleId,
                  shouldStop: () => execution.cancelled,
                  send,
                  addLog: accountLog,
                  delay: accountDelay,
                });
                result.performed += air.performed;
                result.successes += air.successes;
                airdropSummary = `，空投 ${air.performed} 次`;
              }
              tokenStatus.value[account.tokenId] = "completed";
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `=== ${account.tokenName} ${operationName}完成：攻打 ${result.performed} 次，胜利 ${result.successes} 次${airdrop ? "" : `，换目标 ${result.switched || 0} 次${airdropSummary}`} ===`,
                type: "success",
              });
              // 攻打结束（含空投收尾）后，同一条连接内自动领取声望升级任务
              if (!execution.cancelled) {
                accountLog("=== 开始领取声望升级任务 ===");
                await accountDelay();
                try {
                  await runCampReputationAndTasks({
                    send,
                    shouldStop: () => execution.cancelled,
                    addLog: accountLog,
                  });
                } catch (error) {
                  accountLog(`声望升级任务领取未完成：${error.message}`, "warning");
                }
              }
            });
          } catch (error) {
            tokenStatus.value[account.tokenId] = "failed";
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${account.tokenName} ${operationName}攻打失败：${error.message}`,
              type: "error",
            });
          }
        }, { shouldStop: () => execution.cancelled });
      }
    }));

    if (execution.cancelled) message.warning(`${operationName}攻打已停止`);
    else if (accountIds.some((id) => tokenStatus.value[id] === "failed")) {
      message.warning(`${operationName}攻打结束，存在失败账号，请查看日志`);
    } else message.success(`${operationName}一键攻打完成`);
  } finally {
    finishExecution(execution);
  }
};

const batchCampAttack = () => batchCampOperation(false);
const batchCampAirdropAttack = () => batchCampOperation(true);

// 初始化任务模块
const tasksHangUp = createQueuedTasks(createTasksHangUp);
const {
  claimHangUpRewards,
  batchAddHangUpTime,
  batchStudy,
  batchclubsign,
  batchWarGuessCheer,
} = tasksHangUp;

const tasksBottle = createQueuedTasks(createTasksBottle);
const { resetBottles, batchlingguanzi } = tasksBottle;

const tasksTower = createQueuedTasks(createTasksTower);
const {
  climbTower,
  climbWeirdTower,
  skinChallenge,
  anniversaryWish,
  anniversaryTasks,
  batchUseItems,
  batchMergeItems,
  batchWeirdTowerItemMerge,
} = tasksTower;

const tasksCar = createQueuedTasks(createTasksCar);
const { batchSmartSendCar, batchDirectSendCar, batchClaimCars } = tasksCar;

const tasksItem = createQueuedTasks(createTasksItem);
const {
  batchOpenBox,
  batchOpenBoxByPoints,
  batchClaimBoxPointReward,
  batchFish,
  batchRecruit,
  batchActInvest,
  batchHeroUpgrade,
  batchFishSpiritUpgrade,
  batchBookUpgrade,
  batchClaimStarRewards,
  batchMarkMailRead,
  batchDeleteReadMails,
  batchClaimPeachTasks,
  batchGenieSweep,
  batchClaimCdkey,
  batchBlackMarketPurchase,
  batchSetBlackMarketPurchaseList,
} = tasksItem;

const tasksDungeon = createQueuedTasks(createTasksDungeon);
const { batchbaoku13, batchbaoku45, batchmengjing, batchBuyDreamItems } =
  tasksDungeon;

const tasksArena = createQueuedTasks(createTasksArena);
const { batcharenafight, batchTopUpFish, batchTopUpArena } = tasksArena;

const tasksStore = createQueuedTasks(createTasksStore);
const {
  legion_storebuygoods,
  legionStoreBuySkinCoins,
  store_purchase,
  collection_claimfreereward,
  activity_claimweeklyfree,
} = tasksStore;

const tasksLegacy = createQueuedTasks(createTasksLegacy);
const { batchLegacyClaim, batchLegacyGiftSendEnhanced } = tasksLegacy;

const tasksFootball = createQueuedTasks(createTasksFootball);
const { batchFootballBet } = tasksFootball;

const tasksPKRoom = createQueuedTasks(createTasksPKRoom);
const { batchMatchAppointment } = tasksPKRoom;
const tasksNightmare = createQueuedTasks(createTasksNightmare);
const { batchClaimNightmareCompass, batchClaimNightmareGiftPack } = tasksNightmare;
const tasksCamp = createQueuedTasks(createTasksCamp);
const { batchCampBonfireLottery } = tasksCamp;

const tasksPet = createQueuedTasks(createTasksPet);
const { batchPetMerge, batchPetAtlas, batchPetFirstRed } = tasksPet;

const tasksApexGuess = createQueuedTasks(createTasksApexGuess);
const { batchApexGuess } = tasksApexGuess;

const tasksApexVote = createQueuedTasks(createTasksApexVote);
const { batchApexVoteTasks } = tasksApexVote;

// ======================
// 怪异塔助力（伙伴同行）
// ======================
const showEvoHelpModal = ref(false);
const evoHelpSubmitting = ref(false);

// 怪异塔助力的可选账号 = 批量功能列表上方勾选的账号范围
const evoHelpTokens = computed(() =>
  tokens.value.filter((token) => selectedTokens.value.includes(token.id)),
);

const handleEvoHelpSubmit = async (groups = []) => {
  if (!groups.length) return;
  const execution = createExecution();
  evoHelpSubmitting.value = true;

  const involved = new Set();
  groups.forEach((group) => {
    if (group.targetTokenId) involved.add(group.targetTokenId);
    (group.helperTokenIds || []).forEach((id) => involved.add(id));
  });
  involved.forEach((id) => {
    tokenStatus.value[id] = "waiting";
  });

  const runner = createEvoTowerHelpRunner({
    tokenStore,
    tokens,
    addLog,
    batchSettings: execution.deps.batchSettings,
    shouldStop: () => execution.cancelled,
  });

  try {
    const result = await runner.run(groups);
    if (execution.cancelled) message.warning("怪异塔助力已停止");
    else if (result.failed) message.warning("怪异塔助力结束，存在失败账号，请查看日志");
    else message.success("怪异塔助力完成");
    involved.forEach((id) => {
      if (tokenStatus.value[id] === "waiting") tokenStatus.value[id] = "completed";
    });
    showEvoHelpModal.value = false;
  } catch (error) {
    message.error(`怪异塔助力失败：${error.message}`);
  } finally {
    evoHelpSubmitting.value = false;
    finishExecution(execution);
  }
};

const tasksSummerAllStarVote = createQueuedTasks(createTasksSummerAllStarVote);
const { batchSummerAllStarVote } = tasksSummerAllStarVote;

// 盐杯竞猜 pick 选择
const footballPick = ref(3);
const footballPickOptions = [
  { label: "主胜", value: 1 },
  { label: "平局", value: 2 },
  { label: "客胜", value: 3 },
];
const footballPickLabel = computed(() => {
  return footballPickOptions.find((o) => o.value === footballPick.value)?.label || "";
});
const onFootballPickChange = async (val) => {
  footballPick.value = val;
  await batchFootballBet(val);
};

const createDailyTasks = (deps) => {
  const { selectedTokens, tokens, tokenStatus, isRunning, shouldStop,
    ensureConnection, releaseConnectionSlot, connectionQueue, batchSettings,
    tokenStore, addLog, message, currentRunningTokenId, loadSettings } = deps;
  const startBatch = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;
    // 不再重置logs数组，保留之前的日志
    // logs.value = [];

    // Reset status
    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    // 并行执行任务，但通过connectionQueue限制并发连接数
    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      let retryCount = 0;
      const MAX_RETRIES = 1;
      let success = false;

      while (retryCount <= MAX_RETRIES && !success) {
        if (shouldStop.value) break;

        const token = tokens.value.find((t) => t.id === tokenId);

        try {
          if (retryCount === 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `=== 开始执行: ${token.name} ===`,
              type: "info",
            });
          } else {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `=== 尝试重试: ${token.name} (第${retryCount}次) ===`,
              type: "info",
            });
          }

          await ensureConnection(tokenId);

          // Create runner with delay settings
          const runner = new DailyTaskRunner(tokenStore, {
            commandDelay: batchSettings.commandDelay,
            taskDelay: batchSettings.taskDelay,
          });

          // Run tasks
          await runner.run(tokenId, {
            shouldStop: () => shouldStop.value,
            ensureConnection: () => ensureConnection(tokenId),
            onLog: (log) => addLog(log),
            onProgress: (p) => {
              // 每个token维护自己的进度
            },
          }, loadSettings(tokenId));

          success = true;
          tokenStatus.value[tokenId] = "completed";
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `=== ${token.name} 执行完成 ===`,
            type: "success",
          });
        } catch (error) {
          console.error(error);
          if (error.retryable !== false && retryCount < MAX_RETRIES && !shouldStop.value) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 执行出错: ${error.message}，等待3秒后重试...`,
              type: "warning",
            });
            // Wait for potential token refresh in store
            await new Promise((r) => setTimeout(r, 3000));
            retryCount++;
          } else {
            tokenStatus.value[tokenId] = "failed";
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 执行失败: ${error.message}`,
              type: "error",
            });
            break;
          }
        } finally {
          // 完成后关闭连接并释放槽位
          tokenStore.closeWebSocketConnection(tokenId);
          releaseConnectionSlot();
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
            type: "info",
          });
        }
      }
    });

    // 等待所有任务完成
    await Promise.all(taskPromises);

    // 等待所有任务完成后再继续
    await new Promise((r) => setTimeout(r, 1000));

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量任务执行结束");
  };

  return { startBatch };
};
const { startBatch } = createQueuedTasks(createDailyTasks);
const batchTaskRegistry = {
  startBatch, ...tasksHangUp, ...tasksBottle, ...tasksTower, ...tasksCar,
  ...tasksItem, ...tasksDungeon, ...tasksArena, ...tasksStore, ...tasksLegacy,
  ...tasksFootball, ...tasksPKRoom, ...tasksApexGuess, ...tasksApexVote, ...tasksNightmare,
  ...tasksCamp, ...tasksPet, ...tasksSummerAllStarVote,
};

const stopBatch = () => {
  shouldStop.value = true;
  stopAll();
  addLog({
    time: new Date().toLocaleTimeString(),
    message: "正在停止...",
    type: "warning",
  });
};
</script>

<style scoped>
.batch-daily-tasks {
  padding: 20px;
  height: 100vh;
  box-sizing: border-box;
  overflow: hidden;
}

.main-layout {
  display: flex;
  gap: 20px;
  height: 100%;
  overflow: hidden;
}

.left-column {
  flex: 1;
  overflow-y: auto;
  min-width: 0;
  padding-right: 8px;
}

.right-column {
  width: 400px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  height: 700px;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 20px;
}

.recipient-info--compact {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 72px;
  padding: 8px 10px;
  overflow: hidden;
  background: #f7f8fa;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}

.recipient-avatar {
  position: relative;
  width: 64px;
  height: 64px;
  flex: 0 0 64px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 50%;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
}

.recipient-avatar__image,
.recipient-avatar__fallback {
  width: 100%;
  height: 100%;
}

.recipient-avatar__image {
  object-fit: cover;
}

.recipient-avatar__fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  font-weight: 700;
}

.recipient-summary {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 3px;
  font-size: 12px;
  line-height: 1.35;
  color: #4e5969;
}

.recipient-summary__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}

.recipient-summary__row > span,
.recipient-summary__row > strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recipient-summary__primary {
  color: #1d2129;
}

.recipient-summary__primary strong {
  font-size: 14px;
}

.recipient-summary__power {
  color: #4f6bdc;
  font-weight: 600;
}

.header-overview {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
  flex: 1 1 620px;
}

.header-overview h2 {
  flex: 0 0 auto;
  margin: 0;
  line-height: 1.3;
  white-space: nowrap;
}

.schedule-summary,
.batch-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background-color: #f8f9fa;
  border: 1px solid #e9ecef;
  border-radius: 8px;
}

.schedule-summary {
  min-width: 0;
  flex: 1 1 auto;
  flex-wrap: wrap;
}

.schedule-count,
.schedule-countdown,
.schedule-empty {
  font-size: 14px;
}

.schedule-count {
  color: #495057;
}

.schedule-countdown {
  min-width: 0;
  font-weight: 500;
  color: #1677ff;
  overflow-wrap: anywhere;
}

.schedule-empty {
  color: #6c757d;
}

.schedule-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.batch-actions {
  flex: 0 1 auto;
  flex-wrap: wrap;
}

.token-item {
  display: flex;
  align-items: center;
}

.log-card {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.custom-card-header {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.card-title {
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.log-header-controls {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  justify-content: flex-end;
}

.log-control-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: nowrap;
}

.scheduled-batch-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.scheduled-batch-fields > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.scheduled-batch-fields :deep(.n-input-number) {
  width: 120px;
}

/* Cron Parser Styles */
.cron-parser {
  margin-top: 12px;
  padding: 12px;
  background-color: var(--bg-tertiary);
  border-radius: 8px;
}

.cron-validation {
  margin-bottom: 12px;
  padding: 8px;
  border-radius: 4px;
}

.cron-validation.success {
  background-color: rgba(24, 160, 88, 0.12);
}

.cron-validation.error {
  background-color: rgba(235, 87, 87, 0.12);
}

.cron-next-runs h4 {
  margin: 0 0 8px 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.cron-next-runs ul {
  list-style: none;
  padding: 0;
  margin: 0;
}

.cron-next-runs li {
  padding: 6px 0;
  font-size: 13px;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border-color);
}

.cron-next-runs li:last-child {
  border-bottom: none;
}

.log-card :deep(.n-card__content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.log-container {
  flex: 1;
  overflow-y: auto;
  background: #f5f5f5;
  padding: 10px;
  border-radius: 4px;
  margin-top: 10px;
  font-family: monospace;
  min-height: 200px;
}

.log-item {
  margin-bottom: 4px;
  font-size: 12px;
}

.log-item.error {
  color: #d03050;
}

.log-item.success {
  color: #18a058;
}

.log-item.warning {
  color: #f0a020;
}

.log-item.info {
  color: #333;
}

.time {
  color: #999;
  margin-right: 8px;
}

.token-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 8px;
}

/* Settings Modal Styles */
.settings-grid {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.setting-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.setting-label {
  font-size: 14px;
  color: #666;
}

.legacy-gift-quantity-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
}

.legacy-gift-quantity-row :deep(.n-radio-group) {
  display: flex;
  flex: 0 0 auto;
  white-space: nowrap;
}

.legacy-gift-quantity-input {
  width: 132px;
  flex: 0 0 132px;
}

.dungeon-task-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.dungeon-task-grid > :deep(.n-button),
.dungeon-task-grid > :deep(.n-popselect) {
  width: 100%;
  min-width: 0;
}

.batch-task-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.batch-task-grid > :deep(.n-button) {
  width: 100%;
  min-width: 0;
}

.weird-tower-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  grid-column: 1 / -1;
}

.weird-tower-inline > :deep(.n-button) {
  flex: 1;
  min-width: 0;
}

.invest-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  grid-column: 1 / -1;
}

.invest-count-input {
  width: 64px;
  flex-shrink: 0;
}

.invest-inline > :deep(.n-button) {
  flex: 1;
  min-width: 0;
}

.setting-switches {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.switch-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid #eee;
}

.switch-row:last-child {
  border-bottom: none;
}

.switch-label {
  font-size: 14px;
  color: #666;
}

.weird-tower-count-input {
  width: 86px;
  flex-shrink: 0;
}

.weird-tower-count-unit {
  display: inline-flex;
  align-items: center;
  height: 28px;
  color: #666;
  font-size: 14px;
}

.batch-function-tab-grid {
  display: none;
}

.pet-action-box {
  padding: 12px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fafbfc;
}

.pet-merge-box,
.pet-first-red-fields {
  display: grid;
  gap: 10px;
}

.pet-merge-row,
.pet-secondary-row,
.pet-first-red-field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pet-merge-row {
  flex-wrap: nowrap;
}

.pet-secondary-row {
  margin-top: 10px;
}

.pet-control-label,
.pet-first-red-field > span {
  flex: 0 0 auto;
  white-space: nowrap;
}

.pet-quality-select {
  width: 84px;
  flex: 0 0 84px;
}

.pet-first-red-box {
  display: grid;
  grid-template-columns: minmax(0, max-content) 96px;
  align-items: stretch;
  gap: 10px 14px;
  margin-top: 12px;
}

.pet-first-red-field {
  justify-content: space-between;
}

.pet-first-red-field :deep(.n-input-number) {
  width: 110px;
  flex: 0 0 110px;
}

.pet-first-red-button {
  width: 96px;
  height: auto;
  min-height: 68px;
  white-space: normal;
}

.pet-first-red-button :deep(.n-button__content) {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.pet-first-red-hint {
  grid-column: 1 / -1;
  margin-top: 0;
}

.camp-normal-attack-box {
  padding: 12px;
  border: 1px solid #d9e2ef;
  border-radius: 8px;
  background: #f7faff;
}

.camp-normal-attack-title {
  margin-bottom: 10px;
  color: #3b6ca8;
  font-size: 13px;
  font-weight: 600;
}

.camp-controls {
  display: grid;
  grid-template-columns: minmax(150px, 220px) auto;
  justify-content: start;
  gap: 10px;
  align-items: end;
  margin-top: 10px;
}

.camp-priority-grid {
  display: grid;
  gap: 8px;
}

.camp-priority-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 8px;
  align-items: start;
}

.camp-priority-name {
  padding-top: 4px;
  color: #4e5969;
  font-size: 13px;
}

.camp-priority-note {
  grid-column: 2;
  color: #a0a8b4;
  font-size: 11px;
  line-height: 1.4;
}

.camp-normal-attack-hint {
  margin-top: 8px;
  color: #86909c;
  font-size: 12px;
  line-height: 1.5;
}

.camp-controls label {
  display: grid;
  gap: 5px;
  color: #4e5969;
  font-size: 13px;
}

.camp-independent-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 10px;
}

.camp-tip {
  margin-top: 10px;
  color: #86909c;
  font-size: 12px;
  line-height: 1.5;
}

:global(.task-template-manager-modal.n-card) {
  width: min(800px, calc(100vw - 24px));
  max-height: calc(100dvh - var(--mobile-status-bar-gap, 24px) - 90px);
}

:global(.task-template-manager-modal .n-card__content) {
  min-height: 0;
  overflow-y: auto;
}

.template-manager-toolbar,
.template-manager-buttons,
.template-manager-item,
.template-manager-item-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.template-manager-toolbar {
  justify-content: space-between;
  margin-bottom: 16px;
}

.template-manager-buttons {
  flex-wrap: wrap;
}

.template-manager-search {
  width: 200px;
  flex: 0 0 200px;
}

.template-manager-item {
  justify-content: space-between;
}

.template-manager-item-info {
  min-width: 0;
}

.template-manager-item-actions {
  flex: 0 0 auto;
}

/* Responsive Design */
@media (max-width: 1200px) {
  .right-column {
    width: 380px;
  }
}

:global(.batch-group-manage-modal.n-card) {
  width: min(800px, calc(100vw - 24px));
  max-height: calc(100dvh - var(--mobile-status-bar-gap, 24px) - 90px);
}

:global(.batch-group-manage-modal .n-card__content) {
  overflow-y: auto;
}

.batch-group-create-row,
.batch-edit-group-row,
.batch-current-group-toolbar,
.batch-current-group-actions,
.batch-color-options,
.batch-add-member-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.batch-group-create-row {
  flex-direction: column;
  align-items: stretch;
  margin-bottom: 14px;
}

.batch-group-create-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 96px;
  gap: 10px;
  width: 100%;
}

.batch-group-field,
.batch-color-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  color: var(--text-secondary, #666);
  font-size: 13px;
}

.batch-group-field :deep(.n-input),
.batch-group-field :deep(.n-input-number) {
  width: 100%;
  min-width: 0;
}

.batch-group-sort-field {
  width: 96px;
}

.batch-group-create-row > :deep(.n-button) {
  align-self: flex-start;
}

.batch-color-options {
  flex-wrap: wrap;
}

.batch-color-option {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 5px;
  cursor: pointer;
}

.batch-color-option.active {
  border-color: #111;
  box-shadow: 0 0 0 1px #fff inset;
}

.batch-manage-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  padding: 10px 0 14px;
  border-top: 1px solid #eee;
  border-bottom: 1px solid #eee;
}

.batch-manage-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 5px 10px;
  color: #666;
  background: #f7f8fa;
  border: 1px solid #d9d9d9;
  border-radius: 8px;
  cursor: pointer;
}

.batch-manage-tab.active {
  color: #18a058;
  background: rgba(24, 160, 88, 0.08);
  border-color: #18a058;
  font-weight: 600;
}

.batch-manage-tab-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.batch-manage-tab-count {
  min-width: 20px;
  padding: 1px 5px;
  background: rgba(128, 128, 128, 0.12);
  border-radius: 999px;
  text-align: center;
  font-size: 12px;
}

.batch-current-group-panel {
  margin-top: 14px;
}

.batch-current-group-toolbar {
  justify-content: space-between;
  margin-bottom: 12px;
}

.batch-edit-group-row {
  flex-wrap: wrap;
  margin-bottom: 12px;
  padding: 10px;
  background: #f7f8fa;
  border-radius: 8px;
}

.batch-edit-group-row :deep(.n-input) {
  flex: 1;
  min-width: 150px;
}

.batch-edit-group-row .batch-color-field {
  width: 100%;
}

.batch-member-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.batch-member-item,
.batch-member-grid.selectable :deep(.n-checkbox) {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 6px;
  padding: 8px;
  border: 1px solid #e5e7eb;
  border-radius: 7px;
}

.batch-member-item span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.batch-member-item small {
  color: #999;
}

.batch-member-item :deep(.n-button) {
  margin-left: auto;
}

.batch-add-members-panel {
  margin-top: 14px;
  padding: 12px;
  background: #f7f8fa;
  border-radius: 8px;
}

.batch-add-members-panel p {
  margin: 0 0 10px;
}

.batch-add-member-actions {
  justify-content: flex-end;
  margin-top: 12px;
}

.war-guess-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  flex-wrap: nowrap;
}

.war-guess-label {
  flex-shrink: 0;
  font-size: 16px;
  white-space: nowrap;
}

.war-guess-count {
  width: 120px;
  min-width: 76px;
  flex-shrink: 1;
}

.war-guess-table {
  width: 100%;
}

.war-guess-table :deep(.n-data-table-th),
.war-guess-table :deep(.n-data-table-td) {
  white-space: nowrap;
}

@media (max-width: 992px) {
  .batch-daily-tasks {
    height: auto;
    overflow: visible;
  }

  .main-layout {
    flex-direction: column;
    height: auto;
    overflow: visible;
  }

  .left-column {
    overflow-y: visible;
    padding-right: 0;
  }

  .right-column {
    width: 100%;
    height: auto;
    flex-shrink: 0;
  }

  .log-container {
    height: 300px;
    min-height: 300px;
  }
}

@media (max-width: 768px) {
  .pet-action-box {
    padding: 10px;
  }

  .pet-merge-row {
    gap: 6px;
  }

  .pet-control-label,
  .pet-first-red-field > span {
    font-size: 13px;
  }

  .pet-quality-select {
    width: 72px;
    flex-basis: 72px;
  }

  .pet-merge-row > :deep(.n-button) {
    min-width: 0;
    flex: 1 1 auto;
    padding: 0 8px;
  }

  .pet-first-red-box {
    grid-template-columns: minmax(0, 1fr) 84px;
    gap: 10px;
  }

  .pet-first-red-field {
    gap: 6px;
  }

  .pet-first-red-field :deep(.n-input-number) {
    width: 82px;
    flex-basis: 82px;
  }

  .pet-first-red-button {
    width: 84px;
    min-height: 66px;
    padding: 0 6px;
  }

  .pet-first-red-hint {
    font-size: 12px;
    line-height: 1.55;
  }

  :deep(.war-guess-modal .n-card-header),
  :deep(.war-guess-modal .n-card__content) {
    padding-right: 14px;
    padding-left: 14px;
  }

  .war-guess-toolbar {
    gap: 8px;
  }

  .war-guess-label {
    font-size: 14px;
  }

  .war-guess-count {
    width: 86px;
  }

  .war-guess-table :deep(.n-data-table-th),
  .war-guess-table :deep(.n-data-table-td) {
    padding-right: 5px;
    padding-left: 5px;
  }

  .template-manager-toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .template-manager-buttons {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
  }

  .template-manager-buttons :deep(.n-button) {
    width: 100%;
    min-width: 0;
    padding: 0 8px;
  }

  .template-manager-buttons :deep(.n-button:last-child) {
    grid-column: 1 / -1;
  }

  .template-manager-search {
    width: 100%;
    flex-basis: auto;
  }

  .template-manager-item {
    align-items: flex-start;
    flex-direction: column;
  }

  .template-manager-item-actions {
    align-self: flex-end;
  }

  .batch-group-create-row {
    display: flex;
  }

  .batch-current-group-toolbar {
    align-items: flex-start;
  }

  .batch-current-group-actions {
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .batch-member-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .batch-function-tab-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 10px;
  }

  .batch-function-tab-grid :deep(.n-button) {
    width: 100%;
    min-width: 0;
    padding: 0 4px;
  }

  .batch-function-tabs :deep(.n-tabs-nav) {
    display: none;
  }

  .camp-controls {
    grid-template-columns: 1fr;
  }

  .camp-priority-row {
    grid-template-columns: 1fr;
    gap: 4px;
  }

  .camp-priority-note {
    grid-column: 1;
  }

  .camp-controls > :deep(.n-button) {
    width: 100%;
  }

  .camp-independent-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .camp-independent-actions :deep(.n-button) {
    width: 100%;
    min-width: 0;
  }

  .batch-daily-tasks {
    width: 100%;
    max-width: 100vw;
    min-height: 0;
    height: auto;
    padding: 12px 10px 20px;
    overflow-y: visible;
    overflow-x: hidden;
  }

  .main-layout {
    height: auto;
    overflow: visible;
    flex-direction: column;
  }

  .left-column {
    overflow: visible;
    padding-right: 0;
    flex: none;
    height: auto;
  }

  .right-column {
    height: auto;
    width: 100%;
    flex: none;
  }

  .page-header {
    flex-direction: column;
    gap: 12px;
    align-items: stretch;
    width: 100%;
    margin-bottom: 12px;
  }

  .header-overview {
    width: 100%;
    flex: none;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .header-overview h2 {
    width: 100%;
    font-size: 22px;
    white-space: normal;
    text-align: left;
  }

  .schedule-summary {
    width: 100%;
    padding: 12px;
    gap: 6px;
    flex-direction: column;
    align-items: stretch;
  }

  .schedule-actions,
  .batch-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    gap: 8px;
  }

  .batch-actions {
    padding: 10px;
  }

  .schedule-actions :deep(.n-button),
  .schedule-actions :deep(.n-upload),
  .schedule-actions :deep(.n-upload-trigger),
  .batch-actions :deep(.n-button) {
    width: 100%;
    min-width: 0;
  }

  .token-list-card,
  .left-column,
  .right-column {
    min-width: 0;
    max-width: 100%;
  }

  .token-list-card :deep(.n-card-header),
  .token-list-card :deep(.n-card__content) {
    padding-right: 14px;
    padding-left: 14px;
  }

  .sort-buttons {
    width: 100%;
    overflow-x: auto;
    padding-bottom: 4px;
    -webkit-overflow-scrolling: touch;
  }

  .sort-buttons :deep(.n-space) {
    width: max-content;
    min-width: 100%;
  }

  .batch-settings-columns {
    grid-template-columns: minmax(0, 1fr) !important;
  }

  .batch-settings-columns > :deep(.n-grid-item) {
    min-width: 0;
  }

  .batch-settings-columns .setting-item {
    gap: 12px;
  }

  .batch-settings-columns .setting-label {
    flex: 1 1 auto;
    min-width: 0;
    line-height: 1.45;
    overflow-wrap: normal;
    word-break: keep-all;
  }

  .log-card {
    height: auto !important;
  }

  .log-card :deep(.n-card__content) {
    flex: none !important;
    overflow: visible !important;
    display: block !important;
  }

  .log-container {
    height: 300px;
    min-height: 300px;
    flex: none !important;
  }

  .log-header-controls {
    align-items: flex-start;
    width: 100%;
    gap: 6px;
  }

  .log-control-row {
    justify-content: flex-start;
    width: 100%;
  }

  .scheduled-batch-fields {
    grid-template-columns: 1fr;
  }

  /* 批量功法残卷赠送样式 */
  .recipient-info:hover {
    transform: translateY(-2px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.12);
  }

  /* 头像悬停效果 */
  .avatar-container:hover {
    transform: scale(1.05);
    box-shadow: 0 6px 16px rgba(102, 126, 234, 0.3);
  }

  /* 加载动画 */
  @keyframes spin {
    0% {
      transform: rotate(0deg);
    }

    100% {
      transform: rotate(360deg);
    }
  }

  /* Token分组管理样式 */
  .group-selection-section {
    padding: 12px;
    background-color: #f5f7fa;
    border-radius: 8px;
    border: 1px solid #e5e7eb;
  }

  .group-tag {
    padding: 8px 12px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.3s ease;
    user-select: none;
    text-align: center;
    font-weight: 500;
  }

  .group-tag:hover {
    transform: translateY(-2px);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  .group-tag-selected {
    color: white;
    font-weight: 600;
  }

  .recipient-info--compact {
    flex-direction: row;
    align-items: center;
    text-align: left;
  }
}

/* 黑市清单设置 */
.purchase-list-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.purchase-list-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  border-bottom: 1px dashed #eee;
}

.purchase-list-info {
  flex: 1 1 auto;
  min-width: 0;
}

.purchase-list-name {
  font-size: 14px;
  color: #333;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.purchase-list-sub {
  display: flex;
  flex-wrap: wrap;
  column-gap: 6px;
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.3;
}

.purchase-list-normal {
  color: #999;
  white-space: nowrap;
}

.purchase-list-hint {
  color: #d48806;
}

.purchase-list-stepper {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

.purchase-list-discount {
  width: 72px;
}

.purchase-list-step-btn {
  width: 30px;
  padding: 0;
  font-size: 16px;
  line-height: 1;
}

.purchase-list-count {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
  font-size: 14px;
  color: #666;
}

.purchase-list-count-label {
  white-space: nowrap;
}

.purchase-list-count-tip {
  font-size: 12px;
  white-space: nowrap;
}

/* 江湖黑市购买（左：商品名称；右列：上金砖价格、下奖励内容） */
.market-goods-label {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  line-height: 1.45;
}

.market-goods-title {
  flex: 0 0 auto;
  min-width: 76px;
  font-size: 14px;
  color: #333;
  white-space: nowrap;
}

.market-goods-detail {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.market-goods-price {
  font-size: 12px;
  color: #999;
  white-space: nowrap;
}

.market-goods-reward {
  font-size: 12px;
  color: #999;
}
</style>
