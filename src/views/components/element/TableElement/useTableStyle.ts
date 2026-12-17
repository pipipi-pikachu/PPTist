import { ref, watch, type CSSProperties, type Ref } from 'vue'
import type { PPTElementOutline, TableCellStyle, TableTheme, TextInset } from '@/types/slides'
import { getTableSubThemeColor } from '@/utils/element'

export const getTableRowHeight = (rowHeights: number[] | undefined, rowIndex: number, cellMinHeight: number) => {
  return Math.max(rowHeights?.[rowIndex] || cellMinHeight, cellMinHeight)
}

/**
 * 计算单元格样式
 * @param style 单元格文本样式原数据
 */
export const getCellStyle = (outline: PPTElementOutline, style?: TableCellStyle): CSSProperties => {
  return {
    backgroundColor: style?.backcolor || '',
    borderStyle: outline.style,
    borderColor: outline.color,
    borderWidth: outline.width + 'px',
  }
}

/**
 * 计算单元格文本样式
 * @param style 单元格文本样式原数据
 */
export const getTextStyle = (cellMinHeight: number, style?: TableCellStyle, cellPadding: TextInset = [5, 5, 5, 5]): CSSProperties => {
  const {
    color,
    fontsize,
    fontname,
    align,
    vAlign,
  } = style || {}

  const vAlignMap = {
    'top': 'flex-start',
    'middle': 'center',
    'bottom': 'flex-end',
  }

  return {
    color: color || '#000',
    fontSize: fontsize || '14px',
    fontFamily: fontname || '',
    lineHeight: style?.lineHeight ?? 1.5,
    padding: cellPadding.map(value => value + 'px').join(' '),
    justifyContent: vAlignMap[vAlign || 'top'],
    textAlign: align || 'left',
    minHeight: (cellMinHeight - 4) + 'px',
  }
}

// 通过表格的主题色计算辅助颜色
export default (theme: Ref<TableTheme | undefined>) => {
  const subThemeColor = ref(['', ''])
  watch(() => theme.value, () => {
    if (theme.value) {
      subThemeColor.value = getTableSubThemeColor(theme.value.color)
    }
  }, { immediate: true })

  return {
    subThemeColor,
  }
}
