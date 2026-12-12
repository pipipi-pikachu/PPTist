import { DOMParser, type ParseOptions, type Slice } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'

// p、ul、ol 本身能存字号；其他块容器在导入后可能消失，不能把它们解析成包住整个子树的 mark。
const containers = 'address,article,aside,blockquote,dd,details,dialog,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hgroup,li,main,nav,pre,section,summary,table,tbody,td,tfoot,th,thead,tr'
const blocks = `${containers},p,ul,ol`
export const inlineFontsizeSelector = `[style]:not(${blocks})`

// 仅处理加载或粘贴时的离线 DOM。由外向内下传基础字号，碰到显式字号就停止覆盖。
function normalizeBlockFonts(root: HTMLElement, clipboard = false) {
  // 剪贴板的开放片段可能不保留外层列表；将其继承字号也传给段落，列表自身的字号不变。
  const selector = clipboard ? `${containers},ul,ol` : containers
  for (const block of root.querySelectorAll<HTMLElement>(selector)) {
    const fontsize = block.style.fontSize
    if (!fontsize) continue
    let paragraph: HTMLElement | null = null
    for (const child of Array.from(block.childNodes)) {
      if (child.nodeType === 1 && (child as Element).matches(blocks)) {
        const style = (child as HTMLElement).style
        if (!style.fontSize) style.fontSize = fontsize
        paragraph = null
      }
      else {
        // 容器中的裸文字与相邻行内节点属于同一个隐式段落，不为块间空白新增段落。
        if (!paragraph) {
          if (child.nodeType !== 1 && (child.nodeType !== 3 || !/[^\t\n\r ]/.test(child.textContent || ''))) continue
          paragraph = block.ownerDocument.createElement('p')
          paragraph.style.fontSize = fontsize
          block.insertBefore(paragraph, child)
        }
        paragraph.appendChild(child)
      }
    }
  }
}

export class TextBoxContentParser extends DOMParser {
  parse(dom: HTMLElement, options?: ParseOptions) {
    normalizeBlockFonts(dom)
    return super.parse(dom, options)
  }

  parseSlice(dom: HTMLElement, options?: ParseOptions) {
    normalizeBlockFonts(dom, true)
    return super.parseSlice(dom, options)
  }
}

// 开放片段的首段会并入光标所在段。只在目标是空段时承接来源字号，已有正文仍按原规则合并。
export function pasteParagraphFontsize(view: EditorView, _event: ClipboardEvent, slice: Slice) {
  const { state } = view
  const { empty, $from } = state.selection
  if (!empty || $from.parent.type !== state.schema.nodes.paragraph || $from.parent.content.size || !slice.openStart) return false

  // 列表片段的开放路径可以是 ul/ol → li → p；只读开放边界上的段落，不取后续项的字号。
  let first = slice.content.firstChild
  for (let depth = 1; first && depth < slice.openStart; depth++) first = first.firstChild
  if (first?.type !== $from.parent.type || !first.attrs.fontsize || first.attrs.fontsize === $from.parent.attrs.fontsize) return false

  const tr = state.tr.replaceSelection(slice)
  // 左侧映射留在插入点之前。若原空段已被整个替换，来源段落自带字号，无需再改。
  const start = tr.mapping.mapResult($from.pos, -1)
  if (start.deleted) return false
  const $start = tr.doc.resolve(start.pos)
  if ($start.parent.type !== first.type || $start.parentOffset !== 0 || (!$start.parent.content.size && first.content.size)) return false

  tr.setNodeAttribute($start.before(), 'fontsize', first.attrs.fontsize)
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
  return true
}
