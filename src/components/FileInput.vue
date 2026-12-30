<template>
  <div class="file-input" :class="{ disabled }" @click="handleClick()">
    <slot></slot>
    <input 
      class="input"
      type="file" 
      name="upload" 
      ref="inputRef" 
      :accept="accept" 
      :disabled="disabled"
      @change="$event => handleChange($event)"
      @click.stop
    >
  </div>
</template>

<script lang="ts" setup>
import { useTemplateRef } from 'vue'

const props = withDefaults(defineProps<{
  accept?: string
  disabled?: boolean
}>(), {
  accept: 'image/*',
  disabled: false,
})

const emit = defineEmits<{
  (event: 'change', payload: FileList): void
}>()

const inputRef = useTemplateRef<HTMLInputElement>('inputRef')

const handleClick = () => {
  if (props.disabled || !inputRef.value) return
  inputRef.value.value = ''
  inputRef.value.click()
}
const handleChange = (e: Event) => {
  if (props.disabled) return
  const files = (e.target as HTMLInputElement).files
  if (files) emit('change', files)
}
</script>

<style lang="scss" scoped>
.file-input.disabled {
  pointer-events: none;
  cursor: not-allowed;
}
.input {
  display: none;
}
</style>