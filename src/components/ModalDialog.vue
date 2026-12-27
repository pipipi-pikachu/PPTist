<template>
  <Modal
    :visible="visible"
    :width="400"
    :contentStyle="{ maxWidth: 'calc(100% - 32px)' }"
    :closeOnClickMask="false"
    @closed="close(false)"
    @after-leave="emit('finish', confirmed)"
  >
    <div class="dialog-body">
      <i-icon-park-solid:check-one class="icon success" v-if="type === 'success'" />
      <i-icon-park-solid:close-one class="icon error" v-else-if="type === 'error'" />
      <i-icon-park-solid:info class="icon info" v-else-if="type === 'info'" />
      <i-icon-park-solid:attention class="icon warning" v-else />
      <div class="title">{{ dialogTitle }}</div>
      <div class="description">{{ message }}</div>
    </div>
    <div class="dialog-footer">
      <Button v-if="type === 'confirm'" @click="close(false)">{{ cancelText }}</Button>
      <Button type="primary" @click="close(true)">{{ okText }}</Button>
    </div>
  </Modal>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue'
import type { ModalType } from '@/utils/modal'
import Button from './Button.vue'
import Modal from './Modal.vue'

const props = withDefaults(defineProps<{
  type: ModalType
  title?: string
  message: string
  okText?: string
  cancelText?: string
}>(), {
  okText: '确定',
  cancelText: '取消',
})

const emit = defineEmits<{
  (event: 'finish', confirmed: boolean): void
}>()

const titles = { info: '提示', success: '成功', error: '错误', warning: '警告', confirm: '确认操作' }
const dialogTitle = computed(() => props.title ?? titles[props.type])
const visible = ref(false)
let confirmed = false

onMounted(() => visible.value = true)

const close = (result: boolean) => {
  if (!visible.value) return
  confirmed = result
  visible.value = false
}
</script>

<style lang="scss" scoped>
.dialog-body {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px 12px;
  overflow-wrap: anywhere;

  .icon {
    font-size: 20px;
    transform: translateY(1px);

    &.info { color: #1677ff; }
    &.success { color: #52c41a; }
    &.error { color: #ff4d4f; }
    &.warning { color: #faad14; }
  }
  .title {
    font-size: 16px;
    font-weight: 600;
  }
  .description {
    grid-column: 2;
    max-height: 50vh;
    overflow: auto;
    white-space: pre-wrap;
    font-size: 14px;
  }
}
.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}
</style>
