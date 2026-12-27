<template>
  <div class="element-animation-panel">
    <div class="element-animation" v-if="target && !conflictTip">
      <Popover 
        trigger="click" 
        v-model:value="animationPoolVisible" 
        style="width: 100%;"
      >
        <template #content>
          <Tabs 
            :tabs="tabs" 
            v-model:value="activeTab" 
            :tabsStyle="{ marginBottom: '20px' }" 
            :tabStyle="{ width: '33.333%' }" 
            spaceAround
          />
          <template v-for="key in animationTypes">
            <div :class="['animation-pool', key]" :key="key" v-if="activeTab === key">
              <div class="pool-type" :key="effect.name" v-for="effect in animations[key]">
                <div class="type-title">{{effect.name}}：</div>
                <div class="pool-item-wrapper">
                  <div 
                    class="pool-item" 
                    v-for="item in effect.children" :key="item.name"
                    @mouseenter="hoverPreviewAnimation = item.value"
                    @mouseleave="hoverPreviewAnimation = ''"
                    @click="addAnimation(key, item.value)"
                  >
                    <div 
                      class="animation-box"
                      :class="[
                        `${ANIMATION_CLASS_PREFIX}animated`,
                        `${ANIMATION_CLASS_PREFIX}fast`,
                        hoverPreviewAnimation === item.value && `${ANIMATION_CLASS_PREFIX}${item.value}`,
                      ]"
                    >{{item.name}}</div>
                  </div>
                </div>
              </div>
              <div class="mask" v-if="!popoverMaskHide"></div>
            </div>
          </template>
        </template>
        <Button class="element-animation-btn" @click="handleAnimationId = ''">
          <i-icon-park-outline:effects /> 添加动画
        </Button>
      </Popover>
    </div>

    <template v-else-if="target && conflictTip">
      <Button class="element-animation-btn" disabled>
        <i-icon-park-outline:effects /> 添加动画
      </Button>
      <div class="conflict-tip">{{conflictTip}}</div>
    </template>
    <div class="tip" v-else><i-icon-park-outline:click style="margin-right: 5px;" /> 选中画布中的元素添加动画</div>
    
    <Divider />

    <Draggable 
      class="animation-sequence"
      :modelValue="animationSequence"
      :animation="200"
      :scroll="true"
      :scrollSensitivity="50"
      handle=".sequence-content"
      itemKey="id"
      @end="handleDragEnd"
    >
      <template #item="{ element }">
        <div class="sequence-item" :class="[element.type, { 'active': targetKey === element.targetKey }]" @click="selectAnimationTarget(element)">
          <div class="sequence-content">
            <div class="index">{{element.index}}</div>
            <div class="text">「{{element.label}}」{{element.animationEffect}}</div>
            <div class="handler">
              <i-icon-park-outline:play-one class="handler-btn" v-tooltip="'预览'" @click.stop="runAnimation(element.id)" />
              <i-icon-park-outline:close-small class="handler-btn" v-tooltip="'删除'" @click.stop="deleteAnimation(element.id)" />
            </div>
          </div>

          <div class="configs" v-if="targetKey === element.targetKey">
            <Divider :margin="16" />

            <div class="config-item">
              <div style="width: 35%;">持续时长：</div>
              <NumberInput 
                :min="500"
                :max="3000"
                :step="500"
                :value="element.duration" 
                @update:value="value => updateElementAnimationDuration(element.id, value)" 
                style="width: 65%;" 
              />
            </div>
            <div class="config-item">
              <div style="width: 35%;">触发方式：</div>
              <Select
                :value="element.trigger"
                @update:value="value => updateElementAnimationTrigger(element.id, value as AnimationTrigger)"
                style="width: 65%;"
                :options="[
                  { label: '主动触发', value: 'click' },
                  { label: '与上一动画同时', value: 'meantime' },
                  { label: '上一动画之后', value: 'auto' },
                ]"
              />
            </div>
            <div class="config-item">
              <Button style="width: 100%;" :disabled="!!conflictTip" @click="openAnimationPool(element.id)"><i-icon-park-outline:switch /> 更换动画</Button>
            </div>
          </div>
        </div>
      </template>
    </Draggable>

    <template v-if="animationSequence.length >= 2">
      <Divider />
      <Button @click="toggleAllAnimations()">
        <i-icon-park-outline:pause v-if="previewingAll" /><i-icon-park-outline:play-one v-else /> {{ previewingAll ? '停止预览' : '预览全部'}}
      </Button>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { nanoid } from 'nanoid'
import { storeToRefs } from 'pinia'
import { useMainStore, useSlidesStore } from '@/store'
import type { DraggableEvent } from '@/types/draggable'
import type { AnimationTarget, AnimationTrigger, AnimationType, PPTAnimation } from '@/types/slides'
import { 
  ENTER_ANIMATIONS,
  EXIT_ANIMATIONS,
  ATTENTION_ANIMATIONS,
  ANIMATION_DEFAULT_DURATION,
  ANIMATION_DEFAULT_TRIGGER,
  ANIMATION_CLASS_PREFIX,
} from '@/configs/animation'
import { ELEMENT_TYPE_ZH } from '@/configs/element'
import useSelectElement from '@/hooks/useSelectElement'
import useHistorySnapshot from '@/hooks/useHistorySnapshot'
import { getAnimationTargetKey } from '@/utils/animation'
import useAnimationTarget from './useAnimationTarget'

import Tabs from '@/components/Tabs.vue'
import Divider from '@/components/Divider.vue'
import Button from '@/components/Button.vue'
import Draggable from '@/components/Draggable.vue'
import NumberInput from '@/components/NumberInput.vue'
import Select from '@/components/Select.vue'
import Popover from '@/components/Popover.vue'

const animationEffects: Record<string, string> = {}
for (const effect of ENTER_ANIMATIONS) {
  for (const animation of effect.children) {
    animationEffects[animation.value] = animation.name
  }
}
for (const effect of EXIT_ANIMATIONS) {
  for (const animation of effect.children) {
    animationEffects[animation.value] = animation.name
  }
}
for (const effect of ATTENTION_ANIMATIONS) {
  for (const animation of effect.children) {
    animationEffects[animation.value] = animation.name
  }
}

interface TabItem {
  key: AnimationType
  label: string
  color: string,
}

const animationTypes: AnimationType[] = ['in', 'out', 'attention']

const slidesStore = useSlidesStore()
const mainStore = useMainStore()
const { hiddenElementIdList, handleElementId, animationPreview } = storeToRefs(mainStore)
const { target, groups } = useAnimationTarget()
const targetKey = computed(() => target.value ? getAnimationTargetKey(target.value) : '')
const { currentSlide, formatedAnimations, currentSlideAnimations } = storeToRefs(slidesStore)

const tabs: TabItem[] = [
  { key: 'in', label: '入场', color: '#68a490' },
  { key: 'out', label: '退场', color: '#d86344' },
  { key: 'attention', label: '强调', color: '#e8b76a' },
]
const activeTab = ref('in')
const hoverPreviewAnimation = ref('')
const animationPoolVisible = ref(false)
const handleAnimationId = ref('')
const { addHistorySnapshot } = useHistorySnapshot()
const { selectElement } = useSelectElement()

// 组合和成员不能同时设置动画；添加和替换时也要重新检查，不能只依赖按钮状态。
const conflictTip = computed(() => {
  const selected = target.value
  if (!selected) return ''
  if (selected.groupId) {
    const memberIds = new Set(groups.value.get(selected.groupId)?.map(el => el.id))
    if (currentSlideAnimations.value.some(item => item.elId && memberIds.has(item.elId))) {
      return '组内成员已有动画，无法为组合添加动画。'
    }
  }
  else {
    const groupId = currentSlide.value.elements.find(el => el.id === selected.elId)?.groupId
    if (groupId && currentSlideAnimations.value.some(item => item.groupId === groupId)) {
      return '组合已有整体动画，无法为成员添加动画。'
    }
  }
  return ''
})

watch([targetKey, () => currentSlide.value?.id, conflictTip], () => {
  animationPoolVisible.value = false
  handleAnimationId.value = ''
})

// 播放序号取自放映使用的同一序列；目标由类型和 ID 共同标识。
const animationSequence = computed(() => formatedAnimations.value.flatMap((step, index) => {
  return step.animations.map((animation, j) => {
    const el = animation.elId && currentSlide.value.elements.find(el => el.id === animation.elId)
    const label = animation.groupId ? '组合' : el ? ELEMENT_TYPE_ZH[el.type] : ''
    return {
      ...animation,
      targetKey: getAnimationTargetKey(animation),
      index: j === 0 ? index + 1 : '',
      label,
      animationEffect: animationEffects[animation.effect],
    }
  })
}))

const selectAnimationTarget = (item: AnimationTarget) => {
  if (getAnimationTargetKey(item) === targetKey.value) return
  if (item.groupId) {
    const members = groups.value.get(item.groupId)
    if (!members || members.some(el => el.lock || hiddenElementIdList.value.includes(el.id))) return
    mainStore.setActiveElementIdList(members.map(el => el.id))
    mainStore.setActiveGroupElementId('')
  }
  else if (item.elId) {
    // 整组选中时 handleElementId 可能仍是该成员，普通单选入口此时会直接返回。
    if (target.value?.groupId && handleElementId.value === item.elId) mainStore.setActiveGroupElementId(item.elId)
    else selectElement(item.elId)
  }
}

const updateAnimations = (animations: PPTAnimation[]) => {
  slidesStore.updateSlide({ animations })
  addHistorySnapshot()
}

const deleteAnimation = (id: string) => {
  const animations = currentSlide.value.animations || []
  updateAnimations(animations.filter(item => item.id !== id))
}

// 可见列表会排除失效目标、合并同一步的重复目标，不能用其下标改原数组。
const handleDragEnd = ({ newIndex, oldIndex, keys, cancelled }: DraggableEvent) => {
  if (cancelled || newIndex === oldIndex) return
  const animations = [...(currentSlide.value.animations || [])]
  const from = animations.findIndex(item => item.id === keys[0])
  const to = animations.findIndex(item => item.id === animationSequence.value[newIndex]?.id)
  if (from < 0 || to < 0) return
  const [moved] = animations.splice(from, 1)
  animations.splice(to, 0, moved)
  updateAnimations(animations)
}

const runAnimation = (animationId: string) => {
  mainStore.setAnimationPreview({ slideId: currentSlide.value.id, animationId })
}
const previewingAll = computed(() => !!animationPreview.value && !animationPreview.value.animationId)
const toggleAllAnimations = () => {
  mainStore.setAnimationPreview(previewingAll.value ? null : { slideId: currentSlide.value.id })
}
onBeforeUnmount(() => mainStore.setAnimationPreview(null))

// 只修改当前选中目标上仍存在的那一条动画。
const updateAnimation = (id: string, patch: Partial<Pick<PPTAnimation, 'trigger' | 'duration' | 'effect' | 'type'>>) => {
  const animations = currentSlide.value.animations || []
  updateAnimations(animations.map(item => item.id === id ? { ...item, ...patch } : item))
}

const updateElementAnimationDuration = (id: string, duration: number) => {
  if (duration >= 100 && duration <= 5000) updateAnimation(id, { duration })
}
const updateElementAnimationTrigger = (id: string, trigger: AnimationTrigger) => updateAnimation(id, { trigger })

const addAnimation = (type: AnimationType, effect: string) => {
  if (!animationPoolVisible.value || !target.value || conflictTip.value) return
  let id = handleAnimationId.value
  if (id) {
    updateAnimation(id, { type, effect })
  }
  else {
    id = nanoid(10)
    updateAnimations([...(currentSlide.value.animations || []), {
      ...target.value,
      id,
      type,
      effect,
      duration: ANIMATION_DEFAULT_DURATION,
      trigger: ANIMATION_DEFAULT_TRIGGER,
    }])
  }
  animationPoolVisible.value = false
  runAnimation(id)
}

// 动画选择面板打开600ms后再移除遮罩层，否则打开面板后迅速滑入鼠标预览会导致抖动
const popoverMaskHide = ref(false)
watch(animationPoolVisible, (visible, _, onCleanup) => {
  popoverMaskHide.value = false
  if (!visible) return

  const timer = setTimeout(() => popoverMaskHide.value = true, 600)
  onCleanup(() => clearTimeout(timer))
})

const openAnimationPool = (animationId: string) => {
  if (!target.value || conflictTip.value) return
  animationPoolVisible.value = true
  handleAnimationId.value = animationId
}

const animations = {
  in: ENTER_ANIMATIONS,
  out: EXIT_ANIMATIONS,
  attention: ATTENTION_ANIMATIONS,
}
</script>

<style lang="scss" scoped>
$inColor: #68a490;
$outColor: #d86344;
$attentionColor: #e8b76a;

.element-animation-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.element-animation {
  height: 32px;
  display: flex;
  align-items: center;
}
.element-animation-btn {
  width: 100%;
}
.config-item {
  display: flex;
  align-items: center;

  & + .config-item {
    margin-top: 5px;
  }
}
.tip {
  height: 32px;
  display: flex;
  justify-content: center;
  align-items: center;
  font-style: italic;
}
.conflict-tip {
  margin-top: 6px;
  line-height: 1.5;
  color: #777;
  font-size: 12px;
}
.animation-pool {
  width: 400px;
  height: 500px;
  overflow-y: auto;
  overflow-x: hidden;
  font-size: 12px;
  margin-right: -10px;
  padding-right: 5px;
  position: relative;

  .mask {
    @include absolute-0();
  }

  &.in {
    --animation-color: #{$inColor};
    --animation-background: #{rgba($color: $inColor, $alpha: .08)};

    .type-title {
      border-left-color: $inColor;
      background-color: rgba($color: $inColor, $alpha: .15);
    }
  }
  &.out {
    --animation-color: #{$outColor};
    --animation-background: #{rgba($color: $outColor, $alpha: .08)};

    .type-title {
      border-left-color: $outColor;
      background-color: rgba($color: $outColor, $alpha: .15);
    }
  }
  &.attention {
    --animation-color: #{$attentionColor};
    --animation-background: #{rgba($color: $attentionColor, $alpha: .08)};

    .type-title {
      border-left-color: $attentionColor;
      background-color: rgba($color: $attentionColor, $alpha: .15);
    }
  }
}
.pool-type:not(:last-child) {
  margin-bottom: 12px;
}
.type-title {
  width: 100%;
  font-size: 13px;
  margin-bottom: 10px;
  border-left: 4px solid #aaa;
  background-color: #eee;
  padding: 4px 0 4px 10px;
}
.pool-item-wrapper {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.pool-item {
  min-width: 0;
  height: 48px;
  padding: 3px;
  border: 1px solid $borderColor;
  border-radius: $borderRadius;
  background-color: #fff;
  display: flex;
  line-height: 1.4;
  text-align: center;
  cursor: pointer;
  user-select: none;
  transition: border-color $transitionDelayFast;

  &:hover {
    border-color: var(--animation-color);

    .animation-box {
      background-color: var(--animation-background);
    }
  }
}
.animation-box {
  width: 100%;
  height: 100%;
  padding: 3px;
  background-color: $lightGray;
  border-radius: $borderRadius;
  display: flex;
  justify-content: center;
  align-items: center;
  transition: background-color $transitionDelayFast;
}

.animation-sequence {
  flex: 1;
  padding-right: 12px;
  margin-right: -12px;

  @include overflow-overlay();
}
.sequence-item {
  border: 1px solid $borderColor;
  padding: 8px;
  border-radius: $borderRadius;
  margin-bottom: 8px;
  transition: all .5s;

  &.in.active {
    border-color: $inColor;
  }
  &.out.active {
    border-color: $outColor;
  }
  &.attention.active {
    border-color: $attentionColor;
  }
  &.active {
    height: auto;
  }

  .sequence-content {
    display: flex;
    align-items: center;
    cursor: grab;

    &:active {
      cursor: grabbing;
    }

    .index {
      flex: 1;
    }
    .text {
      flex: 6;
    }
    .handler {
      flex: 2;
      font-size: 15px;
      text-align: right;
    }
    .handler-btn {
      margin-left: 8px;
      cursor: pointer;
    }
  }
}
</style>
