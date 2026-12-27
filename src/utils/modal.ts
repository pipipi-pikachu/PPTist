import { createVNode, render } from 'vue'
import ModalDialog from '@/components/ModalDialog.vue'

export type ModalType = 'info' | 'success' | 'error' | 'warning' | 'confirm'

export interface ModalOptions {
  title?: string
  okText?: string
  onOk?: () => void
}

export interface ConfirmOptions extends ModalOptions {
  cancelText?: string
  onCancel?: () => void
}

const queue: (() => void)[] = []

const openModal = (type: ModalType, message: string, { onOk, onCancel, ...options }: ConfirmOptions = {}) => {
  return new Promise<boolean>(resolve => {
    const show = () => {
      const container = document.createElement('div')
      const vm = createVNode(ModalDialog, {
        ...options,
        type,
        message,
        onFinish: (confirmed: boolean) => {
          render(null, container)
          resolve(confirmed)
          queue.shift()
          queue[0]?.()
        },
      })
      render(vm, container)
    }

    queue.push(show)
    if (queue.length === 1) show()
  }).then(confirmed => {
    if (confirmed) onOk?.()
    else if (type === 'confirm') onCancel?.()
    return confirmed
  })
}

const notice = (type: Exclude<ModalType, 'confirm'>) => async (message: string, options?: ModalOptions) => {
  await openModal(type, message, options)
}

const modal = {
  info: notice('info'),
  success: notice('success'),
  error: notice('error'),
  warning: notice('warning'),
  confirm: (message: string, options?: ConfirmOptions) => openModal('confirm', message, options),
}

export default modal
