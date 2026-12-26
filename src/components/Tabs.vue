<template>
  <div class="tabs"
    :class="{
      'card': card,
      'space-around': spaceAround,
      'space-between': spaceBetween,
    }" 
    :style="tabsStyle || {}"
  >
    <div 
      class="tab" 
      :class="{ 'active': tab.key === value, 'disabled': tab.disabled }"
      v-for="tab in tabs" 
      :key="tab.key"
      :style="{
        ...(tabStyle || {}),
        '--color': tab.color,
      }"
      @click="!tab.disabled && emit('update:value', tab.key)"
    >{{tab.label}}</div>
  </div>
</template>

<script lang="ts" setup>
import { type CSSProperties } from 'vue'

interface TabItem {
  key: string
  label: string
  color?: string
  disabled?: boolean
}

withDefaults(defineProps<{
  value: string
  tabs: TabItem[]
  card?: boolean
  tabsStyle?: CSSProperties
  tabStyle?: CSSProperties
  spaceAround?: boolean
  spaceBetween?: boolean
}>(), {
  card: false,
  spaceAround: false,
  spaceBetween: false,
})

const emit = defineEmits<{
  (event: 'update:value', payload: string): void
}>()
</script>

<style lang="scss" scoped>
.tabs {
  display: flex;
  user-select: none;
  line-height: 1;

  &:not(.card) {
    font-size: 13px;
    align-items: center;
    justify-content: flex-start;
    border-bottom: 1px solid $borderColor;

    &.space-around {
      justify-content: space-around;
    }
    &.space-between {
      justify-content: space-between;
    }

    .tab {
      text-align: center;
      border-bottom: 2px solid transparent;
      padding: 8px 10px;
      cursor: pointer;

      &.active {
        border-bottom: 2px solid var(--color, $themeColor);
      }
      &.disabled {
        opacity: 0.35;
        cursor: default;
      }
    }
  }

  &.card {
    height: 40px;
    padding: 5px 6px 0;
    font-size: 12px;
    flex-shrink: 0;
    background-color: $lightGray;
    border-bottom: 1px solid $borderColor;

    .tab {
      flex: 1;
      min-width: 0;
      padding: 0 4px;
      position: relative;
      display: flex;
      justify-content: center;
      align-items: center;
      color: #41464b;
      border-radius: $borderRadius $borderRadius 0 0;
      transition: background-color $transitionDelayFast, color $transitionDelayFast, box-shadow $transitionDelayFast;
      cursor: pointer;

      &.active {
        color: var(--color, $themeColor);
        background-color: #fff;
        box-shadow: inset 0 1px 0 $borderColor, inset 1px 0 0 $borderColor, inset -1px 0 0 $borderColor;

        &::after {
          content: '';
          position: absolute;
          height: 1px;
          bottom: -1px;
          left: 1px;
          right: 1px;
          background-color: #fff;
          pointer-events: none;
        }
      }

      &.disabled {
        opacity: 0.35;
        cursor: default;
      }
    }
  }
}
</style>