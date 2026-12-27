import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { nanoid } from 'nanoid'
import { useMainStore, useSlidesStore } from '@/store'
import type { PPTElement } from '@/types/slides'
import message from '@/utils/message'
import useHistorySnapshot from '@/hooks/useHistorySnapshot'

export default () => {
  const mainStore = useMainStore()
  const slidesStore = useSlidesStore()
  const { activeElementIdList, activeElementList, handleElementId } = storeToRefs(mainStore)
  const { currentSlide } = storeToRefs(slidesStore)

  const { addHistorySnapshot } = useHistorySnapshot()

  /**
   * 判断当前选中的元素是否可以组合
   */
  const canCombine = computed(() => {
    if (activeElementList.value.length < 2) return false

    const firstGroupId = activeElementList.value[0].groupId
    if (!firstGroupId) return true

    const inSameGroup = activeElementList.value.every(el => el.groupId === firstGroupId)
    return !inSameGroup || currentSlide.value.elements.some(el => el.groupId === firstGroupId && !activeElementIdList.value.includes(el.id))
  })

  /**
   * 组合当前选中的元素：给当前选中的元素赋予一个相同的分组ID
   */
  const combineElements = () => {
    if (!canCombine.value) return
    const slide = currentSlide.value
    const selectedIds = new Set(activeElementIdList.value)
    const oldGroupIds = new Set(activeElementList.value.flatMap(el => el.groupId ? [el.groupId] : []))
    const remaining = slide.elements.filter(el => !selectedIds.has(el.id))
    const remainingCounts = new Map<string, number>()
    for (const { groupId } of remaining) {
      if (groupId && oldGroupIds.has(groupId)) remainingCounts.set(groupId, (remainingCounts.get(groupId) || 0) + 1)
    }

    // 只有完整并入的旧组才可能把动画带入新组；部分选中的组保留自己的身份。
    const animatedGroups = new Set<string>()
    for (const { groupId } of slide.animations || []) {
      if (groupId && oldGroupIds.has(groupId) && !remainingCounts.has(groupId)) animatedGroups.add(groupId)
    }
    if (animatedGroups.size > 1) {
      message.warning('所选的多个组合各自有动画，无法直接合并。')
      return
    }
    const [inheritedGroupId] = animatedGroups
    const groupId = inheritedGroupId || nanoid(10)
    const members = activeElementList.value.map(el => ({ ...el, groupId }))
    const newElementList = remaining.map(el => {
      if (!el.groupId || remainingCounts.get(el.groupId) !== 1) return el
      const member = { ...el }
      delete member.groupId
      return member
    })

    // 沿用原来最高选中成员的层级；若插入点会切开旧组，则移到该组上方。
    const highest = slide.elements.findIndex(el => el.id === members[members.length - 1].id)
    let insertLevel = highest - members.length + 1
    const lowerGroup = newElementList[insertLevel - 1]?.groupId
    while (lowerGroup && newElementList[insertLevel]?.groupId === lowerGroup) insertLevel++
    newElementList.splice(insertLevel, 0, ...members)

    const animations = slide.animations?.filter(item => item.groupId !== undefined
      ? remainingCounts.get(item.groupId) !== 1
      : !inheritedGroupId || !selectedIds.has(item.elId))
    const removed = animations?.length !== slide.animations?.length
    slidesStore.updateSlide({ elements: newElementList, ...(removed && { animations }) })
    mainStore.setActiveGroupElementId('')
    addHistorySnapshot()
  }

  /**
   * 取消组合元素：移除选中元素的分组ID
   */
  const uncombineElements = () => {
    const groupIds = new Set(activeElementList.value.flatMap(el => el.groupId ? [el.groupId] : []))
    if (!groupIds.size) return

    const slide = currentSlide.value
    const animations = slide.animations?.filter(item => !item.groupId || !groupIds.has(item.groupId))
    const removed = animations?.length !== slide.animations?.length
    const newElementList: PPTElement[] = JSON.parse(JSON.stringify(slide.elements))
    for (const element of newElementList) {
      if (element.groupId && groupIds.has(element.groupId)) delete element.groupId
    }
    slidesStore.updateSlide({ elements: newElementList, ...(removed && { animations }) })

    // 取消组合后，需要重置激活元素状态
    // 默认重置为当前正在操作的元素,如果不存在则重置为空
    const handleElementIdList = handleElementId.value ? [handleElementId.value] : []
    mainStore.setActiveElementIdList(handleElementIdList)
    mainStore.setActiveGroupElementId('')

    addHistorySnapshot()
  }

  return {
    canCombine,
    combineElements,
    uncombineElements,
  }
}