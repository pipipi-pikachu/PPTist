import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { escapeRegExp, groupBy } from 'lodash'
import { useMainStore, useSlidesStore, useSnapshotStore } from '@/store'
import useHistorySnapshot from '@/hooks/useHistorySnapshot'
import message from '@/utils/message'
import { getHiddenTableCells } from '@/utils/table'
import { parseTextBoxContent } from '@/utils/prosemirror'

interface SearchTextResult {
  elType: 'text' | 'shape'
  slideId: string
  elId: string
}
interface SearchTableResult {
  elType: 'table'
  slideId: string
  elId: string
  cellIndex: [number, number]
}

type SearchTarget = SearchTextResult | SearchTableResult
type SearchResult = SearchTarget & { html: string; matches: SearchMatch[] }
type Modifiers = 'g' | 'gi'

interface TextRange {
  start: number
  end: number
}

interface SearchMatch extends TextRange {
  sourceStart: number
  sourceEnd: number
}

const readBody = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

// 画布和表格使用 textContent 坐标。文本框源正文还要跳过编辑器忽略的标签，
// 并给 <br> 留一个位置：它可能被解析为空格，替换该空格时应移除原 <br>。
const getTextNodes = (root: Element, textBoxSource: boolean) => {
  const filter = textBoxSource ? NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT : NodeFilter.SHOW_TEXT
  const walker = document.createTreeWalker(root, filter, {
    acceptNode: node => node.nodeType === Node.ELEMENT_NODE && (node as Element).matches('script, style, head, title, noscript, object, img')
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  })
  const nodes: { node: ChildNode; start: number; end: number }[] = []
  let pos = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.nodeType === Node.TEXT_NODE ? (node as Text).length : Number(node.nodeName === 'BR')
    if (!length) continue
    nodes.push({ node: node as ChildNode, start: pos, end: pos + length })
    pos += length
  }
  return nodes
}

const getSearchMatches = (html: string, regex: RegExp, table: boolean): SearchMatch[] => {
  const root = readBody(html)
  // 表格保留空白；文本框、形状则走和画布相同的段落、列表和空白解析规则。
  const text = table ? root.textContent || '' : parseTextBoxContent(root).textContent
  const matches: SearchMatch[] = []
  for (const match of text.matchAll(regex)) {
    if (!match[0].length) continue
    const start = match.index!, end = start + match[0].length
    matches.push({ start, end, sourceStart: start, sourceEnd: end })
  }
  if (table || !matches.length) return matches
  const source = getTextNodes(root, true).map(({ node }) => node.nodeName === 'BR' ? '\n' : node.textContent).join('')
  if (source === text) return matches

  // 两份正文按 UTF-16 字符对齐，而不是按第几次命中对齐。画布上的一个空格
  // 可以对应多个源字符（包括跨样式的空白），NBSP 等非折叠字符仍精确对应。
  const whitespace = /[ \t\r\n\f]/
  let pos = 0, index = 0
  for (let i = 0; i < text.length; i++) {
    let start = pos
    while (pos < source.length && whitespace.test(source[pos])) pos++
    if (text[i] !== ' ') {
      start = pos
      if (source[pos] !== text[i]) return [] // 无法映射的正文不写回。
      pos++
    }
    else if (start === pos) return []

    const match = matches[index]
    if (i === match.start) match.sourceStart = start
    if (i + 1 === match.end) {
      match.sourceEnd = pos
      if (++index === matches.length) break
    }
  }
  return matches
}

// 高亮只读画布节点。一个 Range 可以覆盖多段样式，无需拆分文本或向编辑器插入标记。
const getHighlightRanges = (root: Element, matches: SearchMatch[]) => {
  const nodes = getTextNodes(root, false)
  const ranges: Range[] = []
  let i = 0
  for (const { start, end } of matches) {
    while (i < nodes.length && nodes[i].end <= start) i++
    const from = nodes[i]
    while (i < nodes.length && nodes[i].end < end) i++
    const to = nodes[i]
    if (!from || !to) break
    const range = document.createRange()
    range.setStart(from.node, start - from.start)
    range.setEnd(to.node, end - to.start)
    ranges.push(range)
  }
  return ranges
}

// 仅在替换用的离线 DOM 上倒序分割文本，保留区间外的文字、属性和富文本容器。
const replaceSearchMatches = (html: string, matches: SearchMatch[], value: string, table: boolean) => {
  const root = readBody(html)
  const before = root.innerHTML
  const nodes = getTextNodes(root, !table)
  let last = nodes.length - 1
  for (let i = matches.length - 1; i >= 0; i--) {
    const { sourceStart: start, sourceEnd: end } = matches[i]
    while (last >= 0 && nodes[last].start >= end) last--
    for (let j = last; j >= 0 && nodes[j].end > start; j--) {
      const entry = nodes[j]
      let part = entry.node
      if (part.nodeType === Node.TEXT_NODE) {
        let text = part as Text
        if (end - entry.start < text.length) text.splitText(end - entry.start)
        if (start > entry.start) text = text.splitText(start - entry.start)
        part = text
      }
      if (start >= entry.start) part.replaceWith(document.createTextNode(value))
      else part.remove()
    }
  }
  const after = root.innerHTML
  return after === before ? html : after
}

export default () => {
  const mainStore = useMainStore()
  const slidesStore = useSlidesStore()
  const snapshotStore = useSnapshotStore()
  const { flushHistorySnapshots } = useHistorySnapshot()
  const { handleElement } = storeToRefs(mainStore)
  const { slides, slideIndex, currentSlide } = storeToRefs(slidesStore)

  const searchWord = ref('')
  const replaceWord = ref('')
  const targets = ref<SearchResult[]>([])
  const searchResults = computed(() => targets.value.flatMap(target => target.matches.map(match => ({ target, match }))))
  const searchIndex = ref(-1)

  const modifiers = ref<Modifiers>('g')
  const regexMode = ref(false)
  let matchRegex: RegExp | null = null

  const search = () => {
    let regex: RegExp
    try {
      regex = new RegExp(regexMode.value ? searchWord.value : escapeRegExp(searchWord.value), modifiers.value)
    }
    catch {
      reset()
      message.warning('正则表达式无效')
      return
    }
    matchRegex = regex
    const textList: SearchResult[] = []
    const addMatches = (html: string, target: SearchTarget) => {
      const matches = getSearchMatches(html, regex, target.elType === 'table')
      if (matches.length) textList.push({ ...target, html, matches })
    }

    for (const slide of slides.value) {
      for (const el of slide.elements) {
        if (el.type === 'text') {
          addMatches(el.content, { slideId: slide.id, elId: el.id, elType: el.type })
        }
        else if (el.type === 'shape' && el.text && el.text.content) {
          addMatches(el.text.content, { slideId: slide.id, elId: el.id, elType: el.type })
        }
        else if (el.type === 'table') {
          const hidden = getHiddenTableCells(el.data)
          for (let i = 0; i < el.data.length; i++) {
            const row = el.data[i]
            for (let j = 0; j < row.length; j++) {
              const cell = row[j]
              if (!cell.text || cell.formula !== undefined || hidden.has(`${i}_${j}`)) continue
              addMatches(cell.text, { slideId: slide.id, elId: el.id, elType: el.type, cellIndex: [i, j] })
            }
          }
        }
      }
    }
    if (textList.length) {
      targets.value = textList
      searchIndex.value = 0
      nextTick(highlightCurrentSlide)
    }
    else {
      reset()
      message.warning('未查找到匹配项')
    }
  }

  // 当前 TypeScript 的 DOM 类型尚未声明 CSS Custom Highlight API。
  const { Highlight } = window as Window & { Highlight?: new (...ranges: Range[]) => Set<Range> }
  const registry = (CSS as typeof CSS & { highlights?: Map<string, Set<Range>> }).highlights
  const slideRanges = new Map<number, Range>()
  let warnedUnsupported = false

  const clearHighlights = () => {
    slideRanges.clear()
    registry?.delete('pptist-search')
    registry?.delete('pptist-search-active')
  }

  const setActiveHighlight = () => {
    const range = slideRanges.get(searchIndex.value)
    if (range && Highlight) registry?.set('pptist-search-active', new Highlight(range))
    else registry?.delete('pptist-search-active')
  }

  const highlightCurrentSlide = () => {
    if (!targets.value.length) return
    clearHighlights()
    if (!registry || !Highlight) {
      if (!warnedUnsupported) message.warning('当前浏览器不支持搜索高亮，仍可查找和替换')
      warnedUnsupported = true
      return
    }
    const highlight = new Highlight()
    let index = 0
    for (const target of targets.value) {
      if (target.slideId === currentSlide.value.id) {
        const element = document.getElementById(`editable-element-${target.elId}`)
        let root = element
        if (target.elType === 'table') {
          const [i, j] = target.cellIndex
          root = element?.querySelector(`.cell[data-cell-index="${i}_${j}"]:not([data-formula])`) || null
        }
        const content = root?.querySelector('.ProseMirror, .cell-text-content')
        if (content) {
          const ranges = getHighlightRanges(content, target.matches)
          ranges.forEach((range, i) => {
            highlight.add(range)
            slideRanges.set(index + i, range)
          })
        }
      }
      index += target.matches.length
    }
    registry.set('pptist-search', highlight)
    setActiveHighlight()
  }

  const turnTarget = () => {
    if (searchIndex.value === -1) return

    const { target } = searchResults.value[searchIndex.value]
    if (target.slideId === currentSlide.value.id) setActiveHighlight()
    else {
      const index = slides.value.findIndex(slide => slide.id === target.slideId)
      if (index !== -1) slidesStore.updateSlideIndex(index)
    }
  }

  const searchNext = () => {
    if (!searchWord.value) return message.warning('请先输入查找内容')
    mainStore.setActiveElementIdList([])
    if (searchIndex.value === -1) search()
    else if (searchIndex.value < searchResults.value.length - 1) searchIndex.value += 1
    else searchIndex.value = 0
    turnTarget()
  }

  const searchPrev = () => {
    if (!searchWord.value) return message.warning('请先输入查找内容')
    mainStore.setActiveElementIdList([])
    if (searchIndex.value === -1) search()
    else if (searchIndex.value > 0) searchIndex.value -= 1
    else searchIndex.value = searchResults.value.length - 1
    turnTarget()
  }

  const replace = () => {
    if (!searchWord.value) return
    if (searchIndex.value === -1) {
      searchNext()
      return
    }
    if (!matchRegex) return
    const { target, match } = searchResults.value[searchIndex.value]
    const slide = slides.value.find(item => item.id === target.slideId)
    const el = slide?.elements.find(item => item.id === target.elId)
    let props
    const content = replaceSearchMatches(target.html, [match], replaceWord.value, target.elType === 'table')
    if (el?.type === 'text' && el.content === target.html) props = { content }
    else if (el?.type === 'shape' && el.text?.content === target.html) props = { text: { ...el.text, content } }
    else if (el?.type === 'table' && target.elType === 'table') {
      const [i, j] = target.cellIndex
      const cell = el.data[i]?.[j]
      if (!cell || cell.formula !== undefined || cell.text !== target.html || getHiddenTableCells(el.data).has(`${i}_${j}`)) return reset()
      const data = [...el.data]
      data[i] = [...data[i]]
      data[i][j] = { ...cell, text: content }
      props = { data }
    }
    else return reset()
    if (content !== target.html) {
      flushHistorySnapshots()
      slidesStore.updateElement({ id: target.elId, slideId: target.slideId, props })
      snapshotStore.addSnapshot()
    }
    target.html = content

    // 用源正文的偏移追踪尚未处理的命中：替换文本在画布上可能会再次归并空白。
    const groupStart = searchIndex.value - target.matches.indexOf(match)
    const delta = replaceWord.value.length - (match.sourceEnd - match.sourceStart)
    const updated = new Map(getSearchMatches(content, matchRegex, target.elType === 'table').map(m => [m.sourceStart, m]))
    const remaining: SearchMatch[] = []
    let nextIndex = groupStart
    for (const m of target.matches) {
      if (m === match) continue
      const shift = m.sourceStart >= match.sourceEnd ? delta : 0
      const next = updated.get(m.sourceStart + shift)
      if (!next || next.sourceEnd !== m.sourceEnd + shift) continue
      remaining.push(next)
      if (m.start < match.start) nextIndex++
    }
    target.matches = remaining
    if (!remaining.length) targets.value.splice(targets.value.indexOf(target), 1)
    if (!searchResults.value.length) return reset()
    searchIndex.value = nextIndex % searchResults.value.length
    nextTick(highlightCurrentSlide)
    turnTarget()
  }

  const replaceAll = () => {
    if (!searchWord.value) return
    if (searchIndex.value === -1) {
      searchNext()
      return
    }

    let changed = false
    const update = (data: Parameters<typeof slidesStore.updateElement>[0]) => {
      if (!changed) flushHistorySnapshots()
      slidesStore.updateElement(data)
      changed = true
    }
    for (const [slideId, slideTargets] of Object.entries(groupBy(targets.value, 'slideId'))) {
      const slide = slides.value.find(item => item.id === slideId)
      if (!slide) continue
      for (const [id, elementTargets] of Object.entries(groupBy(slideTargets, 'elId'))) {
        const el = slide.elements.find(item => item.id === id)
        const target = elementTargets[0]
        if (el?.type === 'text' && el.content === target.html) {
          const content = replaceSearchMatches(el.content, target.matches, replaceWord.value, false)
          if (content !== el.content) update({ id, slideId, props: { content } })
        }
        else if (el?.type === 'shape' && el.text?.content === target.html) {
          const content = replaceSearchMatches(el.text.content, target.matches, replaceWord.value, false)
          if (content !== el.text.content) update({ id, slideId, props: { text: { ...el.text, content } } })
        }
        else if (el?.type === 'table') {
          const data = el.data.map(row => [...row])
          const hidden = getHiddenTableCells(data)
          let tableChanged = false
          for (const target of elementTargets) {
            if (target.elType !== 'table') continue
            const [i, j] = target.cellIndex
            const cell = data[i]?.[j]
            if (!cell || cell.formula !== undefined || cell.text !== target.html || hidden.has(`${i}_${j}`)) continue
            const text = replaceSearchMatches(cell.text, target.matches, replaceWord.value, true)
            if (text === cell.text) continue
            data[i][j] = { ...cell, text }
            tableChanged = true
          }
          if (tableChanged) update({ id, slideId, props: { data } })
        }
      }
    }
    if (changed) snapshotStore.addSnapshot()
    reset()
  }

  const reset = () => {
    searchIndex.value = -1
    targets.value = []
    matchRegex = null
    clearHighlights()
  }

  // 撤销/重做会更换整份 slides；搜索自己的 updateElement 不更换这个数组。
  watch([slides, searchWord, regexMode, modifiers], reset)

  watch(slideIndex, () => nextTick(highlightCurrentSlide))

  watch(handleElement, () => {
    if (handleElement.value) reset()
  })

  onBeforeUnmount(reset)

  const toggleModifiers = () => {
    modifiers.value = modifiers.value === 'g' ? 'gi' : 'g'
  }

  return {
    searchWord,
    replaceWord,
    searchResults,
    searchIndex,
    modifiers,
    regexMode,
    searchNext,
    searchPrev,
    replace,
    replaceAll,
    toggleModifiers,
  }
}
