<template>
  <div class="toolbar-content">
    <button class="toolbar-btn" @click="clipImage()">
      <i-icon-park-outline:tailoring class="icon" />
      <span>裁剪</span>
    </button>
    <ButtonGroup passive>
      <FileInput @change="files => replaceImage(files)">
        <button class="toolbar-btn">
          <i-icon-park-outline:transform class="icon" />
          <span>替换</span>
        </button>
      </FileInput>
      <Popover trigger="click" v-model:value="replaceMenuVisible">
        <template #content>
          <FileInput @change="files => { replaceImage(files, 'keepFrame'); replaceMenuVisible = false }">
            <PopoverMenuItem>替换并保持尺寸</PopoverMenuItem>
          </FileInput>
        </template>
        <button class="toolbar-btn arrow" aria-label="更多图片替换方式"><i-icon-park-outline:down /></button>
      </Popover>
    </ButtonGroup>
  </div>
</template>

<script lang="ts" setup>
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useMainStore } from '@/store'
import type { PPTImageElement } from '@/types/slides'
import useImageHandler from '@/hooks/useImageHandler'

import ButtonGroup from '@/components/ButtonGroup.vue'
import FileInput from '@/components/FileInput.vue'
import Popover from '@/components/Popover.vue'
import PopoverMenuItem from '@/components/PopoverMenuItem.vue'

defineProps<{
  elementInfo: PPTImageElement
}>()

const mainStore = useMainStore()
const { handleElementId } = storeToRefs(mainStore)
const { replaceImage } = useImageHandler()
const replaceMenuVisible = ref(false)

const clipImage = () => {
  mainStore.setClipingImageElementId(handleElementId.value)
}

</script>

<style lang="scss" scoped>
.toolbar-content {
  width: max-content;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  gap: 4px;
}
.toolbar-btn {
  min-width: 30px;
  height: 30px;
  flex-shrink: 0;
  padding: 0 5px;
  border: 0;
  color: $textColor;
  background-color: transparent;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  white-space: nowrap;
  border-radius: $borderRadius;
  cursor: pointer;

  &.arrow {
    min-width: 20px;
    padding: 0 2px;
  }
  &:hover {
    background-color: $lightGray;
  }

  .icon {
    flex-shrink: 0;
    font-size: 16px;
  }
  span {
    flex-shrink: 0;
    font-size: 12px;
    margin-left: 5px;
  }
}
</style>
