import type { Directive, DirectiveBinding } from 'vue'
import tippy, { type Instance, type Placement } from 'tippy.js'

import './tooltip.scss'

const TOOLTIP_INSTANCE = 'TOOLTIP_INSTANCE'
const TOOLTIP_ARIA_OWNED = 'TOOLTIP_ARIA_OWNED'

interface CustomHTMLElement extends HTMLElement {
  [TOOLTIP_INSTANCE]?: Instance
  [TOOLTIP_ARIA_OWNED]?: boolean
}

const toPlainTooltipText = (content: string): string => {
  if (!content) return ''
  let text = content
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(content, 'text/html')
    text = doc.body.textContent ?? ''
  }
  return text.replace(/\s+/g, ' ').trim()
}

// Icon-only controls that rely on v-tooltip lack accessible names for screen readers
// and automated accessibility checks. Populate aria-label from the tooltip text unless
// the element already has visible text or an explicit aria-label.
const syncAriaLabel = (el: CustomHTMLElement, content: string) => {
  const alreadyOwned = Boolean(el[TOOLTIP_ARIA_OWNED])
  if (!alreadyOwned) {
    if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) return
    if ((el.textContent || '').trim().length > 0) return
  }
  const label = toPlainTooltipText(content)
  if (label) {
    el.setAttribute('aria-label', label)
    el[TOOLTIP_ARIA_OWNED] = true
  }
  else if (alreadyOwned) {
    el.removeAttribute('aria-label')
    delete el[TOOLTIP_ARIA_OWNED]
  }
}

type Delay = number | [number | null, number | null]

interface BindingValue {
  content: string
  placement?: Placement
  delay?: Delay
}

const TooltipDirective: Directive = {
  mounted(el: CustomHTMLElement, binding: DirectiveBinding<BindingValue | string>) {
    let content = ''
    let placement: Placement = 'top'
    let delay: Delay = [300, 0]

    if (typeof binding.value === 'string') {
      content = binding.value
    }
    else {
      content = binding.value.content
      if (binding.value.placement !== undefined) placement = binding.value.placement
      if (binding.value.delay !== undefined) delay = binding.value.delay
    }

    syncAriaLabel(el, content)

    el[TOOLTIP_INSTANCE] = tippy(el, {
      content,
      theme: 'tooltip',
      duration: 100,
      animation: 'scale',
      allowHTML: true,
      placement,
      delay,
    })
  },

  updated(el: CustomHTMLElement, binding: DirectiveBinding<BindingValue | string>) {
    let content = ''
    if (typeof binding.value === 'string') {
      content = binding.value
    }
    else {
      content = binding.value.content
    }
    syncAriaLabel(el, content)
    if (el[TOOLTIP_INSTANCE]) el[TOOLTIP_INSTANCE].setContent(content)
  },
  
  unmounted(el: CustomHTMLElement) {
    if (el[TOOLTIP_INSTANCE]) el[TOOLTIP_INSTANCE].destroy()
  },
}

export default TooltipDirective