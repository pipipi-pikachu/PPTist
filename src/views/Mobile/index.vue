<template>
  <div class="mobile">
    <component 
      :is="currentComponent" 
      :changeMode="changeMode"
    ></component>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useSlidesStore } from '@/store'
import type { Mode } from '@/types/mobile'
import { findVisibleSlideIndex } from '@/utils/slide'
import message from '@/utils/message'

import MobileEditor from './MobileEditor/index.vue'
import MobilePlayer from './MobilePlayer.vue'
import MobilePreview from './MobilePreview.vue'

const slidesStore = useSlidesStore()
const { slides } = storeToRefs(slidesStore)
const mode = ref<Mode>('preview')

const changeMode = (_mode: Mode) => {
  if (_mode === 'player') {
    const index = findVisibleSlideIndex(slides.value, -1, 1)
    if (index === -1) return message.warning('没有可放映的幻灯片')
    slidesStore.updateSlideIndex(index)
  }
  mode.value = _mode
}

const currentComponent = computed(() => {
  const componentMap = {
    'editor': MobileEditor,
    'player': MobilePlayer,
    'preview': MobilePreview,
  }
  return componentMap[mode.value] || null
})
</script>

<style lang="scss" scoped>
.mobile {
  height: 100%;
}
</style>