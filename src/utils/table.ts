import { strip } from 'number-precision'
import { EditorState } from 'prosemirror-state'
import type { TableCell } from '@/types/slides'
import { parseTableText, serializeTableText, plainTextToTableHTML, setTableTextAttrs, type TableTextAttrs } from '@/utils/prosemirror/table'

export const TABLE_FORMULA_FUNCTIONS = [
  { name: 'SUM', label: '求和', example: '=SUM(A1:A3)' },
  { name: 'AVERAGE', label: '平均值', example: '=AVERAGE(A1:A3)' },
  { name: 'MIN', label: '最小值', example: '=MIN(A1:A3)' },
  { name: 'MAX', label: '最大值', example: '=MAX(A1:A3)' },
  { name: 'COUNT', label: '数值计数', example: '=COUNT(A1:A3)' },
  { name: 'COUNTA', label: '非空计数', example: '=COUNTA(A1:A3)' },
  { name: 'ABS', label: '绝对值', example: '=ABS(A1)' },
  { name: 'ROUND', label: '四舍五入', example: '=ROUND(A1,2)' },
  { name: 'IF', label: '条件判断', example: '=IF(A1>=60,"通过","未通过")' },
  { name: 'IFERROR', label: '错误替代', example: '=IFERROR(A1/B1,0)' },
  { name: 'AND', label: '同时成立', example: '=AND(A1>0,B1>0)' },
  { name: 'OR', label: '任一成立', example: '=OR(A1>0,B1>0)' },
]

const errorMessages = {
  '#ERROR!': '公式语法错误',
  '#REF!': '单元格引用无效或已被删除',
  '#DIV/0!': '除数为 0 或缺少可计算单元格',
  '#NAME?': '不支持的函数或名称',
  '#VALUE!': '函数参数数量或类型错误',
  '#NUM!': '数值超出计算范围',
  '#CYCLE!': '存在循环引用',
}

type ErrorCode = keyof typeof errorMessages
export interface TableFormulaError {
  error: ErrorCode
  message: string
}
type Scalar = number | string | boolean | null
export type TableFormulaValue = Scalar | TableFormulaError
type Value = TableFormulaValue | TableFormulaValue[]
interface Reference {
  row: number
  col: number
}
type Expression =
  | { type: 'literal'; value: Scalar }
  | { type: 'error'; value: TableFormulaError }
  | { type: 'name'; name: string }
  | { type: 'reference'; ref: Reference }
  | { type: 'range'; from: Reference; to: Reference }
  | { type: 'unary'; operator: string; argument: Expression }
  | { type: 'binary'; operator: string; left: Expression; right: Expression }
  | { type: 'call'; name: string; args: Expression[] }

interface Token {
  type: 'number' | 'string' | 'name' | 'symbol' | 'error' | 'end'
  text: string
}
const numericPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const precedence: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '+': 2, '-': 2, '*': 3, '/': 3 }
const makeError = (error: ErrorCode, message = errorMessages[error]): TableFormulaError => ({ error, message })
export const isTableFormulaError = (value: unknown): value is TableFormulaError => {
  return !!value && typeof value === 'object' && 'error' in value && typeof value.error === 'string' && Object.prototype.hasOwnProperty.call(errorMessages, value.error)
}
export const formatTableFormulaValue = (value: TableFormulaValue, decimalPlaces?: number) => {
  if (isTableFormulaError(value)) return value.error
  if (value === null) return ''
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number' && decimalPlaces !== undefined && Number.isInteger(decimalPlaces) && decimalPlaces >= 0 && decimalPlaces <= 5) {
    return roundNumber(value, decimalPlaces).toFixed(decimalPlaces)
  }
  return String(value)
}

export const getTableCellAddress = (row: number, col: number) => {
  let letters = ''
  for (let index = col + 1; index > 0; index = Math.floor((index - 1) / 26)) {
    letters = String.fromCharCode(65 + (index - 1) % 26) + letters
  }
  return `${letters}${row + 1}`
}

export const getHiddenTableCells = (data: TableCell[][]) => {
  const hidden = new Set<string>()
  data.forEach((row, r) => row.forEach((cell, c) => {
    for (let i = r; i < Math.min(r + cell.rowspan, data.length); i++) {
      for (let j = c; j < Math.min(c + cell.colspan, row.length); j++) {
        if (i !== r || j !== c) hidden.add(`${i}_${j}`)
      }
    }
  }))
  return hidden
}

const parseReference = (text: string): Reference | null => {
  const match = /^([A-Z]+)([1-9]\d*)$/i.exec(text)
  if (!match) return null
  let col = 0
  for (const letter of match[1].toUpperCase()) col = col * 26 + letter.charCodeAt(0) - 64
  const row = Number(match[2]) - 1
  if (!Number.isSafeInteger(row) || !Number.isSafeInteger(col)) return null
  return { row, col: col - 1 }
}

const tokenize = (source: string): Token[] => {
  if (source.length > 10000) throw makeError('#ERROR!', '公式过长')
  const tokens: Token[] = []
  let index = 0
  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index++
      continue
    }
    const remaining = source.slice(index)
    if (source[index] === '"') {
      let text = ''
      let closed = false
      index++
      while (index < source.length) {
        if (source[index] !== '"') text += source[index++]
        else if (source[index + 1] === '"') {
          text += '"'
          index += 2
        }
        else {
          index++
          closed = true
          break
        }
      }
      if (!closed) throw makeError('#ERROR!', '字符串缺少结束引号')
      tokens.push({ type: 'string', text })
      continue
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(remaining)
    const name = /^[A-Z_][A-Z_0-9]*/i.exec(remaining)
    const error = /^(#REF!|#DIV\/0!|#NAME\?|#VALUE!|#NUM!|#CYCLE!|#ERROR!)/i.exec(remaining)
    const symbol = /^(<=|>=|<>|[+\-*/=<>(),:])/.exec(remaining)
    const match = number || name || error || symbol
    if (!match) throw makeError('#ERROR!', `无法识别第 ${index + 1} 个字符`)
    index += match[0].length
    tokens.push({ type: number ? 'number' : name ? 'name' : error ? 'error' : 'symbol', text: match[0] })
    if (tokens.length > 1000) throw makeError('#ERROR!', '公式过于复杂')
  }
  tokens.push({ type: 'end', text: '' })
  return tokens
}

const parseFormula = (formula: string) => {
  const source = formula.trim().replace(/^=/, '')
  const tokens = tokenize(source)
  let index = 0
  const expect = (text: string) => {
    if (tokens[index].text !== text) throw makeError('#ERROR!', `缺少 ${text}`)
    index++
  }
  const parsePrimary = (depth: number): Expression => {
    if (depth > 100) throw makeError('#ERROR!', '公式嵌套过深')
    const token = tokens[index++]
    if (token.type === 'number') {
      const value = Number(token.text)
      return Number.isFinite(value) ? { type: 'literal', value } : { type: 'error', value: makeError('#NUM!') }
    }
    if (token.type === 'string') return { type: 'literal', value: token.text }
    if (token.type === 'error') return { type: 'error', value: makeError(token.text.toUpperCase() as ErrorCode) }
    if (token.text === '+' || token.text === '-') return { type: 'unary', operator: token.text, argument: parsePrimary(depth + 1) }
    if (token.text === '(') {
      const expression = parseExpression(0, depth + 1)
      expect(')')
      return expression
    }
    if (token.type !== 'name') throw makeError('#ERROR!', '缺少数值、引用或函数')
    const name = token.text.toUpperCase()
    if (tokens[index].text === '(') {
      index++
      const args: Expression[] = []
      if (tokens[index].text !== ')') {
        args.push(parseExpression(0, depth + 1))
        while (tokens[index].text === ',') {
          index++
          args.push(parseExpression(0, depth + 1))
        }
      }
      expect(')')
      return { type: 'call', name, args }
    }
    if (name === 'TRUE' || name === 'FALSE') return { type: 'literal', value: name === 'TRUE' }
    const ref = parseReference(name)
    if (!ref) return { type: 'name', name }
    if (tokens[index].text !== ':') return { type: 'reference', ref }
    index++
    const end = tokens[index++]
    const to = end.type === 'name' ? parseReference(end.text) : null
    if (!to) throw makeError('#ERROR!', '区域需两个有效单元格地址')
    return { type: 'range', from: ref, to }
  }
  const parseExpression = (minimum: number, depth: number): Expression => {
    let left = parsePrimary(depth)
    while ((precedence[tokens[index].text] || 0) > minimum) {
      const operator = tokens[index++].text
      const right = parseExpression(precedence[operator], depth + 1)
      left = { type: 'binary', operator, left, right }
    }
    return left
  }
  const expression = parseExpression(0, 0)
  if (tokens[index].type !== 'end') throw makeError('#ERROR!', `多余的内容：${tokens[index].text}`)
  return expression
}

const toNumber = (value: Scalar): number => {
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return Number(value)
  const text = value?.trim() || ''
  return numericPattern.test(text) ? Number(text) : 0
}

const compareValues = (left: Scalar, right: Scalar, operator: string): TableFormulaValue => {
  const normalize = (value: Scalar, other: Scalar): string | number => {
    // 空白在文本比较中视为空串，在数值比较中视为 0；普通文本不能转换为 0。
    if (value === null) return typeof other === 'string' && !numericPattern.test(other.trim()) ? '' : 0
    if (typeof value === 'string') return numericPattern.test(value.trim()) ? Number(value) : value.toLowerCase()
    return Number(value)
  }
  const first = normalize(left, right)
  const second = normalize(right, left)
  if (typeof first === 'number' && !Number.isFinite(first) || typeof second === 'number' && !Number.isFinite(second)) return makeError('#NUM!')
  if (typeof first !== typeof second) {
    if (operator === '=') return false
    if (operator === '<>') return true
    return makeError('#VALUE!', '文本和数值不能进行大小比较')
  }
  switch (operator) {
    case '=': return first === second
    case '<>': return first !== second
    case '<': return first < second
    case '>': return first > second
    case '<=': return first <= second
    case '>=': return first >= second
    default: return makeError('#ERROR!')
  }
}

const finiteNumber = (value: number): TableFormulaValue => {
  if (!Number.isFinite(value)) return makeError('#NUM!')
  const rounded = strip(value)
  return Number.isFinite(rounded) ? rounded : value
}
const scalar = (value: Value): TableFormulaValue => Array.isArray(value) ? makeError('#VALUE!', '此处需要单个值，不能使用区域') : value
const roundNumber = (value: number, digits: number) => {
  const shift = (number: number, places: number) => {
    const [base, exponent = '0'] = String(number).split('e')
    return Number(`${base}e${Number(exponent) + places}`)
  }
  const shifted = shift(Math.abs(value), digits)
  if (!Number.isFinite(shifted)) return value
  return Math.sign(value) * shift(Math.round(shifted), -digits)
}

export const calculateTableFormulas = (data: TableCell[][], readText: (html: string) => string = text => text) => {
  const results = new Map<string, TableFormulaValue>()
  const visiting: string[] = []
  const cyclic = new Set<string>()
  const hidden = getHiddenTableCells(data)

  const evaluateCall = (node: Extract<Expression, { type: 'call' }>): Value => {
    const { name, args } = node
    if (!TABLE_FORMULA_FUNCTIONS.some(item => item.name === name)) return makeError('#NAME?')
    const argumentCounts: Record<string, number> = { IF: 3, IFERROR: 2, ROUND: 2, ABS: 1 }
    const arity = argumentCounts[name]
    if (arity ? args.length !== arity : !args.length) return makeError('#VALUE!', `${name} 的参数数量不正确`)
    if (name === 'IF') {
      const condition = scalar(evaluate(args[0]))
      if (isTableFormulaError(condition)) return condition
      return evaluate(args[toNumber(condition) ? 1 : 2])
    }
    if (name === 'IFERROR') {
      const result = evaluate(args[0])
      return isTableFormulaError(result) && result.error !== '#CYCLE!' ? evaluate(args[1]) : result
    }
    const values: TableFormulaValue[] = []
    for (const argument of args) {
      const result = evaluate(argument)
      if (Array.isArray(result)) {
        if (name === 'ABS' || name === 'ROUND') return makeError('#VALUE!', `${name} 不接受区域参数`)
        for (const value of result) values.push(value)
      }
      else values.push(result)
    }
    const error = values.find(value => isTableFormulaError(value) && value.error === '#CYCLE!') || values.find(isTableFormulaError)
    if (error) return error
    const scalars = values as Scalar[]
    const numbers = scalars.map(toNumber)
    if (name === 'COUNT') return scalars.filter(value => typeof value === 'number' || typeof value === 'string' && numericPattern.test(value.trim())).length
    if (name === 'COUNTA') return scalars.filter(value => value !== null && value !== '').length
    if (numbers.some(number => !Number.isFinite(number))) return makeError('#NUM!')
    if (name === 'AND') return numbers.every(Boolean)
    if (name === 'OR') return numbers.some(Boolean)
    if (name === 'SUM') return finiteNumber(numbers.reduce((sum, number) => sum + number, 0))
    if (name === 'AVERAGE') return numbers.length ? finiteNumber(numbers.reduce((mean, number) => mean + number / numbers.length, 0)) : makeError('#DIV/0!')
    if (name === 'MIN') return numbers.length ? finiteNumber(numbers.reduce((a, b) => Math.min(a, b))) : 0
    if (name === 'MAX') return numbers.length ? finiteNumber(numbers.reduce((a, b) => Math.max(a, b))) : 0
    if (name === 'ABS') return finiteNumber(Math.abs(numbers[0]))
    const digits = Math.trunc(numbers[1])
    if (!Number.isFinite(digits) || Math.abs(digits) > 308) return makeError('#NUM!', 'ROUND 的位数应在 -308 到 308 之间')
    return finiteNumber(roundNumber(numbers[0], digits))
  }

  const evaluate = (node: Expression): Value => {
    switch (node.type) {
      case 'literal': return node.value
      case 'error': return node.value
      case 'name': return makeError('#NAME?')
      case 'reference': return resolveCell(node.ref.row, node.ref.col)
      case 'range': {
        const { from, to } = node
        if (!data[from.row]?.[from.col] || !data[to.row]?.[to.col]) return makeError('#REF!')
        const values: TableFormulaValue[] = []
        for (let row = Math.min(from.row, to.row); row <= Math.max(from.row, to.row); row++) {
          for (let col = Math.min(from.col, to.col); col <= Math.max(from.col, to.col); col++) {
            if (!hidden.has(`${row}_${col}`)) values.push(resolveCell(row, col))
          }
        }
        return values
      }
      case 'call': return evaluateCall(node)
      case 'unary': {
        const value = scalar(evaluate(node.argument))
        if (isTableFormulaError(value)) return value
        return finiteNumber(toNumber(value) * (node.operator === '-' ? -1 : 1))
      }
      case 'binary': {
        const left = scalar(evaluate(node.left))
        const right = scalar(evaluate(node.right))
        if (isTableFormulaError(right) && right.error === '#CYCLE!') return right
        if (isTableFormulaError(left)) return left
        if (isTableFormulaError(right)) return right
        const a = toNumber(left), b = toNumber(right)
        switch (node.operator) {
          case '+': return finiteNumber(a + b)
          case '-': return finiteNumber(a - b)
          case '*': return finiteNumber(a * b)
          case '/': return b === 0 ? makeError('#DIV/0!') : finiteNumber(a / b)
          case '=':
          case '<>':
          case '<':
          case '>':
          case '<=':
          case '>=': return compareValues(left, right, node.operator)
          default: return makeError('#ERROR!')
        }
      }
      default: return makeError('#ERROR!')
    }
  }

  const resolveCell = (row: number, col: number): TableFormulaValue => {
    const key = `${row}_${col}`
    const cell = data[row]?.[col]
    if (!cell) return makeError('#REF!')
    if (hidden.has(key)) return null
    if (results.has(key)) return results.get(key)!
    const cycleStart = visiting.indexOf(key)
    if (cycleStart !== -1) {
      visiting.slice(cycleStart).forEach(id => cyclic.add(id))
      return makeError('#CYCLE!')
    }
    if (cell.formula === undefined) {
      const text = readText(cell.text).trim()
      const value = text && numericPattern.test(text) ? finiteNumber(Number(text)) : text || null
      results.set(key, value)
      return value
    }
    if (visiting.length >= 100) return makeError('#ERROR!', '公式引用层级过深')
    visiting.push(key)
    let value: TableFormulaValue
    try {
      value = scalar(evaluate(parseFormula(cell.formula)))
    }
    catch (error) {
      value = isTableFormulaError(error) ? error : makeError('#ERROR!')
    }
    visiting.pop()
    if (cyclic.has(key)) value = makeError('#CYCLE!')
    results.set(key, value)
    return value
  }

  data.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.formula !== undefined) resolveCell(r, c)
  }))
  return results
}

export interface TableFormulaStructureChange {
  axis: 'row' | 'col'
  index: number
  remove?: boolean
}

// 在结构操作前调用；只改写引用受到影响的公式，不替换字符串中的地址。
export const updateTableFormulaReferences = (data: TableCell[][], change: TableFormulaStructureChange) => {
  const { axis, index, remove } = change
  const updateExpression = (node: Expression): Expression => {
    if (node.type === 'reference') {
      if (remove && node.ref[axis] === index) return { type: 'error', value: makeError('#REF!') }
      if (node.ref[axis] >= index) node.ref[axis] += remove ? -1 : 1
    }
    else if (node.type === 'range') {
      const lower = Math.min(node.from[axis], node.to[axis])
      const upper = Math.max(node.from[axis], node.to[axis])
      if (remove && lower === index && upper === index) return { type: 'error', value: makeError('#REF!') }
      const start = lower >= index ? lower + (remove && lower > index ? -1 : remove ? 0 : 1) : lower
      const end = upper >= index ? upper + (remove ? -1 : 1) : upper
      const forward = node.from[axis] <= node.to[axis]
      node.from[axis] = forward ? start : end
      node.to[axis] = forward ? end : start
    }
    else if (node.type === 'unary') node.argument = updateExpression(node.argument)
    else if (node.type === 'binary') {
      node.left = updateExpression(node.left)
      node.right = updateExpression(node.right)
    }
    else if (node.type === 'call') node.args = node.args.map(updateExpression)
    return node
  }
  const print = (node: Expression): string => {
    switch (node.type) {
      case 'literal': return typeof node.value === 'string' ? `"${node.value.replace(/"/g, '""')}"` : String(node.value).toUpperCase()
      case 'error': return node.value.error
      case 'name': return node.name
      case 'reference': return getTableCellAddress(node.ref.row, node.ref.col)
      case 'range': return `${getTableCellAddress(node.from.row, node.from.col)}:${getTableCellAddress(node.to.row, node.to.col)}`
      case 'unary': return `(${node.operator}${print(node.argument)})`
      case 'binary': return `(${print(node.left)}${node.operator}${print(node.right)})`
      case 'call': return `${node.name}(${node.args.map(print).join(',')})`
      default: return ''
    }
  }
  for (const row of data) {
    for (const cell of row) {
      if (cell.formula === undefined) continue
      try {
        const expression = parseFormula(cell.formula)
        const original = print(expression)
        const updated = print(updateExpression(expression))
        if (updated !== original) cell.formula = `=${updated}`
      }
      catch { /* 错误公式保留原始输入，继续向用户显示错误。 */ }
    }
  }
}

export const updateTableCellTextAttrs = (cell: TableCell, attrs: Partial<TableTextAttrs>) => {
  if (cell.formula !== undefined) {
    cell.style = { ...cell.style, ...attrs }
    return
  }
  const state = EditorState.create({ doc: parseTableText(cell.text) })
  cell.text = serializeTableText(state.apply(setTableTextAttrs(state, attrs, true)).doc)
  cell.style = { ...cell.style, ...attrs }
}

export const getTableFormulaResults = (data: TableCell[][]) => calculateTableFormulas(data, html => {
  const doc = parseTableText(html)
  return doc.textBetween(0, doc.content.size, '\n', '\n')
})

// 结果只在显示时生成；源数据和历史记录中仅保存公式及样式。
export const getTableDisplayData = (data: TableCell[][]) => {
  if (!data.some(row => row.some(cell => cell.formula !== undefined))) return data
  const results = getTableFormulaResults(data)
  return data.map((row, r) => row.map((cell, c) => {
    if (cell.formula === undefined) return cell
    return getTableFormulaResultCell(cell, formatTableFormulaValue(results.get(`${r}_${c}`) ?? null, cell.formulaDecimalPlaces))
  }))
}

const getTableFormulaResultCell = (cell: TableCell, text: string): TableCell => {
  const result = { ...cell, text: plainTextToTableHTML(text) }
  delete result.formula
  delete result.formulaDecimalPlaces
  updateTableCellTextAttrs(result, cell.style || {})
  return result
}
