<template>
  <div 
    class="thumbnails" :class="{ 'overview': overview }"
    @mousedown="() => setThumbnailsFocus(true)"
    v-click-outside="() => !overview && setThumbnailsFocus(false)"
  >
    <div class="overview-header" v-if="overview">
      <span>幻灯片总览 · 共 {{ slides.length }} 页<span v-if="selectedSlidesIndex.length > 1"> · 已选 {{ selectedSlidesIndex.length }} 页</span></span>
      <div class="return-btn" @click="setOverview(false)"><i-icon-park-outline:logout /> 返回编辑</div>
    </div>
    <div class="add-slide" v-else>
      <div class="btn" @click="createSlide()"><i-icon-park-outline:plus class="icon" />新幻灯片</div>
      <Popover trigger="click" placement="bottom-start" v-model:value="presetLayoutPopoverVisible" center>
        <template #content>
          <Templates 
            @select="slide => { createSlideByTemplate(slide); presetLayoutPopoverVisible = false }"
            @selectAll="({ slides, theme }) => { insertAllTemplates({ slides, theme }); presetLayoutPopoverVisible = false }"
          />
        </template>
        <div class="select-btn" :class="{ 'active': presetLayoutPopoverVisible }" v-tooltip="'预置模板'">
          <i-icon-park-outline:page class="layout-icon" />
          <i-icon-park-outline:down class="arrow" />
        </div>
      </Popover>
    </div>

    <Draggable 
      class="thumbnail-list"
      ref="thumbnailsRef"
      :modelValue="slides"
      :animation="200"
      :scroll="true"
      :scrollSensitivity="50"
      :disabled="!!editingSectionId"
      :selectedKeys="selectedSlidesIndex.map(index => slides[index].id)"
      handle=".thumbnail-item"
      multiDrag
      @start="handleDragStart"
      @end="handleDragEnd"
      itemKey="id"
      v-contextmenu="contextmenusThumbnails"
    >
      <template #item="{ element, index }">
        <div class="thumbnail-container">
          <div class="section-title"
            :data-section-id="element?.sectionTag?.id || ''"
            v-if="element.sectionTag || (hasSection && index === 0)" 
            v-contextmenu="contextmenusSection"
            @dblclick="() => editSection(element?.sectionTag?.id || '')"
          >
            <input 
              :id="`section-title-input-${element?.sectionTag?.id || 'default'}`" 
              type="text"
              :value="element?.sectionTag?.title || ''"
              placeholder="输入节名称"
              @blur="$event => saveSection($event)"
              @keydown.enter.stop="$event => saveSection($event)"
              v-if="editingSectionId === element?.sectionTag?.id || (index === 0 && editingSectionId === 'default')"
            >
            <span class="text" v-else>
              <div class="text-content">{{ element?.sectionTag ? (element?.sectionTag?.title || '无标题节') : '默认节' }}</div>
            </span>
          </div>
          <div
            class="thumbnail-item"
            :class="{
              'active': slideIndex === index,
              'selected': selectedSlidesIndex.includes(index),
            }"
            @mousedown="$event => handleClickSlideThumbnail($event, index)"
            @click="$event => handleThumbnailClick($event, index)"
            @dblclick="overview ? setOverview(false, index) : enterScreening()"
            v-contextmenu="contextmenusThumbnailItem"
          >
            <div class="label" :class="{ 'offset-left': index >= 99 }">{{ fillDigit(index + 1, 2) }}</div>
            <ThumbnailSlide class="thumbnail" :slide="element" :size="overview ? 220 : 120" :visible="index < slidesLoadLimit || (overview && index === slideIndex)" showHiddenMark />
  
            <div class="note-flag" v-if="element.notes && element.notes.length" @click="openNotesPanel(index)">{{ element.notes.length }}</div>
          </div>
        </div>
      </template>
    </Draggable>

    <div class="page-number" v-if="!overview" @click="setOverview(true)">
      <i-icon-park-outline:grid-four class="grid-icon" />
      <span>幻灯片 {{slideIndex + 1}} / {{slides.length}}</span>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, ref, watch, useTemplateRef } from 'vue'
import { storeToRefs } from 'pinia'
import { useMainStore, useSlidesStore, useKeyboardStore } from '@/store'
import type { Slide, SlideTheme } from '@/types/slides'
import type { DraggableEvent } from '@/types/draggable'
import { fillDigit } from '@/utils/common'
import { pasteCustomClipboardString } from '@/utils/clipboard'
import { isElementInViewport } from '@/utils/element'
import type { ContextmenuItem } from '@/components/Contextmenu/types'
import useSlideHandler from '@/hooks/useSlideHandler'
import useSectionHandler from '@/hooks/useSectionHandler'
import useScreening from '@/hooks/useScreening'
import useLoadSlides from '@/hooks/useLoadSlides'
import useAddSlidesOrElements from '@/hooks/useAddSlidesOrElements'

import ThumbnailSlide from '@/views/components/ThumbnailSlide/index.vue'
import Templates from './Templates.vue'
import Popover from '@/components/Popover.vue'
import Draggable from '@/components/Draggable.vue'

const mainStore = useMainStore()
const slidesStore = useSlidesStore()
const keyboardStore = useKeyboardStore()
const { selectedSlidesIndex: _selectedSlidesIndex, thumbnailsFocus } = storeToRefs(mainStore)
const { slides, slideIndex, currentSlide } = storeToRefs(slidesStore)
const { ctrlKeyState, shiftKeyState } = storeToRefs(keyboardStore)

const { slidesLoadLimit } = useLoadSlides()

const selectedSlidesIndex = computed(() => [...new Set([..._selectedSlidesIndex.value, slideIndex.value])]
  .filter(index => index >= 0 && index < slides.value.length).sort((a, b) => a - b))

const presetLayoutPopoverVisible = ref(false)
const overview = ref(false)
let sidebarScrollTop = 0

const hasSection = computed(() => {
  return slides.value.some(item => item.sectionTag)
})

const { addSlidesFromData } = useAddSlidesOrElements()

const {
  copySlide,
  pasteSlide,
  createSlide,
  createSlideByTemplate,
  copyAndPasteSlide,
  deleteSlide,
  allSelectedSlidesHidden,
  toggleSlideHidden,
  cutSlide,
  selectAllSlide,
  sortSlides,
  isEmptySlide,
} = useSlideHandler()

const {
  createSection,
  removeSection,
  removeAllSection,
  removeSectionSlides,
  updateSectionTitle,
} = useSectionHandler()

// 页面被切换时
const thumbnailsRef = useTemplateRef<InstanceType<typeof Draggable>>('thumbnailsRef')
const dragging = ref(false)
let pendingClickIndex: number | null = null
let pendingDeselect = false

// 按下后发生撤销、切页或选择变化，本次点击不能继续使用旧的选择上下文。
watch([slides, slideIndex, _selectedSlidesIndex], () => {
  pendingClickIndex = null
  pendingDeselect = false
}, { flush: 'sync' })

watch(slides, () => mainStore.updateSelectedSlidesIndex([]), { flush: 'sync' })
watch(() => slideIndex.value, () => {

  // 清除多选状态的幻灯片
  if (selectedSlidesIndex.value.length) {
    mainStore.updateSelectedSlidesIndex([])
  }

  // 检查当前页缩略图是否在可视范围，不在的话需要滚动到对应的位置
  nextTick(() => {
    const activeThumbnailRef: HTMLElement = thumbnailsRef.value?.$el?.querySelector('.thumbnail-item.active')
    if (thumbnailsRef.value && activeThumbnailRef && !isElementInViewport(activeThumbnailRef, thumbnailsRef.value.$el)) {
      setTimeout(() => {
        activeThumbnailRef.scrollIntoView({ behavior: 'smooth' })
      }, 100)
    }
  })
}, { immediate: true, flush: 'sync' })

// 切换页面
const changeSlideIndex = (index: number) => {
  if (!slides.value[index]) return
  mainStore.setActiveElementIdList([])

  if (slideIndex.value === index) return
  slidesStore.updateSlideIndex(index)
}

const setOverview = async (visible: boolean, index?: number) => {
  const list: HTMLElement | undefined = thumbnailsRef.value?.$el
  if (!list || dragging.value || overview.value === visible) return
  if (visible) {
    sidebarScrollTop = list.scrollTop
    presetLayoutPopoverVisible.value = false
    mainStore.setActiveElementIdList([])
    mainStore.setEditorareaFocus(false)
    setThumbnailsFocus(true)
  }
  else if (index !== undefined) {
    mainStore.updateSelectedSlidesIndex([])
    changeSlideIndex(index)
  }
  overview.value = visible
  await nextTick()
  if (!visible) list.scrollTop = sidebarScrollTop
  const active = list.querySelector<HTMLElement>('.thumbnail-item.active')
  if (active && !isElementInViewport(active, list)) active.scrollIntoView({ block: 'nearest' })
}

// 总览沿用缩略图快捷键，粘贴只接受幻灯片。
watch(overview, (visible, _, onCleanup) => {
  if (!visible) return
  const handlePaste = (event: ClipboardEvent) => {
    if (editingSectionId.value) return
    event.preventDefault()
    event.stopPropagation()
    const text = event.clipboardData?.getData('text/plain')
    if (!text) return
    const clipboardData = pasteCustomClipboardString(text)
    if (clipboardData?.type === 'slides') addSlidesFromData(clipboardData.data)
  }
  document.addEventListener('paste', handlePaste, true)
  onCleanup(() => document.removeEventListener('paste', handlePaste, true))
})

// 点击缩略图
const handleClickSlideThumbnail = (e: MouseEvent, index: number) => {
  if (editingSectionId.value) return
  dragging.value = false
  pendingClickIndex = null
  pendingDeselect = false

  const isMultiSelected = selectedSlidesIndex.value.length > 1

  if (isMultiSelected && selectedSlidesIndex.value.includes(index) && e.button !== 0) return

  // 按住Ctrl键，点选幻灯片，再次点击已选中的页面则取消选中
  // 如果被取消选中的页面刚好是当前激活页面，则需要从其他被选中的页面中选择第一个作为当前激活页面
  if (ctrlKeyState.value) {
    if (selectedSlidesIndex.value.includes(index)) {
      // Ctrl 取消选择只在确认是点击后执行，拖拽起点始终留在移动集合中。
      if (slideIndex.value === index && !isMultiSelected) return
      pendingClickIndex = index
      pendingDeselect = true
    }
    else {
      const newSelectedSlidesIndex = [...selectedSlidesIndex.value, index]
      mainStore.updateSelectedSlidesIndex(newSelectedSlidesIndex)
    }
  }
  // 按住Shift键，选择范围内的全部幻灯片
  else if (shiftKeyState.value) {
    if (slideIndex.value === index && !isMultiSelected) return

    let minIndex = Math.min(...selectedSlidesIndex.value)
    let maxIndex = index

    if (index < minIndex) {
      maxIndex = Math.max(...selectedSlidesIndex.value)
      minIndex = index
    }

    const newSelectedSlidesIndex = []
    for (let i = minIndex; i <= maxIndex; i++) newSelectedSlidesIndex.push(i)
    mainStore.updateSelectedSlidesIndex(newSelectedSlidesIndex)
  }
  // 正常切换页面
  else {
    // 已选项按下时保留多选用于拖拽，只有最终产生点击才收起多选。
    if (isMultiSelected && selectedSlidesIndex.value.includes(index)) {
      pendingClickIndex = index
      return
    }
    mainStore.updateSelectedSlidesIndex([])
    changeSlideIndex(index)
  }
}

const handleThumbnailClick = (event: MouseEvent, index: number) => {
  if (dragging.value || event.button !== 0 || pendingClickIndex !== index) return
  pendingClickIndex = null
  if (pendingDeselect) {
    pendingDeselect = false
    const indices = selectedSlidesIndex.value.filter(item => item !== index)
    if (!selectedSlidesIndex.value.includes(index) || !indices.length) return
    if (slideIndex.value === index) changeSlideIndex(indices[0])
    mainStore.updateSelectedSlidesIndex(indices)
    return
  }
  mainStore.updateSelectedSlidesIndex([])
  changeSlideIndex(index)
}

const handleDragStart = () => {
  dragging.value = true
  pendingClickIndex = null
  pendingDeselect = false
}

// 设置缩略图工具栏聚焦状态（只有聚焦状态下，该部分的快捷键才能生效）
const setThumbnailsFocus = (focus: boolean) => {
  if (dragging.value) return
  if (thumbnailsFocus.value === focus) return
  mainStore.setThumbnailsFocus(focus)

  if (!focus) {
    pendingClickIndex = null
    pendingDeselect = false
    mainStore.updateSelectedSlidesIndex([])
  }
}

// 拖拽调整顺序后进行数据的同步
const handleDragEnd = ({ newIndex, oldIndex, oldIndices, newIndices, keys, cancelled }: DraggableEvent) => {
  if (!cancelled) {
    sortSlides(newIndex, oldIndex, oldIndices, newIndices)
    const selectedIds = new Set(keys)
    const indices = slides.value.flatMap((slide, index) => selectedIds.has(slide.id) ? [index] : [])
    mainStore.updateSelectedSlidesIndex(indices.length > 1 ? indices : [])
  }
  // 原生拖拽后的 click 不应收起刚恢复的多选。
  setTimeout(() => dragging.value = false, 0)
}

// 打开批注面板
const openNotesPanel = (index: number) => {
  if (overview.value) setOverview(false, index)
  mainStore.setNotesPanelState(true)
}

const editingSectionId = ref('')

const editSection = (id: string) => {
  mainStore.setDisableHotkeysState(true)
  editingSectionId.value = id || 'default'

  nextTick(() => {
    const inputRef = document.querySelector(`#section-title-input-${id || 'default'}`) as HTMLInputElement
    inputRef.focus()
  })
}

const saveSection = (e: FocusEvent | KeyboardEvent) => {
  const title = (e.target as HTMLInputElement).value
  updateSectionTitle(editingSectionId.value, title)

  editingSectionId.value = ''
  mainStore.setDisableHotkeysState(false)
}

const insertAllTemplates = ({ slides, theme }: { slides: Slide[], theme: Partial<SlideTheme> }) => {
  if (isEmptySlide.value) slidesStore.setSlides(slides, theme)
  else addSlidesFromData(slides)
}

const contextmenusSection = (el: HTMLElement): ContextmenuItem[] => {
  const sectionId = el.dataset.sectionId!

  return [
    {
      text: '删除节',
      handler: () => removeSection(sectionId),
    },
    {
      text: '删除节和幻灯片',
      handler: () => {
        mainStore.setActiveElementIdList([])
        removeSectionSlides(sectionId)
      },
    },
    {
      text: '删除所有节',
      handler: removeAllSection,
    },
    {
      text: '重命名节',
      handler: () => editSection(sectionId),
    },
  ]
}

const { enterScreening, enterScreeningFromStart } = useScreening()

const contextmenusThumbnails = (): ContextmenuItem[] => {
  return [
    {
      text: '粘贴',
      subText: 'Ctrl + V',
      handler: pasteSlide,
    },
    {
      text: '全选',
      subText: 'Ctrl + A',
      handler: selectAllSlide,
    },
    {
      text: '新建页面',
      subText: 'Enter',
      handler: createSlide,
    },
    {
      text: '幻灯片放映',
      subText: 'F5',
      handler: enterScreeningFromStart,
    },
  ]
}

const contextmenusThumbnailItem = (): ContextmenuItem[] => {
  return [
    {
      text: '剪切',
      subText: 'Ctrl + X',
      handler: cutSlide,
    },
    {
      text: '复制',
      subText: 'Ctrl + C',
      handler: copySlide,
    },
    {
      text: '粘贴',
      subText: 'Ctrl + V',
      handler: pasteSlide,
    },
    {
      text: '全选',
      subText: 'Ctrl + A',
      handler: selectAllSlide,
    },
    { divider: true },
    {
      text: '新建页面',
      subText: 'Enter',
      handler: createSlide,
    },
    {
      text: '复制页面',
      subText: 'Ctrl + D',
      handler: copyAndPasteSlide,
    },
    {
      text: '删除页面',
      subText: 'Delete',
      handler: () => deleteSlide(),
    },
    {
      text: '增加节',
      handler: createSection,
      disable: !!currentSlide.value.sectionTag,
    },
    {
      text: allSelectedSlidesHidden.value ? '取消隐藏页面' : '隐藏页面',
      handler: toggleSlideHidden,
    },
    { divider: true },
    {
      text: '从当前放映',
      subText: 'Shift + F5',
      handler: enterScreening,
    },
  ]
}
</script>

<style lang="scss" scoped>
.thumbnails {
  border-right: solid 1px $borderColor;
  background-color: #fff;
  display: flex;
  flex-direction: column;
  user-select: none;
}
.add-slide {
  height: 40px;
  padding: 5px 6px;
  font-size: 12px;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  border-bottom: 1px solid $borderColor;
  cursor: pointer;

  .btn {
    flex: 1;
    min-width: 0;
    height: 30px;
    font-size: 14px;
    display: flex;
    justify-content: center;
    align-items: center;
    border-radius: $borderRadius;

    &:hover {
      background-color: #f4f5f7;
    }
  }
  .select-btn {
    width: 36px;
    height: 30px;
    margin-left: 5px;
    gap: 2px;
    padding-left: 4px;
    position: relative;
    display: flex;
    justify-content: center;
    align-items: center;
    color: $textColor;
    border-radius: $borderRadius;

    &::before {
      content: '';
      position: absolute;
      left: -3px;
      top: 8px;
      bottom: 8px;
      width: 1px;
      background-color: $borderColor;
    }

    &:hover {
      color: #525d69;
      background-color: #f1f3f5;
    }
    &.active {
      color: $themeColor;
      background-color: rgba($themeColor, .07);

      .arrow {
        transform: rotate(180deg);
      }
    }
    .layout-icon {
      font-size: 14px;
    }
    .arrow {
      font-size: 10px;
      transition: transform $transitionDelayFast;
    }
  }

  .icon {
    margin-right: 3px;
    font-size: 13px;
  }
}
.thumbnail-list {
  padding: 5px 0;
  flex: 1;
  overflow: auto;
}
.thumbnail-item {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 5px 0;
  position: relative;

  .thumbnail {
    border-radius: $borderRadius;
    outline: 2px solid rgba($color: $themeColor, $alpha: .15);
  }

  &.active {
    .label {
      color: $themeColor;
    }
    .thumbnail {
      outline-color: $themeColor;
    }
  }
  &.selected {
    .thumbnail {
      outline-color: $themeColor;
    }
    .note-flag {
      background-color: $themeColor;

      &::after {
        border-top-color: $themeColor;
      }
    }
  }

  .note-flag {
    width: 16px;
    height: 12px;
    border-radius: 1px;
    position: absolute;
    left: 8px;
    top: 13px;
    font-size: 8px;
    background-color: rgba($color: $themeColor, $alpha: .75);
    color: #fff;
    text-align: center;
    line-height: 12px;
    cursor: pointer;

    &::after {
      content: '';
      width: 0;
      height: 0;
      position: absolute;
      top: 10px;
      left: 4px;
      border: 4px solid transparent;
      border-top-color: rgba($color: $themeColor, $alpha: .75);
    }
  }
}
.label {
  font-size: 12px;
  color: #999;
  width: 20px;
  cursor: grab;

  &.offset-left {
    position: relative;
    left: -4px;
  }

  &:active {
    cursor: grabbing;
  }
}
.page-number {
  height: 40px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  border-top: 1px solid $borderColor;
  color: #666;
  cursor: pointer;

  .grid-icon {
    font-size: 13px;
  }
  span {
    line-height: 1.1;
  }
  &:hover {
    background: $lightGray;
    color: $themeColor;
  }
}
.overview-header {
  height: 50px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  border-bottom: 1px solid $borderColor;
  font-size: 13px;

  .return-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;

    &:hover {
      color: $themeColor;
    }
  }
}
.thumbnails.overview {
  width: 100%;
  position: fixed;
  inset: 0;
  z-index: 4900;
  border: 0;

  .thumbnail-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, 220px);
    align-content: start;
    justify-content: center;
    gap: 24px;
    padding: 24px;
    background: $lightGray;
  }
  .thumbnail-container {
    position: relative;
  }
  .thumbnail-item {
    flex-direction: column-reverse;
    align-items: flex-start;
    gap: 6px;
    padding: 0;
  }
  .label {
    position: static;
  }
  .section-title {
    max-width: calc(100% - 40px);
    height: auto;
    position: absolute;
    bottom: 0;
    right: 0;
    padding: 0;
    z-index: 1;
  }
  .note-flag {
    top: 5px;
    left: 5px;
  }
}
.section-title {
  height: 26px;
  font-size: 12px;
  padding: 6px 8px 2px 18px;
  color: #555;

  &.contextmenu-active {
    color: $themeColor;

    .text::before {
      border-bottom-color: $themeColor;
      border-right-color: $themeColor;
    }
  }

  .text {
    display: flex;
    align-items: center;
    position: relative;

    &::before {
      content: '';
      width: 0;
      height: 0;
      border-top: 3px solid transparent;
      border-left: 3px solid transparent;
      border-bottom: 3px solid #555;
      border-right: 3px solid #555;
      margin-right: 5px;
    }

    .text-content {
      display: inline-block;
      @include ellipsis-oneline();
    }
  }

  input {
    width: 100%;
    border: 0;
    outline: 0;
    padding: 0;
    font-size: 12px;
  }
}
</style>