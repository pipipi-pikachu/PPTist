import { type Ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useMainStore, useSlidesStore } from '@/store'
import type { PPTImageElement } from '@/types/slides'
import { getImageDataURL, getImageSize } from '@/utils/image'
import useHistorySnapshot from '@/hooks/useHistorySnapshot'

type ReplaceMode = 'fitHeight' | 'keepFrame'

export default () => {
  const mainStore = useMainStore()
  const slidesStore = useSlidesStore()
  const { handleElement, handleElementId } = storeToRefs(mainStore)
  const { slides, currentSlide } = storeToRefs(slidesStore)

  const handleImageElement = handleElement as Ref<PPTImageElement>

  const { addHistorySnapshot } = useHistorySnapshot()

  const replaceImage = async (files: FileList, mode: ReplaceMode = 'fitHeight') => {
    const file = files[0]
    const target = handleImageElement.value
    const id = handleElementId.value
    if (!file || target?.type !== 'image' || !id) return
    const slideId = currentSlide.value.id

    const src = await getImageDataURL(file)
    const { width, height } = await getImageSize(src)
    const slide = slides.value.find(item => item.id === slideId)
    const image = slide?.elements.find(item => item.id === id)
    if (image?.type !== 'image' || width <= 0 || height <= 0) return

    let props: Partial<PPTImageElement>
    if (mode === 'keepFrame') {
      if (image.width <= 0 || image.height <= 0) return
      // 用新图等比铺满当前可见框，超出的部分在两侧对称裁去。
      const frameRatio = image.width / image.height
      const imageRatio = width / height
      const x = 50 * (1 - Math.min(1, frameRatio / imageRatio))
      const y = 50 * (1 - Math.min(1, imageRatio / frameRatio))
      props = {
        src,
        clip: {
          shape: image.clip?.shape || 'rect',
          range: [[x, y], [100 - x, 100 - y]],
        }
      }
    }
    else {
      const w = width * (image.height / height)
      props = {
        src,
        width: w,
        left: image.left + (image.width - w) / 2,
      }
      if (image.clip && image.clip.shape !== 'rect') {
        props.clip = {
          ...image.clip,
          range: [[0, 0], [100, 100]],
        }
      }
      else slidesStore.removeElementProps({ id, slideId, propName: 'clip' })
    }

    slidesStore.updateElement({ id, slideId, props })
    addHistorySnapshot()
  }

  return {
    replaceImage,
  }
}
