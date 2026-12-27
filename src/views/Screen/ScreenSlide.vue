<template>
  <div 
    class="screen-slide"
    :style="{
      width: viewportSize + 'px',
      height: viewportSize * viewportRatio + 'px',
      transform: `scale(${scale})`,
    }"
  >
    <div class="background" :style="{ ...backgroundStyle }"></div>
    <template v-for="(element, index) in slide.elements" :key="element.id">
      <AnimationGroup
        v-if="element.groupId && groups.get(element.groupId)?.[0] === element"
        class="screen-animation-group"
        :data-animation-group="element.groupId"
        :members="groups.get(element.groupId)!"
        :inert="hiddenGroups.has(element.groupId)"
        v-slot="{ members }"
      >
        <ScreenElement
          v-for="(member, i) in members" :key="member.id"
          :data-animation-member="member.id" inAnimationGroup
          :elementInfo="member" :elementIndex="i + 1" :animationIndex="animationIndex"
          :turnSlideToId="turnSlideToId" :manualExitFullscreen="manualExitFullscreen"
        />
      </AnimationGroup>
      <ScreenElement
        v-else-if="!element.groupId || !groups.has(element.groupId)"
        :elementInfo="element"
        :elementIndex="index + 1"
        :animationIndex="animationIndex"
        :turnSlideToId="turnSlideToId"
        :manualExitFullscreen="manualExitFullscreen"
      />
    </template>
  </div>
</template>

<script lang="ts" setup>
import { computed, provide } from 'vue'
import { storeToRefs } from 'pinia'
import { useSlidesStore } from '@/store'
import type { Slide } from '@/types/slides'
import { injectKeySlideId } from '@/types/injectKey'
import useSlideBackgroundStyle from '@/hooks/useSlideBackgroundStyle'

import { getAnimationGroups, getSlideAnimations, formatAnimations } from '@/utils/animation'
import AnimationGroup from '@/views/components/AnimationGroup.vue'
import ScreenElement from './ScreenElement.vue'

const props = defineProps<{
  slide: Slide
  scale: number
  animationIndex: number
  turnSlideToId: (id: string) => void
  manualExitFullscreen: () => void
}>()

const { viewportRatio, viewportSize, currentSlide } = storeToRefs(useSlidesStore())

const groups = computed(() => {
  const ids = new Set(props.slide.animations?.flatMap(item => item.groupId ? [item.groupId] : []))
  if (!ids.size) return new Map<string, Slide['elements']>()
  return new Map([...getAnimationGroups(props.slide.elements)].filter(([id]) => ids.has(id)))
})

const steps = computed(() => groups.value.size ? formatAnimations(getSlideAnimations(props.slide)) : [])
// 只计算组自己的入场/退场状态；不改变普通元素的放映逻辑。
const cursor = computed<number>(previous => currentSlide.value.id === props.slide.id ? props.animationIndex : previous ?? 0)
const hiddenGroups = computed(() => {
  const hidden = new Set<string>()
  const seen = new Set<string>()
  steps.value.forEach((step, index) => {
    for (const { groupId, type } of step.animations) {
      if (!groupId) continue
      if (!seen.has(groupId) && type === 'in') hidden.add(groupId)
      seen.add(groupId)
      if (index >= cursor.value) continue
      if (type === 'in') hidden.delete(groupId)
      else if (type === 'out') hidden.add(groupId)
    }
  })
  return hidden
})

const background = computed(() => props.slide.background)
const { backgroundStyle } = useSlideBackgroundStyle(background)

const slideId = computed(() => props.slide.id)
provide(injectKeySlideId, slideId)
</script>

<style lang="scss" scoped>
.screen-slide {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  overflow: hidden;
}
.screen-animation-group {
  pointer-events: none;
  :deep(.screen-element) { pointer-events: auto; }
  &[inert]:not(.animate__animated) { visibility: hidden; opacity: 0; }
}
.background {
  width: 100%;
  height: 100%;
  background-position: center;
  position: absolute;
}
</style>