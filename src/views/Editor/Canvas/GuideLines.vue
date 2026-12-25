<template>
  <div class="guide-lines" ref="layerRef" :class="{ 'interactive': interactive }" :style="{ color: guideColor }"
    @mousedown.left.stop
    @dblclick.stop
    @pointermove="dragGuide"
    @pointerup="endDrag"
    @pointercancel="endDrag"
    @lostpointercapture="endDrag"
  >
    <div v-for="guide in guideLinePositions" :key="guide.id" class="guide"
      :class="[guide.axis === 'x' ? 'vertical' : 'horizontal', { 'pending-delete': pendingDeleteId === guide.id }]"
      :style="{ [guide.axis === 'x' ? 'left' : 'top']: guide.position * canvasScale + 'px' }"
      @pointerdown.left.prevent="startDrag($event, guide.id, guide.axis, guide.position)"
    ></div>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, useTemplateRef } from 'vue'
import tinycolor from 'tinycolor2'
import { storeToRefs } from 'pinia'
import { useMainStore, useSlidesStore } from '@/store'

defineProps<{ interactive: boolean }>()

const mainStore = useMainStore()
const { canvasScale, gridLineSize, guideLinePositions } = storeToRefs(mainStore)
const { currentSlide, viewportSize, viewportRatio } = storeToRefs(useSlidesStore())
const layerRef = useTemplateRef<HTMLElement>('layerRef')
const pendingDeleteId = ref('')
const guideColor = computed(() => tinycolor.mostReadable(currentSlide.value?.background?.color || '#fff', ['#000', '#fff']).toHexString())

type Axis = 'x' | 'y'
let drag: { id: string; axis: Axis; pointerId: number; offset: number; lastPosition: number; copyStart: number | null } | null = null

const getPosition = (e: PointerEvent, axis: Axis) => {
  const rect = layerRef.value!.getBoundingClientRect()
  return (axis === 'x' ? e.clientX - rect.left : e.clientY - rect.top) / canvasScale.value
}

const startDrag = (e: PointerEvent, id: string, axis: Axis, position: number) => {
  if (drag) return
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  const pointerPosition = getPosition(e, axis)
  drag = {
    id, axis, pointerId: e.pointerId,
    offset: pointerPosition - position,
    lastPosition: pointerPosition,
    copyStart: e.ctrlKey || e.metaKey ? position : null,
  }
}

const dragGuide = (e: PointerEvent) => {
  if (!drag || drag.pointerId !== e.pointerId) return
  const { axis, offset } = drag
  const limit = axis === 'x' ? viewportSize.value : viewportSize.value * viewportRatio.value
  const pointerPosition = getPosition(e, axis)
  if (pointerPosition === drag.lastPosition) return
  drag.lastPosition = pointerPosition
  const targetPosition = pointerPosition - offset
  let position = Math.max(0, Math.min(targetPosition, limit))
  if (gridLineSize.value && position > 0 && position < limit) {
    const nearest = Math.round(position / gridLineSize.value) * gridLineSize.value
    if (nearest <= limit && Math.abs(nearest - position) < 5) position = nearest
  }
  if (drag.copyStart !== null) {
    // 沿移动方向拖出 5px 才创建副本，后续移动只更新副本。
    if (Math.abs(targetPosition - drag.copyStart) * canvasScale.value < 5 || position === drag.copyStart) return
    drag.id = mainStore.addGuideLine(axis, position)
    drag.copyStart = null
  }
  else mainStore.setGuideLinePosition(drag.id, position)

  const margin = 6 / canvasScale.value
  const outside = targetPosition < -margin || targetPosition > limit + margin
  const { id } = drag
  pendingDeleteId.value = outside && mainStore.guideLines.some(guide => guide.axis === axis && guide.id !== id) ? id : ''
}

const endDrag = (e: PointerEvent) => {
  if (!drag || drag.pointerId !== e.pointerId) return
  if (e.type === 'pointerup') {
    dragGuide(e)
    if (pendingDeleteId.value) mainStore.removeGuideLine(pendingDeleteId.value)
  }
  pendingDeleteId.value = ''
  drag = null
}
</script>

<style lang="scss" scoped>
.guide-lines {
  @include absolute-0();
  z-index: 99;
  pointer-events: none;

  &.interactive .guide {
    pointer-events: auto;
  }
}
.guide {
  position: absolute;
  touch-action: none;

  &::after {
    content: '';
    position: absolute;
    border: 0 dashed currentColor;
  }
  &.pending-delete {
    opacity: .35;
  }
  &.horizontal {
    left: 0;
    width: 100%;
    height: 7px;
    margin-top: -3px;
    cursor: ns-resize;

    &::after {
      top: 3px;
      width: 100%;
      border-top-width: 1px;
    }
  }
  &.vertical {
    top: 0;
    height: 100%;
    width: 7px;
    margin-left: -3px;
    cursor: ew-resize;

    &::after {
      left: 3px;
      height: 100%;
      border-left-width: 1px;
    }
  }
}
</style>
