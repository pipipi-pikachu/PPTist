<template>
  <div class="table-formula-panel" v-if="target">
    <div class="formula-header">
      <span>公式计算 · {{ getTableCellAddress(target.row, target.col) }}</span>
      <Switch :value="enabled" :disabled="table?.lock" @update:value="toggleFormula" />
    </div>
    <template v-if="enabled">
      <div class="formula-input-row">
        <Input
          v-model:value="formula"
          :disabled="table?.lock"
          placeholder="例如：=SUM(A1:A3)"
        />
        <Popover
          class="formula-functions"
          trigger="manual"
          v-model:value="functionsVisible"
        >
          <template #content>
            <div class="formula-function-menu">
              <PopoverMenuItem v-for="item in TABLE_FORMULA_FUNCTIONS" :key="item.name" @click="insertFunction(item.name)">
                {{ item.name }} · {{ item.label }}
              </PopoverMenuItem>
            </div>
          </template>
          <Button class="formula-function-button" :disabled="table?.lock" aria-label="选择函数模板" @click="functionsVisible = !functionsVisible">
            <i-icon-park-outline:down />
          </Button>
        </Popover>
      </div>
      <div class="formula-decimal-places">
        <span>小数位数：</span>
        <Select
          :value="target.cell.formulaDecimalPlaces ?? 'auto'"
          :options="decimalPlacesOptions"
          :disabled="table?.lock"
          @update:value="setDecimalPlaces"
        />
      </div>
      <div class="formula-result" :class="{ error: error }">
        {{ error ? `${error.error}：${error.message}` : `结果：${previewText}` }}
      </div>
      <Button class="apply-formula" :disabled="table?.lock || formula === target.cell.formula" @click="applyFormula">应用公式</Button>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useMainStore } from '@/store'
import { TABLE_FORMULA_FUNCTIONS, formatTableFormulaValue, getTableCellAddress, getTableFormulaResults, isTableFormulaError } from '@/utils/table'
import emitter, { EmitterEvents } from '@/utils/emitter'

import Button from '@/components/Button.vue'
import Select from '@/components/Select.vue'
import Switch from '@/components/Switch.vue'
import Input from '@/components/Input.vue'
import Popover from '@/components/Popover.vue'
import PopoverMenuItem from '@/components/PopoverMenuItem.vue'

const { handleElement, selectedTableCells } = storeToRefs(useMainStore())
const table = computed(() => handleElement.value?.type === 'table' ? handleElement.value : null)
const target = computed(() => {
  if (!table.value || selectedTableCells.value.length !== 1) return null
  const [row, col] = selectedTableCells.value[0].split('_').map(Number)
  const cell = table.value.data[row]?.[col]
  return cell ? { row, col, cell } : null
})
const enabled = computed(() => target.value?.cell.formula !== undefined)
const formula = ref('')
const functionsVisible = ref(false)
const decimalPlacesOptions = [
  { label: '自动', value: 'auto' },
  ...Array.from({ length: 6 }, (_, value) => ({ label: `${value} 位`, value })),
]

const resetFormula = () => formula.value = target.value?.cell.formula || ''
watch([() => table.value?.id, () => target.value?.cell.id, () => target.value?.cell.formula], resetFormula, { immediate: true })

const preview = computed(() => {
  if (!table.value || !target.value || !enabled.value) return null
  const { row, col } = target.value
  const data = table.value.data.map((cells, r) => cells.map((cell, c) => r === row && c === col ? { ...cell, formula: formula.value } : cell))
  return getTableFormulaResults(data).get(`${row}_${col}`) ?? null
})
const error = computed(() => isTableFormulaError(preview.value) ? preview.value : null)
const previewText = computed(() => formatTableFormulaValue(preview.value, target.value?.cell.formulaDecimalPlaces))

const setDecimalPlaces = (value: string | number) => {
  if (!table.value || table.value.lock || !target.value || !enabled.value) return
  emitter.emit(EmitterEvents.TABLE_COMMAND, {
    targetId: table.value.id,
    command: 'set-formula-decimal-places',
    cellId: target.value.cell.id,
    formulaDecimalPlaces: value === 'auto' ? null : Number(value),
  })
}

const setFormula = (value: string | null) => {
  if (!table.value || table.value.lock || !target.value) return
  emitter.emit(EmitterEvents.TABLE_COMMAND, {
    targetId: table.value.id,
    command: 'set-formula',
    cellId: target.value.cell.id,
    formula: value,
  })
}
const toggleFormula = (value: boolean) => setFormula(value ? '=0' : null)
const applyFormula = () => {
  if (!enabled.value || formula.value === target.value?.cell.formula) return
  const text = formula.value.trim()
  const value = text.startsWith('=') ? text : `=${text}`
  if (value === target.value?.cell.formula) formula.value = value
  else setFormula(value)
}
const insertFunction = (name: string) => {
  const item = TABLE_FORMULA_FUNCTIONS.find(item => item.name === name)
  if (item) formula.value = item.example
  functionsVisible.value = false
}
</script>

<style lang="scss" scoped>
.formula-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.formula-input-row {
  display: flex;
  gap: 8px;

  .input {
    flex: 1;
    min-width: 0;
  }
  .formula-functions {
    width: 32px;
    flex-shrink: 0;
  }
}
.formula-function-button {
  width: 32px;
  padding: 0 3px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.formula-function-menu {
  min-width: 200px;
  max-height: 280px;
  overflow-y: auto;
  white-space: nowrap;
}
.formula-result {
  margin-top: 8px;
  word-break: break-word;
  font-size: 12px;
  color: #999;

  &.error {
    color: #d93025;
  }
}
.formula-decimal-places {
  display: flex;
  align-items: center;
  margin-top: 10px;

  span {
    width: 40%;
  }
  .select-wrap {
    width: 60%;
  }
}
.apply-formula {
  width: 100%;
  margin-top: 10px;
}
</style>
