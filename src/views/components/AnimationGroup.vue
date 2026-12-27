<template>
  <div class="animation-group" ref="groupRef" :style="{
    left: range.minX + 'px',
    top: range.minY + 'px',
    width: range.maxX - range.minX + 'px',
    height: range.maxY - range.minY + 'px',
  }">
    <div class="group-content" :style="{ left: -range.minX + 'px', top: -range.minY + 'px' }">
      <slot :members="members" />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, shallowRef, useTemplateRef, watchPostEffect } from 'vue'
import type { PPTElement } from '@/types/slides'
import { getAnimationGroupRange } from '@/utils/animation'

const props = defineProps<{
  members: PPTElement[]
}>()

const groupRef = useTemplateRef<HTMLElement>('groupRef')
const tableHeights = shallowRef(new Map<string, number>())
const range = computed(() => getAnimationGroupRange(props.members, tableHeights.value))

// 表格高度由内容决定。读取布局高度，而不是受画布缩放和动画影响的屏幕高度。
watchPostEffect(onCleanup => {
  const root = groupRef.value
  if (!root || !props.members.some(el => el.type === 'table')) return
  const tables = root.querySelectorAll<HTMLElement>('.base-element-table')
  const measure = () => {
    const heights = new Map<string, number>()
    for (const table of tables) {
      const id = table.closest<HTMLElement>('[data-animation-member]')?.dataset.animationMember
      const height = parseFloat(getComputedStyle(table).height)
      if (id && height > 0) heights.set(id, height)
    }
    tableHeights.value = heights
  }
  measure()
  const observer = new ResizeObserver(measure)
  for (const table of tables) observer.observe(table)
  onCleanup(() => observer.disconnect())
})
</script>

<style lang="scss" scoped>
.animation-group, .group-content {
  position: absolute;
}
</style>
