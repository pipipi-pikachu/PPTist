import { computed, nextTick, onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useMainStore, useSlidesStore } from '@/store'
import type { PPTAnimation, PPTElement } from '@/types/slides'
import { ANIMATION_CLASS_PREFIX } from '@/configs/animation'
import { getAnimationGroups } from '@/utils/animation'

// 只等待本节点的 CSS 动画，不消费成员冒泡的事件。缺失的特效直接结束。
const playEffect = async (node: HTMLElement, animation: PPTAnimation, signal: AbortSignal) => {
  const classes = [`${ANIMATION_CLASS_PREFIX}animated`, `${ANIMATION_CLASS_PREFIX}${animation.effect}`]
  node.style.setProperty('--animate-duration', `${animation.duration}ms`)
  // 立即重放同名动画时，确保上一次移除 class 已生效。
  node.getBoundingClientRect()
  node.classList.add(...classes)
  const effect = node.getAnimations().find(item => 'animationName' in item && item.animationName === animation.effect)
  const cleanup = () => {
    node.classList.remove(...classes)
    node.style.removeProperty('--animate-duration')
  }
  signal.addEventListener('abort', cleanup, { once: true })
  if (effect) await effect.finished.catch(() => {})
  signal.removeEventListener('abort', cleanup)
  if (!signal.aborted) cleanup()
}

export default (viewport: Ref<HTMLElement | null>, elements: Ref<PPTElement[]>) => {
  const mainStore = useMainStore()
  const { animationPreview, hiddenElementIdList, activeElementIdList, activeGroupElementId } = storeToRefs(mainStore)
  const { currentSlide, currentSlideAnimations, formatedAnimations } = storeToRefs(useSlidesStore())
  const groups = computed(() => getAnimationGroups(elements.value))
  const previewGroupIds = shallowRef<string[]>([])
  const previewGroups = computed(() => {
    const byFirstMember = new Map<string, PPTElement[]>()
    for (const id of previewGroupIds.value) {
      const members = groups.value.get(id)
      if (members) byFirstMember.set(members[0].id, members)
    }
    return byFirstMember
  })

  const stopPreview = () => {
    if (animationPreview.value) mainStore.setAnimationPreview(null)
  }
  watch([currentSlide, () => currentSlide.value?.elements, hiddenElementIdList, activeElementIdList, activeGroupElementId], stopPreview, { flush: 'sync' })

  watch(animationPreview, async (request, _old, onCleanup) => {
    if (!request) return
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => {
      controller.abort()
      previewGroupIds.value = []
    })
    if (request.slideId !== currentSlide.value?.id) return stopPreview()
    const steps = request.animationId
      ? [currentSlideAnimations.value.filter(item => item.id === request.animationId)]
      : formatedAnimations.value.map(step => step.animations)
    for (const step of steps) {
      previewGroupIds.value = step.flatMap(item => item.groupId ? [item.groupId] : [])
      await nextTick()
      if (signal.aborted) return
      await Promise.all(step.map(async animation => {
        let node: HTMLElement | null | undefined
        if (animation.groupId) {
          node = viewport.value?.querySelector<HTMLElement>(`[data-preview-group="${CSS.escape(animation.groupId)}"]`)
        }
        else if (animation.elId && !hiddenElementIdList.value.includes(animation.elId)) {
          node = viewport.value?.querySelector<HTMLElement>(`#${CSS.escape(`editable-element-${animation.elId}`)} > [class^="editable-element-"]`)
        }
        if (node) await playEffect(node, animation, signal)
        if (!signal.aborted && animation.groupId) previewGroupIds.value = previewGroupIds.value.filter(id => id !== animation.groupId)
      }))
      if (signal.aborted) return
    }
    stopPreview()
  }, { flush: 'sync' })

  onBeforeUnmount(stopPreview)

  return {
    previewGroups,
    previewGroupIds,
    stopPreview,
  }
}
