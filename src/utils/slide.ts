import type { Slide } from '@/types/slides'

// 返回文稿中的原始索引，不改变编辑器和页面跳转使用的页码。
export const findVisibleSlideIndex = (slides: Slide[], fromIndex: number, step: 1 | -1) => {
  for (let i = fromIndex + step; i >= 0 && i < slides.length; i += step) {
    if (!slides[i].hidden) return i
  }
  return -1
}
