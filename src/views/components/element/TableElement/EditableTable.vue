<template>
  <div 
    class="editable-table"
    :style="{
      width: totalWidth + 'px',
      height: draggingTableHeight === null ? '' : draggingTableHeight + 'px',
    }"
  >
    <div class="handler" v-if="editable">
      <div 
        class="drag-line" 
        v-for="(pos, index) in dragLinePosition" 
        :key="index"
        :style="{ left: pos + 'px' }"
        @mousedown="$event => handleMousedownColHandler($event, index)"
      ></div>
      <div
        class="row-drag-line"
        v-for="(pos, index) in rowDragLinePosition"
        :key="`row-${index}`"
        :style="{ top: pos + 'px' }"
        @mousedown="$event => handleMousedownRowHandler($event, index)"
      ></div>
    </div>
    <table
      ref="tableRef"
      :class="{
        'theme': theme,
        'row-header': theme?.rowHeader,
        'row-footer': theme?.rowFooter,
        'col-header': theme?.colHeader,
        'col-footer': theme?.colFooter,
      }"
      :style="`--themeColor: ${theme?.color}; --subThemeColor1: ${subThemeColor[0]}; --subThemeColor2: ${subThemeColor[1]}`"
    >
      <colgroup>
        <col span="1" v-for="(width, index) in colSizeList" :key="index" :width="width">
      </colgroup>
      <tbody>
        <tr
          ref="rowRefs"
          v-for="(rowCells, rowIndex) in tableCells"
          :key="rowIndex"
          :style="{ height: getRowHeight(rowIndex) + 'px' }"
        >
          <td 
            class="cell"
            :class="{
              'selected': selectedCells.includes(`${rowIndex}_${colIndex}`) && selectedCells.length > 1,
              'active': activedCell === `${rowIndex}_${colIndex}`,
            }"
            :style="getCellStyle(outline, cell.style)"
            v-for="(cell, colIndex) in rowCells"
            :key="cell.id"
            :rowspan="cell.rowspan"
            :colspan="cell.colspan"
            :data-cell-index="`${rowIndex}_${colIndex}`"
            :data-formula="cell.formula !== undefined ? '' : undefined"
            :tabindex="cell.formula !== undefined ? 0 : undefined"
            v-show="!hideCells.includes(`${rowIndex}_${colIndex}`)"
            @mousedown="$event => handleCellMousedown($event, rowIndex, colIndex)"
            @mouseenter="handleCellMouseenter(rowIndex, colIndex)"
            v-contextmenu="(el: HTMLElement) => contextmenus(el)"
          >
            <TableCellEditor
              v-if="activedCell === `${rowIndex}_${colIndex}` && cell.formula === undefined"
              ref="cellEditorRef"
              class="cell-text" 
              :class="{ 'active': activedCell === `${rowIndex}_${colIndex}` }"
              :style="getTextStyle(getRowHeight(rowIndex), cell.style, cellPadding)"
              :value="cell.text"
              :cellStyle="cell.style"
              :cachedState="cellEditorStates.get(cell.id)?.state"
              @update="({ value, ignore }) => handleInput(value, rowIndex, colIndex, ignore)"
              @updateState="payload => cacheCellEditorState(cell, payload)"
              @insertExcelData="value => insertExcelData(value, rowIndex, colIndex)"
              @changeTextAttrs="attrs => syncTextAttrs(attrs)"
            />
            <div v-else class="cell-text cell-text-static" :style="getTextStyle(getRowHeight(rowIndex), cell.style, cellPadding)">
              <div class="cell-text-content" v-html="displayData[rowIndex][colIndex].text" />
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowReactive, toRaw, watch, useTemplateRef } from 'vue'
import { isEqual, pick } from 'lodash'
import { storeToRefs } from 'pinia'
import { EditorState } from 'prosemirror-state'
import { closeHistory } from 'prosemirror-history'
import { nanoid } from 'nanoid'
import { useMainStore, useSlidesStore } from '@/store'
import type { PPTElementOutline, TableCell, TableTheme, TextInset } from '@/types/slides'
import type { ContextmenuItem } from '@/components/Contextmenu/types'
import { KEYS } from '@/configs/hotkey'
import emitter, { EmitterEvents, type TableCommand, type TableTextCommand } from '@/utils/emitter'
import message from '@/utils/message'
import { defaultTableTextAttrs, getTableTextAttrs, parseTableText, serializeTableText, replaceTableText, plainTextToTableHTML, type TableTextAttrs } from '@/utils/prosemirror/table'
import { getHiddenTableCells, getTableDisplayData, updateTableCellTextAttrs, updateTableFormulaReferences } from '@/utils/table'
import useTableStyle, { getCellStyle, getTextStyle, getTableRowHeight } from './useTableStyle'

import TableCellEditor from './TableCellEditor.vue'

const props = withDefaults(defineProps<{
  elementId: string
  data: TableCell[][]
  width: number
  cellMinHeight: number
  cellPadding?: TextInset
  rowHeights?: number[]
  colWidths: number[]
  outline: PPTElementOutline
  theme?: TableTheme
  editable?: boolean
}>(), {
  editable: true,
})

const emit = defineEmits<{
  (event: 'change', payload: TableCell[][], options?: { ignore?: boolean; immediate?: boolean }): void
  (event: 'changeRowHeights', payload: number[]): void
  (event: 'changeColWidths', payload: number[]): void
  (event: 'changeSelectedCells', payload: string[]): void
  (event: 'undo'): void
  (event: 'redo'): void
}>()

const mainStore = useMainStore()
const { canvasScale, handleElementId } = storeToRefs(mainStore)
const slidesStore = useSlidesStore()

const tableRef = useTemplateRef<HTMLTableElement>('tableRef')
const cellEditorRef = useTemplateRef<InstanceType<typeof TableCellEditor>[]>('cellEditorRef')
// 仅缓存状态，不保留编辑器 DOM；切格后仍能撤销该单元格的文字编辑。
const cellEditorStates = shallowReactive(new Map<string, { state: EditorState; value: string; defaults: Partial<TableTextAttrs> }>())
const cacheCellEditorState = (cell: TableCell, payload: { state: EditorState; value: string }) => {
  cellEditorStates.set(cell.id, { ...payload, defaults: pick(cell.style, Object.keys(defaultTableTextAttrs)) })
}

let localTextData: TableCell[][] | null = null
const emitTextChange = (data: TableCell[][], ignore = false) => {
  localTextData = toRaw(data)
  emit('change', data, { ignore })
}

watch(() => props.data, data => {
  // 画布会复制元素数据，以 Store 中的提交值识别本地回写，避免逐字检查全部缓存。
  const element = localTextData ? slidesStore.currentSlide.elements.find(item => item.id === props.elementId) : null
  const localChange = element?.type === 'table' && toRaw(element.data) === localTextData
  localTextData = null
  if (localChange) return

  const cellsById = new Map(data.flat().map(cell => [cell.id, cell]))
  for (const [id, cached] of cellEditorStates) {
    const cell = cellsById.get(id)
    if (!cell || cell.formula !== undefined) {
      cellEditorStates.delete(id)
      continue
    }
    const textChanged = cell.text !== cached.value && !cached.state.doc.eq(parseTableText(cell.text))
    const defaultsChanged = !isEqual(cached.defaults, pick(cell.style, Object.keys(defaultTableTextAttrs)))
    if (textChanged || defaultsChanged) {
      cellEditorStates.delete(id)
    }
  }
})

// 全局快照会整体替换幻灯片，即使文字相同，也不能继续使用回滚前的历史。
watch(() => slidesStore.slides, () => cellEditorStates.clear())

const draggingTableHeight = ref<number | null>(null)
    
const isStartSelect = ref(false)
const startCell = ref<number[]>([])
const endCell = ref<number[]>([])

const tableCells = computed<TableCell[][]>({
  get() {
    return props.data
  },
  set(newData) {
    emit('change', newData)
  },
})
const displayData = computed(() => getTableDisplayData(tableCells.value))

// 主题辅助色
const theme = computed(() => props.theme)
const { subThemeColor } = useTableStyle(theme)

// 计算表格每一列的列宽和总宽度
const colSizeList = ref<number[]>([])
const totalWidth = computed(() => colSizeList.value.reduce((a, b) => a + b))
watch([
  () => props.colWidths,
  () => props.width,
], () => {
  colSizeList.value = props.colWidths.map(item => item * props.width)
}, { immediate: true })

// 计算表格每一行的最小高度
const rowSizeList = ref<number[]>([])
const getRowHeight = (rowIndex: number) => getTableRowHeight(rowSizeList.value, rowIndex, props.cellMinHeight)
watch([
  () => props.rowHeights,
  () => props.cellMinHeight,
  () => props.data.length,
], () => {
  rowSizeList.value = props.data.map((_, rowIndex) => getTableRowHeight(props.rowHeights, rowIndex, props.cellMinHeight))
}, { immediate: true })

// 根据表格行实际渲染高度定位行高拖拽线
const rowRefs = useTemplateRef<HTMLTableRowElement[]>('rowRefs')
const rowDragLinePosition = ref<number[]>([])
const updateRowDragLinePosition = () => {
  rowDragLinePosition.value = (rowRefs.value || []).map(row => row.offsetTop + row.offsetHeight)
}
const tableResizeObserver = new ResizeObserver(updateRowDragLinePosition)
onMounted(() => {
  if (tableRef.value) tableResizeObserver.observe(tableRef.value)
  updateRowDragLinePosition()
})
onUnmounted(() => tableResizeObserver.disconnect())

// 清除全部单元格的选中状态
// 表格处于不可编辑状态时也需要清除
const removeSelectedCells = () => {
  startCell.value = []
  endCell.value = []
}

watch(() => props.editable, () => {
  if (!props.editable) removeSelectedCells()
})

// 用于拖拽列宽的操作节点位置
const dragLinePosition = computed(() => {
  const dragLinePosition: number[] = []
  for (let i = 1; i < colSizeList.value.length + 1; i++) {
    const pos = colSizeList.value.slice(0, i).reduce((a, b) => (a + b))
    dragLinePosition.push(pos)
  }
  return dragLinePosition
})

// 无效的单元格位置（被合并的单元格位置）集合
const hideCells = computed(() => [...getHiddenTableCells(props.data)])

// 当前选中的单元格集合
const selectedCells = computed(() => {
  if (!startCell.value.length) return []
  const [startX, startY] = startCell.value

  if (!endCell.value.length) return [`${startX}_${startY}`]
  const [endX, endY] = endCell.value

  if (startX === endX && startY === endY) return [`${startX}_${startY}`]

  const selectedCells = []

  const minX = Math.min(startX, endX)
  const minY = Math.min(startY, endY)
  const maxX = Math.max(startX, endX)
  const maxY = Math.max(startY, endY)

  for (let i = 0; i < tableCells.value.length; i++) {
    const rowCells = tableCells.value[i]
    for (let j = 0; j < rowCells.length; j++) {
      if (i >= minX && i <= maxX && j >= minY && j <= maxY) selectedCells.push(`${i}_${j}`)
    }
  }
  return selectedCells
})

watch(selectedCells, (value, oldValue) => {
  if (isEqual(value, oldValue)) return
  emit('changeSelectedCells', selectedCells.value)
})

// 当前激活的单元格：当且仅当只有一个选中单元格时，该单元格为激活的单元格
const activedCell = computed(() => {
  if (selectedCells.value.length > 1) return null
  return selectedCells.value[0]
})

const syncTextAttrs = (attrs: TableTextAttrs) => {
  if (handleElementId.value === props.elementId) mainStore.setTableTextAttrs(attrs)
}

watch([selectedCells, handleElementId, () => props.data], () => {
  if (handleElementId.value !== props.elementId) return
  const editor = activedCell.value ? cellEditorRef.value?.[0] : null
  if (editor) {
    editor.syncTextAttrs()
    return
  }
  // 未进入单格编辑时，使用首个选中单元格的文字样式；未选格时使用左上角。
  const [row, col] = (selectedCells.value[0] || '0_0').split('_').map(Number)
  const cell = tableCells.value[row]?.[col]
  if (cell) {
    const text = cell.formula === undefined ? cell.text : ''
    syncTextAttrs(getTableTextAttrs(EditorState.create({ doc: parseTableText(text) }), cell.style))
  }
}, { immediate: true, flush: 'post' })

const updateTextAttrs = ({ targetId, attrs }: TableTextCommand) => {
  if (targetId !== props.elementId || handleElementId.value !== props.elementId) return
  const data: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  const editor = cellEditorRef.value?.[0]
  if (editor && activedCell.value) {
    const result = editor.applyTextAttrs(attrs)
    if (!result) return
    const [row, col] = activedCell.value.split('_').map(Number)
    data[row][col].text = result.text
    // 非空内容只修改文档里的格式，避免内部撤销后仍被外层默认样式覆盖。
    if (result.wholeCell && result.empty) {
      data[row][col].style = { ...data[row][col].style, ...attrs }
      const cached = cellEditorStates.get(data[row][col].id)
      if (cached) cacheCellEditorState(data[row][col], cached)
    }
    emitTextChange(data)
    return
  }
  for (let i = 0; i < data.length; i++) {
    for (let j = 0; j < data[i].length; j++) {
      if (!selectedCells.value.length || selectedCells.value.includes(`${i}_${j}`)) {
        updateTableCellTextAttrs(data[i][j], attrs)
      }
    }
  }
  tableCells.value = data
}

emitter.on(EmitterEvents.TABLE_TEXT_COMMAND, updateTextAttrs)
onUnmounted(() => emitter.off(EmitterEvents.TABLE_TEXT_COMMAND, updateTextAttrs))

// 设置选中单元格状态（鼠标点击或拖选）
const handleMouseup = () => isStartSelect.value = false

const handleCellMousedown = (e: MouseEvent, rowIndex: number, colIndex: number) => {
  if (e.button === 0) {
    endCell.value = []
    isStartSelect.value = true
    startCell.value = [rowIndex, colIndex]
    if (!(e.target as HTMLElement).closest('.ProseMirror')) {
      // 静态节点被替换后，按本次点击坐标恢复光标，而不是只恢复旧选区。
      e.preventDefault()
      focusActiveCell({ left: e.clientX, top: e.clientY })
      if (tableCells.value[rowIndex][colIndex].formula !== undefined) (e.currentTarget as HTMLElement).focus()
    }
  }
}

const handleCellMouseenter = (rowIndex: number, colIndex: number) => {
  if (!isStartSelect.value) return
  endCell.value = [rowIndex, colIndex]
}

onMounted(() => {
  document.addEventListener('mouseup', handleMouseup)
})
onUnmounted(() => {
  document.removeEventListener('mouseup', handleMouseup)
})

// 判断某位置是否为无效单元格（被合并掉的位置）
const isHideCell = (rowIndex: number, colIndex: number) => hideCells.value.includes(`${rowIndex}_${colIndex}`)

// 选中指定的列
const selectCol = (index: number) => {
  const maxRow = tableCells.value.length - 1
  startCell.value = [0, index]
  endCell.value = [maxRow, index]
}

// 选中指定的行
const selectRow = (index: number) => {
  const maxCol = tableCells.value[index].length - 1
  startCell.value = [index, 0]
  endCell.value = [index, maxCol]
}

// 选中全部单元格
const selectAll = () => {
  const maxRow = tableCells.value.length - 1
  const maxCol = tableCells.value[maxRow].length - 1
  startCell.value = [0, 0]
  endCell.value = [maxRow, maxCol]
}

// 删除一行
const deleteRow = (rowIndex: number) => {
  const _tableCells: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  updateTableFormulaReferences(_tableCells, { axis: 'row', index: rowIndex, remove: true })

  const targetCells = tableCells.value[rowIndex]
  const hideCellsPos = []
  for (let i = 0; i < targetCells.length; i++) {
    if (isHideCell(rowIndex, i)) hideCellsPos.push(i)
  }
  
  for (const pos of hideCellsPos) {
    for (let i = rowIndex; i >= 0; i--) {
      if (!isHideCell(i, pos)) {
        _tableCells[i][pos].rowspan = _tableCells[i][pos].rowspan - 1
        break
      }
    }
  }

  _tableCells.splice(rowIndex, 1)
  tableCells.value = _tableCells
  if (!props.rowHeights) return

  const _rowHeights = [...rowSizeList.value]
  _rowHeights.splice(rowIndex, 1)
  rowSizeList.value = _rowHeights
  emit('changeRowHeights', _rowHeights)
}

// 删除一列
const deleteCol = (colIndex: number) => {
  const _tableCells: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  updateTableFormulaReferences(_tableCells, { axis: 'col', index: colIndex, remove: true })

  const hideCellsPos = []
  for (let i = 0; i < tableCells.value.length; i++) {
    if (isHideCell(i, colIndex)) hideCellsPos.push(i)
  }

  for (const pos of hideCellsPos) {
    for (let i = colIndex; i >= 0; i--) {
      if (!isHideCell(pos, i)) {
        _tableCells[pos][i].colspan = _tableCells[pos][i].colspan - 1
        break
      }
    }
  }

  tableCells.value = _tableCells.map(item => {
    item.splice(colIndex, 1)
    return item
  })
  colSizeList.value.splice(colIndex, 1)
  emit('changeColWidths', colSizeList.value)
}

// 插入一行
const insertRow = (rowIndex: number) => {
  const _tableCells: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  updateTableFormulaReferences(_tableCells, { axis: 'row', index: rowIndex })

  const rowCells: TableCell[] = []
  for (let i = 0; i < _tableCells[0].length; i++) {
    rowCells.push({
      colspan: 1,
      rowspan: 1,
      text: '',
      id: nanoid(10),
    })
  }

  _tableCells.splice(rowIndex, 0, rowCells)
  tableCells.value = _tableCells
  if (!props.rowHeights) return

  const _rowHeights = [...rowSizeList.value]
  _rowHeights.splice(rowIndex, 0, props.cellMinHeight)
  rowSizeList.value = _rowHeights
  emit('changeRowHeights', _rowHeights)
}

// 插入一列
const insertCol = (colIndex: number) => {
  const data: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  updateTableFormulaReferences(data, { axis: 'col', index: colIndex })
  tableCells.value = data.map(item => {
    const cell = {
      colspan: 1,
      rowspan: 1,
      text: '',
      id: nanoid(10),
    }
    item.splice(colIndex, 0, cell)
    return item
  })
  colSizeList.value.splice(colIndex, 0, 100)
  emit('changeColWidths', colSizeList.value)
}

// 填充指定的行/列数
const fillTable = (rowCount: number, colCount: number) => {
  let _tableCells: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  const _rowHeights = props.rowHeights ? [...rowSizeList.value] : []
  const defaultCell = { colspan: 1, rowspan: 1, text: '' }
  
  if (rowCount) {
    const newRows = []
    for (let i = 0; i < rowCount; i++) {
      const rowCells: TableCell[] = []
      for (let j = 0; j < _tableCells[0].length; j++) {
        rowCells.push({
          ...defaultCell,
          id: nanoid(10),
        })
      }
      newRows.push(rowCells)
    }
    _tableCells = [..._tableCells, ...newRows]
    if (props.rowHeights) _rowHeights.push(...new Array(rowCount).fill(props.cellMinHeight))
  }
  if (colCount) {
    _tableCells = _tableCells.map(item => {
      const cells: TableCell[] = []
      for (let i = 0; i < colCount; i++) {
        const cell = {
          ...defaultCell,
          id: nanoid(10),
        }
        cells.push(cell)
      }
      return [...item, ...cells]
    })
    colSizeList.value = [...colSizeList.value, ...new Array(colCount).fill(100)]
    emit('changeColWidths', colSizeList.value)
  }

  if (rowCount && props.rowHeights) {
    rowSizeList.value = _rowHeights
    emit('changeRowHeights', _rowHeights)
  }
  tableCells.value = _tableCells
}

// 合并单元格
const mergeCells = () => {
  const [startX, startY] = startCell.value
  const [endX, endY] = endCell.value

  const minX = Math.min(startX, endX)
  const minY = Math.min(startY, endY)
  const maxX = Math.max(startX, endX)
  const maxY = Math.max(startY, endY)

  const _tableCells: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  
  _tableCells[minX][minY].rowspan = maxX - minX + 1
  _tableCells[minX][minY].colspan = maxY - minY + 1

  tableCells.value = _tableCells
  removeSelectedCells()
}

// 拆分单元格
const splitCells = (rowIndex: number, colIndex: number) => {
  const _tableCells: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))
  _tableCells[rowIndex][colIndex].rowspan = 1
  _tableCells[rowIndex][colIndex].colspan = 1

  tableCells.value = _tableCells
  removeSelectedCells()
}

// 鼠标拖拽调整列宽
const handleMousedownColHandler = (e: MouseEvent, colIndex: number) => {
  removeSelectedCells()
  let isMouseDown = true

  const originWidth = colSizeList.value[colIndex]
  const startPageX = e.pageX

  const minWidth = 50

  document.onmousemove = e => {
    if (!isMouseDown) return
    
    const moveX = (e.pageX - startPageX) / canvasScale.value
    const width = originWidth + moveX < minWidth ? minWidth : Math.round(originWidth + moveX)

    colSizeList.value[colIndex] = width
  }
  document.onmouseup = () => {
    isMouseDown = false
    document.onmousemove = null
    document.onmouseup = null

    emit('changeColWidths', colSizeList.value)
  }
}

// 鼠标拖拽调整行高
const handleMousedownRowHandler = (e: MouseEvent, rowIndex: number) => {
  removeSelectedCells()
  let isMouseDown = true

  const originHeight = rowRefs.value?.[rowIndex]?.offsetHeight || rowSizeList.value[rowIndex]
  const startPageY = e.pageY
  const minHeight = props.cellMinHeight
  draggingTableHeight.value = tableRef.value?.offsetHeight || null

  document.onmousemove = e => {
    if (!isMouseDown) return

    const moveY = (e.pageY - startPageY) / canvasScale.value
    const height = originHeight + moveY < minHeight ? minHeight : Math.round(originHeight + moveY)
    const _rowHeights = [...rowSizeList.value]
    _rowHeights[rowIndex] = height
    rowSizeList.value = _rowHeights
  }
  document.onmouseup = () => {
    isMouseDown = false
    document.onmousemove = null
    document.onmouseup = null

    draggingTableHeight.value = null
    emit('changeRowHeights', rowSizeList.value)
  }
}

// 清空选中单元格内的文字
const clearSelectedCellText = () => {
  const _tableCells: TableCell[][] = JSON.parse(JSON.stringify(tableCells.value))

  for (let i = 0; i < _tableCells.length; i++) {
    for (let j = 0; j < _tableCells[i].length; j++) {
      if (selectedCells.value.includes(`${i}_${j}`)) {
        _tableCells[i][j].text = ''
        delete _tableCells[i][j].formula
        delete _tableCells[i][j].formulaDecimalPlaces
      }
    }
  }
  tableCells.value = _tableCells
}

const focusActiveCell = (coords?: { left: number; top: number }) => {
  const targetCell = activedCell.value
  nextTick(() => {
    if (activedCell.value !== targetCell) return
    if (cellEditorRef.value?.[0]) cellEditorRef.value[0].focus(coords)
    else tableRef.value?.querySelector<HTMLElement>(`[data-cell-index="${targetCell}"]`)?.focus()
  })
}

// 将焦点移动到下一个单元格
// 当前行右边有单元格时，焦点右移
// 当前行右边无单元格（已处在行末），且存在下一行时，焦点移动至下一行行首
// 当前行右边无单元格（已处在行末），且不存在下一行（已处在最后一行）时，新建一行并将焦点移动至下一行行首
const tabActiveCell = () => {
  const getNextCell = (i: number, j: number): [number, number] | null => {
    if (!tableCells.value[i]) return null
    if (!tableCells.value[i][j]) return getNextCell(i + 1, 0)
    if (isHideCell(i, j)) return getNextCell(i, j + 1)
    return [i, j]
  }

  endCell.value = []

  const nextRow = startCell.value[0]
  const nextCol = startCell.value[1] + 1

  const nextCell = getNextCell(nextRow, nextCol)
  if (!nextCell) {
    insertRow(nextRow + 1)
    startCell.value = [nextRow + 1, 0]
  }
  else startCell.value = nextCell

  // 移动焦点后自动聚焦文本
  focusActiveCell()
}

// 移动焦点（上下左右）
const moveActiveCell = (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT') => {
  const rowIndex = +selectedCells.value[0].split('_')[0]
  const colIndex = +selectedCells.value[0].split('_')[1]

  const rowLen = tableCells.value.length
  const colLen = tableCells.value[0].length

  const getEffectivePos = (pos: [number, number]): [number, number] => {
    if (pos[0] < 0 || pos[1] < 0 || pos[0] > rowLen - 1 || pos[1] > colLen - 1) return [0, 0]

    const p = `${pos[0]}_${pos[1]}`
    if (!hideCells.value.includes(p)) return pos

    if (dir === 'UP') {
      return getEffectivePos([pos[0], pos[1] - 1])
    }
    if (dir === 'DOWN') {
      return getEffectivePos([pos[0], pos[1] - 1])
    }
    if (dir === 'LEFT') {
      return getEffectivePos([pos[0] - 1, pos[1]])
    }
    if (dir === 'RIGHT') {
      return getEffectivePos([pos[0] - 1, pos[1]])
    }

    return [0, 0]
  }

  if (dir === 'UP') {
    const _rowIndex = rowIndex - 1
    if (_rowIndex < 0) return
    endCell.value = []
    startCell.value = getEffectivePos([_rowIndex, colIndex])
  }
  else if (dir === 'DOWN') {
    const _rowIndex = rowIndex + 1
    if (_rowIndex > rowLen - 1) return
    endCell.value = []
    startCell.value = getEffectivePos([_rowIndex, colIndex])
  }
  else if (dir === 'LEFT') {
    const _colIndex = colIndex - 1
    if (_colIndex < 0) return
    endCell.value = []
    startCell.value = getEffectivePos([rowIndex, _colIndex])
  }
  else if (dir === 'RIGHT') {
    const _colIndex = colIndex + 1
    if (_colIndex > colLen - 1) return
    endCell.value = []
    startCell.value = getEffectivePos([rowIndex, _colIndex])
  }

  focusActiveCell()
}

// 表格快捷键监听
const keydownListener = (e: KeyboardEvent) => {
  if (!props.editable || !selectedCells.value.length || e.defaultPrevented || e.isComposing) return
  const target = e.target as HTMLElement
  if (!tableRef.value?.contains(target)) {
    if (selectedCells.value.length === 1 || target.closest('input, textarea, [contenteditable="true"]')) return
  }

  const key = e.key.toUpperCase()
  const [row, col] = selectedCells.value[0].split('_').map(Number)
  const formulaCell = selectedCells.value.length === 1 && tableCells.value[row]?.[col]?.formula !== undefined
  if ((e.ctrlKey || e.metaKey) && (key === KEYS.Z || key === KEYS.Y)) {
    if (selectedCells.value.length === 1 && !formulaCell) return
    e.preventDefault()
    if (key === KEYS.Y || e.shiftKey) emit('redo')
    else emit('undo')
    return
  }
  if (selectedCells.value.length < 2) {
    if (key === KEYS.TAB) {
      e.preventDefault()
      tabActiveCell()
    }
    else if (e.ctrlKey && key === KEYS.UP) {
      e.preventDefault()
      const rowIndex = +selectedCells.value[0].split('_')[0]
      insertRow(rowIndex)
    }
    else if (e.ctrlKey && key === KEYS.DOWN) {
      e.preventDefault()
      const rowIndex = +selectedCells.value[0].split('_')[0]
      insertRow(rowIndex + 1)
    }
    else if (e.ctrlKey && key === KEYS.LEFT) {
      e.preventDefault()
      const colIndex = +selectedCells.value[0].split('_')[1]
      insertCol(colIndex)
    }
    else if (e.ctrlKey && key === KEYS.RIGHT) {
      e.preventDefault()
      const colIndex = +selectedCells.value[0].split('_')[1]
      insertCol(colIndex + 1)
    }
    else if (key === KEYS.UP) {
      if (formulaCell || cellEditorRef.value?.[0]?.isAtBoundary('start')) {
        e.preventDefault()
        moveActiveCell('UP')
      }
    }
    else if (key === KEYS.DOWN) {
      if (formulaCell || cellEditorRef.value?.[0]?.isAtBoundary('end')) {
        e.preventDefault()
        moveActiveCell('DOWN')
      }
    }
    else if (key === KEYS.LEFT) {
      if (formulaCell || cellEditorRef.value?.[0]?.isAtBoundary('start')) {
        e.preventDefault()
        moveActiveCell('LEFT')
      }
    }
    else if (key === KEYS.RIGHT) {
      if (formulaCell || cellEditorRef.value?.[0]?.isAtBoundary('end')) {
        e.preventDefault()
        moveActiveCell('RIGHT')
      }
    }
  }
  else if (key === KEYS.DELETE) {
    clearSelectedCellText()
  }
}

onMounted(() => {
  document.addEventListener('keydown', keydownListener)
})
onUnmounted(() => {
  document.removeEventListener('keydown', keydownListener)
})

// 单元格文字输入时更新表格数据
const handleInput = (value: string, rowIndex: number, colIndex: number, ignore: boolean) => {
  if (tableCells.value[rowIndex]?.[colIndex]?.formula !== undefined) return
  // 内容立即提交，历史快照仍由父组件防抖，切格时不会遗留待提交的输入。
  const data = [...tableCells.value]
  data[rowIndex] = [...data[rowIndex]]
  data[rowIndex][colIndex] = { ...data[rowIndex][colIndex], text: value }
  emitTextChange(data, ignore)
}

// 插入来自Excel的数据，表格的行/列数不够时自动补足
const insertExcelData = async (data: string[][], rowIndex: number, colIndex: number) => {
  // 输入和粘贴可能发生在同一轮更新中，扩表前先接收最新的单元格内容。
  await nextTick()
  const maxRow = data.length
  const maxCol = data[0].length

  let fillRowCount = 0
  let fillColCount = 0
  if (rowIndex + maxRow > tableCells.value.length) fillRowCount = rowIndex + maxRow - tableCells.value.length
  if (colIndex + maxCol > tableCells.value[0].length) fillColCount = colIndex + maxCol - tableCells.value[0].length
  if (fillRowCount || fillColCount) fillTable(fillRowCount, fillColCount)

  nextTick(() => {
    const cells = [...tableCells.value]
    for (let i = 0; i < maxRow; i++) {
      const row = rowIndex + i
      cells[row] = [...cells[row]]
      for (let j = 0; j < maxCol; j++) {
        const col = colIndex + j
        const cell = cells[row][col]
        if (!cell || cell.formula !== undefined) continue

        let value = plainTextToTableHTML(data[i][j])
        const editor = activedCell.value === `${row}_${col}` ? cellEditorRef.value?.[0] : null
        if (editor) value = editor.replaceText(value)
        else {
          const cached = cellEditorStates.get(cell.id)
          if (cached) {
            let state = cached.state.apply(replaceTableText(cached.state, value))
            state = state.apply(closeHistory(state.tr))
            value = serializeTableText(state.doc)
            cacheCellEditorState(cell, { state, value })
          }
        }
        cells[row][col] = { ...cell, text: value }
      }
    }
    tableCells.value = cells
  })
}

// 获取有效的单元格（排除掉被合并的单元格）
const getEffectiveTableCells = () => {
  const effectiveTableCells = []

  for (let i = 0; i < tableCells.value.length; i++) {
    const rowCells = tableCells.value[i]
    const _rowCells = []
    for (let j = 0; j < rowCells.length; j++) {
      if (!isHideCell(i, j)) _rowCells.push(rowCells[j])
    }
    if (_rowCells.length) effectiveTableCells.push(_rowCells)
  }

  return effectiveTableCells
}

// 检查是否可以删除行和列：有效的行/列数大于1
const checkCanDeleteRowOrCol = () => {
  const effectiveTableCells = getEffectiveTableCells()
  const canDeleteRow = effectiveTableCells.length > 1
  const canDeleteCol = effectiveTableCells[0].length > 1

  return { canDeleteRow, canDeleteCol }
}

const getCommandTargetCell = () => {
  const selectedCell = selectedCells.value.find(cell => !hideCells.value.includes(cell))
  if (!selectedCell) return null

  const [rowIndex, colIndex] = selectedCell.split('_').map(Number)
  return { rowIndex, colIndex }
}

const execTableCommand = (payload: TableCommand) => {
  if (payload.targetId !== props.elementId) return

  if (payload.command === 'set-formula-decimal-places') {
    if (handleElementId.value !== props.elementId) return
    const places = payload.formulaDecimalPlaces
    if (places === undefined || places !== null && (!Number.isInteger(places) || places < 0 || places > 5)) return
    const data = tableCells.value.map((row, r) => row.map((cell, c) => {
      if (cell.id !== payload.cellId || cell.formula === undefined || isHideCell(r, c)) return cell
      if (cell.formulaDecimalPlaces === (places ?? undefined)) return cell
      const result = { ...cell }
      if (places === null) delete result.formulaDecimalPlaces
      else result.formulaDecimalPlaces = places
      return result
    }))
    if (data.some((row, r) => row.some((cell, c) => cell !== tableCells.value[r][c]))) emit('change', data, { immediate: true })
    return
  }

  if (payload.command === 'set-formula') {
    if (handleElementId.value !== props.elementId || payload.formula === undefined) return
    const data = tableCells.value.map((row, r) => row.map((cell, c) => {
      if (cell.id !== payload.cellId || isHideCell(r, c)) return cell
      if (payload.formula === cell.formula || payload.formula === null && cell.formula === undefined) return cell
      cellEditorStates.delete(cell.id)
      if (payload.formula === null) return { ...displayData.value[r][c] }
      const style = cell.formula === undefined
        ? { ...cell.style, ...getTableTextAttrs(EditorState.create({ doc: parseTableText(cell.text) }), cell.style) }
        : cell.style
      return { ...cell, style, text: '', formula: payload.formula }
    }))
    if (!data.some((row, r) => row.some((cell, c) => cell !== tableCells.value[r][c]))) return
    emit('change', data, { immediate: true })
    return
  }

  const targetCell = getCommandTargetCell()
  const isBefore = payload.position === 'before'

  if (payload.command === 'insert-row') {
    const rowIndex = targetCell ? (isBefore ? targetCell.rowIndex : targetCell.rowIndex + 1) : (isBefore ? 0 : tableCells.value.length)
    return insertRow(rowIndex)
  }
  if (payload.command === 'insert-col') {
    const colCount = tableCells.value[0]?.length || 0
    const colIndex = targetCell ? (isBefore ? targetCell.colIndex : targetCell.colIndex + 1) : (isBefore ? 0 : colCount)
    return insertCol(colIndex)
  }
  const { canDeleteRow, canDeleteCol } = checkCanDeleteRowOrCol()

  if (payload.command === 'delete-row') {
    if (!canDeleteRow) return message.warning('表格至少保留一行')
    return deleteRow(targetCell ? targetCell.rowIndex : tableCells.value.length - 1)
  }
  if (payload.command === 'delete-col') {
    if (!canDeleteCol) return message.warning('表格至少保留一列')
    const colCount = tableCells.value[0]?.length || 1
    return deleteCol(targetCell ? targetCell.colIndex : colCount - 1)
  }
}

onMounted(() => {
  emitter.on(EmitterEvents.TABLE_COMMAND, execTableCommand)
})
onUnmounted(() => {
  emitter.off(EmitterEvents.TABLE_COMMAND, execTableCommand)
})

// 检查是否可以合并或拆分
// 必须多选才可以合并
// 必须单选且所选单元格为合并单元格才可以拆分
const checkCanMergeOrSplit = (rowIndex: number, colIndex: number) => {
  const isMultiSelected = selectedCells.value.length > 1
  const targetCell = tableCells.value[rowIndex][colIndex]

  const canMerge = isMultiSelected
  const canSplit = !isMultiSelected && (targetCell.rowspan > 1 || targetCell.colspan > 1)

  return { canMerge, canSplit }
}

const contextmenus = (el: HTMLElement): ContextmenuItem[] => {
  const cellIndex = el.dataset.cellIndex as string
  const rowIndex = +cellIndex.split('_')[0]
  const colIndex = +cellIndex.split('_')[1]

  if (!selectedCells.value.includes(`${rowIndex}_${colIndex}`)) {
    startCell.value = [rowIndex, colIndex]
    endCell.value = []
  }

  const { canMerge, canSplit } = checkCanMergeOrSplit(rowIndex, colIndex)
  const { canDeleteRow, canDeleteCol } = checkCanDeleteRowOrCol()

  return [
    {
      text: '插入列',
      children: [
        { text: '到左侧', handler: () => insertCol(colIndex) },
        { text: '到右侧', handler: () => insertCol(colIndex + 1) },
      ],
    },
    {
      text: '插入行',
      children: [
        { text: '到上方', handler: () => insertRow(rowIndex) },
        { text: '到下方', handler: () => insertRow(rowIndex + 1) },
      ],
    },
    {
      text: '删除列',
      disable: !canDeleteCol,
      handler: () => deleteCol(colIndex),
    },
    {
      text: '删除行',
      disable: !canDeleteRow,
      handler: () => deleteRow(rowIndex),
    },
    { divider: true },
    {
      text: '合并单元格',
      disable: !canMerge,
      handler: mergeCells,
    },
    {
      text: '取消合并单元格',
      disable: !canSplit,
      handler: () => splitCells(rowIndex, colIndex),
    },
    { divider: true },
    {
      text: '选中当前列',
      handler: () => selectCol(colIndex),
    },
    {
      text: '选中当前行',
      handler: () => selectRow(rowIndex),
    },
    {
      text: '选中全部单元格',
      handler: selectAll,
    },
  ]
}
</script>

<style lang="scss" scoped>
.editable-table {
  position: relative;
  user-select: none;
}
table {
  width: 100%;
  position: relative;
  table-layout: fixed;
  border-collapse: collapse;
  border-spacing: 0;
  border: 0;
  word-wrap: break-word;
  user-select: none;

  --themeColor: $themeColor;
  --subThemeColor1: $themeColor;
  --subThemeColor2: $themeColor;

  &.theme {
    background-color: #fff;

    tr:nth-child(2n) .cell {
      background-color: var(--subThemeColor1);
    }
    tr:nth-child(2n + 1) .cell {
      background-color: var(--subThemeColor2);
    }

    &.row-header {
      tr:first-child .cell {
        background-color: var(--themeColor);
      }
    }
    &.row-footer {
      tr:last-child .cell {
        background-color: var(--themeColor);
      }
    }
    &.col-header {
      tr .cell:first-child {
        background-color: var(--themeColor);
      }
    }
    &.col-footer {
      tr .cell:last-child {
        background-color: var(--themeColor);
      }
    }
  }

  .cell {
    position: relative;
    outline: 0;
    white-space: normal;
    word-wrap: break-word;
    vertical-align: middle;
    font-size: 14px;
    background-clip: padding-box;
    cursor: default;

    &.selected::after {
      content: '';
      width: 100%;
      height: 100%;
      position: absolute;
      top: 0;
      left: 0;
      background-color: rgba($color: #666, $alpha: .4);
    }
  }

  .cell-text {
    user-select: none;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    cursor: text;

    &.active {
      user-select: text;
    }
  }

  .cell-text-content {
    min-width: 0;
  }

  .cell-text-static {
    white-space: pre-wrap;

    :deep(p) {
      margin: 0;
    }
    // 仅补渲染占位，不将编辑器的辅助节点写入单元格内容。
    :deep(p)::after {
      content: '\200b';
    }
  }
}

.drag-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 3px;
  background-color: $themeColor;
  margin-left: -1px;
  opacity: 0;
  z-index: 2;
  cursor: col-resize;
}

.row-drag-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 3px;
  background-color: $themeColor;
  margin-top: -1px;
  opacity: 0;
  z-index: 2;
  cursor: row-resize;
}
</style>
