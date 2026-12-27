import { nanoid } from 'nanoid'
import { SVGPathData } from 'svg-pathdata'
import type { AnimationTarget, PPTAnimation, PPTElement, Slide } from '@/types/slides'
import { getElementRange, getLineElementPath } from './element'

export interface FormatedAnimation {
  animations: PPTAnimation[]
  autoNext: boolean
}

export const getAnimationTargetKey = (target: AnimationTarget) => {
  return target.groupId !== undefined ? `group:${target.groupId}` : `element:${target.elId}`
}

// 只有连续的一组成员才能合并为一个动画层，否则会改变原有的遮挡关系。
export const getAnimationGroups = (elements: PPTElement[]) => {
  const groups = new Map<string, PPTElement[]>()
  const seen = new Set<string>()
  for (let i = 0; i < elements.length;) {
    const start = i++
    const id = elements[start].groupId
    if (!id) continue
    while (i < elements.length && elements[i].groupId === id) i++
    if (seen.has(id)) groups.delete(id)
    else if (i - start > 1) groups.set(id, elements.slice(start, i))
    seen.add(id)
  }
  return groups
}

export const getSlideAnimations = (slide?: Slide) => {
  if (!slide?.animations?.length) return []
  const ids = new Set(slide.elements.map(el => el.id))
  const groups = slide.animations.some(item => item.groupId) ? getAnimationGroups(slide.elements) : null
  return slide.animations.filter(item => item.groupId !== undefined
    ? groups?.has(item.groupId)
    : ids.has(item.elId))
}

// 同时触发的动画合并为一步；上一动画之后触发的动画标记为自动继续。
export const formatAnimations = (animations: PPTAnimation[]) => {
  const steps: FormatedAnimation[] = []
  for (const animation of animations) {
    const last = steps[steps.length - 1]
    if (last && animation.trigger === 'meantime') {
      const target = getAnimationTargetKey(animation)
      last.animations = last.animations.filter(item => getAnimationTargetKey(item) !== target)
      last.animations.push(animation)
    }
    else {
      if (last && animation.trigger === 'auto') last.autoNext = true
      steps.push({ animations: [animation], autoNext: false })
    }
  }
  return steps
}

// 计算动画自身的变换范围；有折点或曲率的线条不能只取两个端点。
export const getAnimationGroupRange = (members: PPTElement[], tableHeights?: Map<string, number>) => {
  const ranges = members.map(el => {
    if (el.type === 'line') {
      const { minX, maxX, minY, maxY } = new SVGPathData(getLineElementPath(el)).getBounds()
      return { minX: el.left + minX, maxX: el.left + maxX, minY: el.top + minY, maxY: el.top + maxY }
    }
    if (el.type === 'table') return getElementRange({ ...el, height: tableHeights?.get(el.id) ?? el.height })
    return getElementRange(el)
  })
  return {
    minX: Math.min(...ranges.map(range => range.minX)), maxX: Math.max(...ranges.map(range => range.maxX)),
    minY: Math.min(...ranges.map(range => range.minY)), maxY: Math.max(...ranges.map(range => range.maxY)),
  }
}

// 元素复制只携带完整组合的动画；来源页的其他元素动画不参与复制。
export const getCopiedGroupAnimations = (slide: Slide, elements: PPTElement[]) => {
  const animations = slide.animations?.filter(item => item.groupId !== undefined)
  if (!animations?.length) return []
  const ids = new Set(elements.map(el => el.id))
  const groups = getAnimationGroups(slide.elements)
  return animations.filter(item => groups.get(item.groupId!)?.every(el => ids.has(el.id)))
}

export const copyGroupAnimations = (animations: PPTAnimation[], groupIdMap: Record<string, string>) => {
  return animations.flatMap(item => item.groupId !== undefined
    ? [{ ...item, id: nanoid(10), groupId: groupIdMap[item.groupId] }] : [])
}
