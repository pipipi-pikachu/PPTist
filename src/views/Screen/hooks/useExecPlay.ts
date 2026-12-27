import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { throttle } from 'lodash'
import { storeToRefs } from 'pinia'
import { useSlidesStore } from '@/store'
import { KEYS } from '@/configs/hotkey'
import { ANIMATION_CLASS_PREFIX } from '@/configs/animation'
import message from '@/utils/message'
import { findVisibleSlideIndex } from '@/utils/slide'
import type { PPTAnimation, Slide } from '@/types/slides'

const AUDIENCE_SYNC_CHANNEL = 'pptist-audience-sync'

type SyncMessage =
  | { type: 'EXEC_NEXT' }
  | { type: 'EXEC_PREV' }
  | { type: 'TURN_TO_INDEX'; index: number }
  | { type: 'TURN_TO_ID'; id: string }
  | { type: 'REQUEST_STATE' }
  | { type: 'INIT_STATE'; slideIndex: number; animationIndex: number; slides: Slide[]; viewportSize: number; viewportRatio: number }
  | { type: 'REQUEST_WRITING_BOARD' }
  | { type: 'WRITING_BOARD_UPDATE'; dataURL: string; blackboard: boolean }
  | { type: 'WRITING_BOARD_CLOSE' }
  | { type: 'LASER_PEN_MOVE'; x: number; y: number }
  | { type: 'LASER_PEN_OFF' }
  | { type: 'EXIT' }

export default () => {
  const slidesStore = useSlidesStore()
  const { slides, slideIndex, formatedAnimations, viewportSize, viewportRatio } = storeToRefs(slidesStore)

  const isAudienceMode = new URLSearchParams(window.location.search).get('mode') === 'audience'

  // 非观众模式：创建广播频道，向观众视图发送指令并响应状态请求
  let syncChannel: BroadcastChannel | null = null
  if (!isAudienceMode) {
    syncChannel = new BroadcastChannel(AUDIENCE_SYNC_CHANNEL)
    syncChannel.onmessage = ({ data }: MessageEvent<SyncMessage>) => {
      if (data.type === 'REQUEST_STATE') {
        syncChannel!.postMessage({
          type: 'INIT_STATE',
          slideIndex: slideIndex.value,
          animationIndex: animationIndex.value,
          viewportSize: viewportSize.value,
          viewportRatio: viewportRatio.value,
          slides: JSON.parse(JSON.stringify(slides.value)),
        } as SyncMessage)
      }
    }
  }

  // 当前页的元素动画执行到的位置
  const animationIndex = ref(0)

  // 动画执行状态
  const inAnimation = ref(false)
  let animationBatch = 0
  const elementBatches = new WeakMap<HTMLElement, number>()

  const changeSlideIndex = (index: number) => {
    if (inAnimation.value && hasGroupAnimations.value) {
      document.querySelectorAll<HTMLElement>('.slide-item.current .screen-animation-group.animate__animated').forEach(node => {
        node.getAnimations().forEach(animation => animation.cancel())
        node.classList.remove(...Array.from(node.classList).filter(name => name.startsWith(ANIMATION_CLASS_PREFIX)))
        node.style.removeProperty('--animate-duration')
      })
    }
    animationBatch++
    inAnimation.value = false
    slidesStore.updateSlideIndex(index)
    if (hasGroupAnimations.value && !isAudienceMode) {
      nextTick(() => {
        if (slideIndex.value === index && !animationIndex.value) startFirstAnimation()
      })
    }
  }

  const prevVisibleIndex = computed(() => findVisibleSlideIndex(slides.value, slideIndex.value, -1))
  const nextVisibleIndex = computed(() => findVisibleSlideIndex(slides.value, slideIndex.value, 1))

  const hasGroupAnimations = computed(() => formatedAnimations.value.some(step => step.animations.some(item => item.groupId)))

  // 最小已播放页面索引
  const playedSlidesMinIndex = ref(slideIndex.value)

  const getAnimationNode = (animation: PPTAnimation) => {
    const page = document.querySelector('.screen-slide-list > .slide-item.current .screen-slide')
    if (animation.groupId !== undefined) return page?.querySelector<HTMLElement>(`[data-animation-group="${CSS.escape(animation.groupId)}"]`)
    return page?.querySelector<HTMLElement>(`#${CSS.escape('screen-element-' + animation.elId)} [class^=base-element-]`)
  }

  // 执行元素动画
  const runAnimation = () => {
    // 正在执行动画时，禁止其他新的动画开始
    if (inAnimation.value) return

    const { animations, autoNext } = formatedAnimations.value[animationIndex.value]
    animationIndex.value += 1
    if (hasGroupAnimations.value) syncChannel?.postMessage({ type: 'EXEC_NEXT' } as SyncMessage)

    // 标记开始执行动画
    const batch = ++animationBatch
    inAnimation.value = true

    let endAnimationCount = 0

    // 依次执行该位置中的全部动画
    for (const animation of animations) {
      const elRef = getAnimationNode(animation)
      if (!elRef) {
        endAnimationCount += 1
        continue
      }

      const animationName = `${ANIMATION_CLASS_PREFIX}${animation.effect}`
      const replay = elRef.classList.contains(animationName)

      // 执行动画前先清除原有的动画状态（如果有）
      elRef.style.removeProperty('--animate-duration')
      for (const classname of elRef.classList) {
        if (classname.indexOf(ANIMATION_CLASS_PREFIX) !== -1) elRef.classList.remove(classname, `${ANIMATION_CLASS_PREFIX}animated`)
      }
      // 快速跳回时节点可能仍在播放同名动画，先让浏览器应用移除后的样式再重播。
      if (replay) elRef.getBoundingClientRect()

      // 执行动画
      elementBatches.set(elRef, batch)
      elRef.style.setProperty('--animate-duration', `${animation.duration}ms`)
      elRef.classList.add(animationName, `${ANIMATION_CLASS_PREFIX}animated`)

      // 执行动画结束，将“退场”以外的动画状态清除
      const handleAnimationEnd = (event: AnimationEvent) => {
        if (event.target !== elRef) return
        elRef.removeEventListener('animationend', handleAnimationEnd)
        if (elementBatches.get(elRef) !== batch) return
        if (animation.type !== 'out' || animation.groupId) {
          elRef.style.removeProperty('--animate-duration')
          elRef.classList.remove(animationName, `${ANIMATION_CLASS_PREFIX}animated`)
        }
        // 离开本页后只清理原元素的样式，不再解锁或续播当前页。
        if (batch !== animationBatch) return

        // 判断该位置上的全部动画都已经结束后，标记动画执行完成，并尝试继续向下执行（如果有需要）
        endAnimationCount += 1
        if (endAnimationCount === animations.length) {
          inAnimation.value = false
          if (autoNext && !(hasGroupAnimations.value && isAudienceMode)) runAnimation()
        }
      }
      elRef.addEventListener('animationend', handleAnimationEnd)
    }
  }

  const startFirstAnimation = () => {
    if (hasGroupAnimations.value && isAudienceMode) return
    const firstAnimations = formatedAnimations.value[0]
    if (firstAnimations && firstAnimations.animations.length) {
      const autoExecFirstAnimations = firstAnimations.animations.every(item => item.trigger === 'auto' || item.trigger === 'meantime')
      if (autoExecFirstAnimations) runAnimation()
    }
  }
  onMounted(startFirstAnimation)

  // 恢复已执行过的退场动画的 DOM 终态（用于观众视图初始化同步）
  // 入场动画的可见性由 animationIndex + needWaitAnimation 计算属性控制，无须额外处理
  // 强调动画无持久效果，也无须处理
  const restoreAnimationState = (targetIndex: number) => {
    for (let i = 0; i < targetIndex && i < formatedAnimations.value.length; i++) {
      const { animations } = formatedAnimations.value[i]
      for (const animation of animations) {
        if (animation.groupId || animation.type !== 'out') continue
        const elRef = getAnimationNode(animation)
        if (!elRef) continue
        const animationName = `${ANIMATION_CLASS_PREFIX}${animation.effect}`
        elRef.style.setProperty('--animate-duration', '0ms')
        elRef.classList.add(animationName, `${ANIMATION_CLASS_PREFIX}animated`)
      }
    }
  }

  // 撤销元素动画，除了将索引前移外，还需要清除动画状态
  const revokeAnimation = () => {
    if (hasGroupAnimations.value) animationBatch++
    animationIndex.value -= 1
    const { animations } = formatedAnimations.value[animationIndex.value]

    for (const animation of animations) {
      const elRef = getAnimationNode(animation)
      if (!elRef) continue
      
      elRef.style.removeProperty('--animate-duration')
      for (const classname of elRef.classList) {
        if (classname.indexOf(ANIMATION_CLASS_PREFIX) !== -1) elRef.classList.remove(classname, `${ANIMATION_CLASS_PREFIX}animated`)
      }
    }

    // 如果撤销时该位置有且仅有强调动画，则继续执行一次撤销
    if (animations.every(item => item.type === 'attention')) execPrev(false)
  }

  // 关闭自动播放
  const autoPlayTimer = ref(0)
  const closeAutoPlay = () => {
    if (autoPlayTimer.value) {
      clearInterval(autoPlayTimer.value)
      autoPlayTimer.value = 0
    }
  }
  onUnmounted(closeAutoPlay)

  // 循环放映
  const loopPlay = ref(false)
  const setLoopPlay = (loop: boolean) => {
    loopPlay.value = loop
  }

  const firstVisibleIndex = computed(() => findVisibleSlideIndex(slides.value, -1, 1))
  const lastVisibleIndex = computed(() => findVisibleSlideIndex(slides.value, slides.value.length, -1))

  const throttleMassage = throttle(function(msg) {
    message.success(msg)
  }, 1000, { leading: true, trailing: false })

  // 向上/向下播放
  // 遇到元素动画时，优先执行动画播放，无动画则执行翻页
  // 向上播放遇到动画时，仅撤销到动画执行前的状态，不需要反向播放动画
  // 撤回到上一页时，若该页从未播放过（意味着不存在动画状态），需要将动画索引置为最小值（初始状态），否则置为最大值（最终状态）
  const execPrev = (broadcast = true) => {
    if (broadcast) syncChannel?.postMessage({ type: 'EXEC_PREV' } as SyncMessage)
    if (formatedAnimations.value.length && animationIndex.value > 0) {
      revokeAnimation()
    }
    else if (prevVisibleIndex.value !== -1) {
      changeSlideIndex(prevVisibleIndex.value)
      if (slideIndex.value < playedSlidesMinIndex.value) {
        animationIndex.value = 0
        playedSlidesMinIndex.value = slideIndex.value
      }
      else animationIndex.value = formatedAnimations.value.length
    }
    else {
      if (loopPlay.value && lastVisibleIndex.value !== -1) turnSlideToIndex(lastVisibleIndex.value)
      else throttleMassage('已经是第一页了')
    }
    inAnimation.value = false
  }
  const execNext = () => {
    // 有组动画的页面由主屏在批次实际开始时广播，观众中途加入也能跟上自动续播。
    if (!hasGroupAnimations.value || animationIndex.value >= formatedAnimations.value.length) syncChannel?.postMessage({ type: 'EXEC_NEXT' } as SyncMessage)
    if (hasGroupAnimations.value && isAudienceMode) inAnimation.value = false
    if (formatedAnimations.value.length && animationIndex.value < formatedAnimations.value.length) {
      runAnimation()
    }
    else if (nextVisibleIndex.value !== -1) {
      changeSlideIndex(nextVisibleIndex.value)
      animationIndex.value = 0
    }
    else {
      if (loopPlay.value && firstVisibleIndex.value !== -1) turnSlideToIndex(firstVisibleIndex.value)
      else {
        throttleMassage('已经是最后一页了')
        closeAutoPlay()
      }
      inAnimation.value = false
    }
  }

  // 自动播放
  const autoPlayInterval = ref(2500)
  const autoPlay = () => {
    closeAutoPlay()
    message.success('开始自动放映')
    autoPlayTimer.value = setInterval(execNext, autoPlayInterval.value)
  }

  const setAutoPlayInterval = (interval: number) => {
    closeAutoPlay()
    autoPlayInterval.value = interval
    autoPlay()
  }

  // 鼠标滚动翻页
  const mousewheelListener = throttle(function(e: WheelEvent) {
    if (e.deltaY < 0) execPrev()
    else if (e.deltaY > 0) execNext()
  }, 500, { leading: true, trailing: false })

  // 触摸屏上下滑动翻页
  const touchInfo = ref<{ x: number; y: number; } | null>(null)

  const touchStartListener = (e: TouchEvent) => {
    touchInfo.value = {
      x: e.changedTouches[0].pageX,
      y: e.changedTouches[0].pageY,
    }
  }
  const touchEndListener = (e: TouchEvent) => {
    if (!touchInfo.value) return

    const offsetX = Math.abs(touchInfo.value.x - e.changedTouches[0].pageX)
    const offsetY = e.changedTouches[0].pageY - touchInfo.value.y

    if ( Math.abs(offsetY) > offsetX && Math.abs(offsetY) > 50 ) {
      touchInfo.value = null

      if (offsetY > 0) execPrev()
      else execNext()
    }
  }

  // 快捷键翻页
  const keydownListener = throttle(function(e: KeyboardEvent) {
    const key = e.key.toUpperCase()

    if (key === KEYS.UP || key === KEYS.LEFT || key === KEYS.PAGEUP) execPrev()
    else if (
      key === KEYS.DOWN || 
      key === KEYS.RIGHT ||
      key === KEYS.SPACE || 
      key === KEYS.ENTER ||
      key === KEYS.PAGEDOWN
    ) execNext()
  }, 500, { leading: true, trailing: false })

  onMounted(() => {
    if (!isAudienceMode) document.addEventListener('keydown', keydownListener)
  })
  onUnmounted(() => {
    if (!isAudienceMode) document.removeEventListener('keydown', keydownListener)
    syncChannel?.close()
  })

  // 切换到上一张/下一张可见幻灯片（无视元素的入场动画）
  const turnPrevSlide = () => {
    if (prevVisibleIndex.value !== -1) turnSlideToIndex(prevVisibleIndex.value)
  }
  const turnNextSlide = () => {
    if (nextVisibleIndex.value !== -1) turnSlideToIndex(nextVisibleIndex.value)
  }

  // 切换幻灯片到指定的页面
  const turnSlideToIndex = (index: number) => {
    syncChannel?.postMessage({ type: 'TURN_TO_INDEX', index } as SyncMessage)
    changeSlideIndex(index)
    animationIndex.value = 0
  }
  const turnSlideToId = (id: string) => {
    const index = slides.value.findIndex(slide => slide.id === id)
    if (index !== -1) {
      syncChannel?.postMessage({ type: 'TURN_TO_ID', id } as SyncMessage)
      changeSlideIndex(index)
      animationIndex.value = 0
    }
  }

  // 激光笔状态与位置广播
  const laserPen = ref(false)

  const handleLaserMove = (e: MouseEvent) => {
    const slideEl = document.querySelector('.screen-slide-list .slide-item.current .slide-content') as HTMLElement | null
    if (!slideEl) return
    const rect = slideEl.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    const y = (e.clientY - rect.top) / rect.height
    syncChannel?.postMessage({ type: 'LASER_PEN_MOVE', x, y } as SyncMessage)
  }

  // 节流版本的 handleLaserMove
  const throttledHandleLaserMove = throttle(handleLaserMove, 30, { leading: true, trailing: true })

  watch(laserPen, active => {
    if (active) {
      document.addEventListener('mousemove', throttledHandleLaserMove)
    }
    else {
      document.removeEventListener('mousemove', throttledHandleLaserMove)
      syncChannel?.postMessage({ type: 'LASER_PEN_OFF' } as SyncMessage)
    }
  })

  const broadcastExit = () => {
    syncChannel?.postMessage({ type: 'EXIT' } as SyncMessage)
  }

  return {
    autoPlayTimer,
    autoPlayInterval,
    setAutoPlayInterval,
    autoPlay,
    closeAutoPlay,
    loopPlay,
    setLoopPlay,
    mousewheelListener,
    touchStartListener,
    touchEndListener,
    prevVisibleIndex,
    nextVisibleIndex,
    firstVisibleIndex,
    lastVisibleIndex,
    turnPrevSlide,
    turnNextSlide,
    turnSlideToIndex,
    turnSlideToId,
    execPrev,
    execNext,
    animationIndex,
    restoreAnimationState,
    laserPen,
    broadcastExit,
  }
}
