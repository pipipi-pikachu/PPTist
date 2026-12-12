import type { Mark } from 'prosemirror-model'
import { Selection } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'

export const replaceText = (view: EditorView, newText: string) => {
  const { state } = view
  const { schema, doc } = state
  // 取首段的基础字号（也可能继承自列表），与首字符的行内覆盖分别保留。
  const $start = Selection.atStart(doc).$from
  let fontsize = ''
  for (let depth = $start.depth; depth > 0 && !fontsize; depth--) {
    fontsize = $start.node(depth).attrs.fontsize || ''
  }
  // 流式结果可能以空行开头；从第一个实际文本节点取局部格式。
  let firstMarks: readonly Mark[] | undefined
  doc.descendants(node => {
    if (!firstMarks && node.isText) firstMarks = node.marks
    return !firstMarks
  })
  const marks = firstMarks || state.storedMarks || []
  const attrs = fontsize ? { fontsize } : null
  const paragraphs = newText.split('\n').map(line => schema.nodes.paragraph.create(attrs,
    line.trim() ? schema.text(line, marks) : null,
  ))
  const tr = state.tr.replaceWith(0, doc.content.size, paragraphs)
  if (!tr.doc.textContent) tr.setStoredMarks(marks)
  view.dispatch(tr)
}
