import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useMainStore, useSlidesStore } from '@/store'
import type { AnimationTarget } from '@/types/slides'
import { getAnimationGroups } from '@/utils/animation'

export default () => {
  const { currentSlide } = storeToRefs(useSlidesStore())
  const { activeElementIdList, activeElementList, activeGroupElementId } = storeToRefs(useMainStore())
  const groups = computed(() => getAnimationGroups(currentSlide.value?.elements || []))

  const target = computed<AnimationTarget | null>(() => {
    const ids = activeElementIdList.value
    if (!ids.length) return null
    if (ids.length === 1 || activeGroupElementId.value) {
      const id = ids.length === 1 ? ids[0] : activeGroupElementId.value
      return activeElementList.value.some(el => el.id === id) ? { elId: id } : null
    }

    const groupId = activeElementList.value[0]?.groupId
    if (!groupId) return null
    const members = groups.value.get(groupId)
    if (!members || members.length !== ids.length || !members.every(el => ids.includes(el.id))) return null
    return { groupId }
  })

  return {
    target,
    groups,
  }
}
