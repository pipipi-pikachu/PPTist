import { AllSelection, TextSelection, type Transaction } from 'prosemirror-state'

// 整段（含空段）改基础字号，局部选区仅改行内覆盖；两者都不影响其他格式。
export const setFontsize = (tr: Transaction, fontsize: string) => {
  const { doc, selection: { from, to } } = tr
  const { paragraph } = doc.type.schema.nodes
  const mark = doc.type.schema.marks.fontsize

  if (!paragraph.spec.attrs?.fontsize) {
    if (fontsize) tr.addMark(from, to, mark.create({ fontsize }))
    return tr
  }

  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type !== paragraph) return true
    const start = pos + 1
    const end = start + node.content.size
    if (from <= start && to >= end) {
      if (node.attrs.fontsize !== fontsize) tr.setNodeAttribute(pos, 'fontsize', fontsize)
      tr.removeMark(start, end, mark)
    }
    else if (fontsize) {
      const a = Math.max(start, from), b = Math.min(end, to)
      if (a < b) {
        if (fontsize === node.attrs.fontsize) tr.removeMark(a, b, mark)
        else tr.addMark(a, b, mark.create({ fontsize }))
      }
    }
    return false
  })
  if (tr.selection instanceof AllSelection) {
    // 保持文字全选，但不选中段落节点本身；随后直接输入时仍应继承段落字号。
    tr.setSelection(TextSelection.between(tr.selection.$from, tr.selection.$to))
  }
  return tr
}
