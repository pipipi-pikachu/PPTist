import { storeToRefs } from 'pinia'
import { nanoid } from 'nanoid'
import { useMainStore, useSlidesStore } from '@/store'
import modal from '@/utils/modal'
import useHistorySnapshot from '@/hooks/useHistorySnapshot'
import useSlideHandler from '@/hooks/useSlideHandler'

export default () => {
  const mainStore = useMainStore()
  const slidesStore = useSlidesStore()
  const { slides } = storeToRefs(slidesStore)

  const { addHistorySnapshot } = useHistorySnapshot()
  const { deleteSlide } = useSlideHandler()

  const createSection = () => {
    slidesStore.updateSlide({
      sectionTag: {
        id: nanoid(6),
      },
    })
    addHistorySnapshot()
  }

  const removeSection = (sectionId: string) => {
    if (!sectionId) return

    const slide = slides.value.find(slide => slide.sectionTag?.id === sectionId)!
    slidesStore.removeSlideProps({
      id: slide.id,
      propName: 'sectionTag',
    })
    addHistorySnapshot()
  }

  const removeAllSection = () => {
    const _slides = slides.value.map(slide => {
      if (slide.sectionTag) delete slide.sectionTag
      return slide
    })
    slidesStore.setSlides(_slides)
    addHistorySnapshot()
  }

  const removeSectionSlides = async (sectionId: string) => {
    let startIndex = 0
    if (sectionId) {
      startIndex = slides.value.findIndex(slide => slide.sectionTag?.id === sectionId)
      if (startIndex === -1) return
    }
    const ids: string[] = []
    
    for (let i = startIndex; i < slides.value.length; i++) {
      const slide = slides.value[i]
      if (i !== startIndex && slide.sectionTag) break

      ids.push(slide.id)
    }

    const section = slides.value[startIndex].sectionTag
    const name = section ? (section.title || '无标题节') : '默认节'
    const confirmed = await modal.confirm(`将删除「${name}」及其中的 ${ids.length} 张幻灯片。`, { title: '删除节和幻灯片' })
    if (!confirmed) return

    const existingIds = new Set(slides.value.map(slide => slide.id))
    if (!ids.every(id => existingIds.has(id))) return
    mainStore.setActiveElementIdList([])
    deleteSlide(ids)
  }

  const updateSectionTitle = (sectionId: string, title: string) => {
    if (!title) return

    if (sectionId === 'default') {
      slidesStore.updateSlide({
        sectionTag: {
          id: nanoid(6),
          title,
        },
      }, slides.value[0].id)
    }
    else {
      const slide = slides.value.find(slide => slide.sectionTag?.id === sectionId)
      if (!slide) return

      slidesStore.updateSlide({
        sectionTag: {
          ...slide.sectionTag!,
          title,
        },
      }, slide.id)
    }
    addHistorySnapshot()
  }

  return {
    createSection,
    removeSection,
    removeAllSection,
    removeSectionSlides,
    updateSectionTitle,
  }
}