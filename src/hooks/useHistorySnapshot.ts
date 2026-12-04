import { debounce, throttle, type DebouncedFunc } from 'lodash'
import { useSnapshotStore } from '@/store'

const pendingSnapshots = new WeakMap<ReturnType<typeof useSnapshotStore>, Set<DebouncedFunc<() => Promise<void>>>>()

export default () => {
  const snapshotStore = useSnapshotStore()
  const pending = pendingSnapshots.get(snapshotStore) || new Set<DebouncedFunc<() => Promise<void>>>()
  pendingSnapshots.set(snapshotStore, pending)

  // 添加历史快照(历史记录)
  const saveSnapshot = debounce(function() {
    pending.delete(saveSnapshot)
    return snapshotStore.addSnapshot()
  }, 300, { trailing: true })

  const addHistorySnapshot = () => {
    pending.add(saveSnapshot)
    saveSnapshot()
  }

  const flushHistorySnapshot = () => saveSnapshot.flush()
  const cancelHistorySnapshot = () => {
    pending.delete(saveSnapshot)
    saveSnapshot.cancel()
  }

  const flushHistorySnapshots = () => {
    if (!pending.size) return

    for (const save of pending) save.cancel()
    pending.clear()
    return snapshotStore.addSnapshot()
  }

  // 重做
  const redo = throttle(function() {
    snapshotStore.reDo()
  }, 100, { leading: true, trailing: false })

  // 撤销
  const undo = throttle(function() {
    snapshotStore.unDo()
  }, 100, { leading: true, trailing: false })

  return {
    addHistorySnapshot,
    flushHistorySnapshot,
    cancelHistorySnapshot,
    flushHistorySnapshots,
    redo,
    undo,
  }
}