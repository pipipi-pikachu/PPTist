export const MIN_FONT_SIZE = 8

// 16px 是分界档：向下 1px、向上 2px，从两侧接近时不跨过它。
const FONT_SIZE_STEP_THRESHOLD = 16
export const stepFontSize = (current: number, increase: boolean) => {
  if (current < MIN_FONT_SIZE) return MIN_FONT_SIZE
  if (increase) {
    if (current < FONT_SIZE_STEP_THRESHOLD) return Math.min(current + 1, FONT_SIZE_STEP_THRESHOLD)
    return current + 2
  }
  if (current > FONT_SIZE_STEP_THRESHOLD) return Math.max(current - 2, FONT_SIZE_STEP_THRESHOLD)
  return Math.max(current - 1, MIN_FONT_SIZE)
}

const fontSizes = [
  MIN_FONT_SIZE, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32,
  36, 40, 44, 48, 54, 60, 66, 72, 76, 80, 88, 96, 104, 112, 120,
]
const fontSizeOption = (size: number) => ({ label: `${size}px`, value: `${size}px` })
export const FONT_SIZE_OPTIONS = fontSizes.map(fontSizeOption)
export const TABLE_FONT_SIZE_OPTIONS = fontSizes.filter(size => size <= 32).map(fontSizeOption)

export const FONTS = [
  { label: '默认字体', value: '' },
  { label: '思源黑体', value: 'SourceHanSans' },
  { label: '思源宋体', value: 'SourceHanSerif' },
  { label: '文鼎PL楷体', value: 'WenDingPLKaiTi' },
  { label: '文鼎PL宋体', value: 'WenDingPLSongTi' },
  { label: '朱雀仿宋', value: 'ZhuQueFangSong' },
  { label: '霞鹜文楷', value: 'LXGWWenKai' },
  { label: '霞鹜新致宋', value: 'LXGWNeoZhiSong' },
  { label: '霞鹜新晰黑', value: 'LXGWNeoXiHei' },
  { label: '阿里巴巴普惠体', value: 'AlibabaPuHuiTi' },
  { label: '得意黑', value: 'DeYiHei' },
  { label: 'MiSans', value: 'MiSans' },
  { label: 'Source Serif 4', value: 'SourceSerif4' },
  { label: 'JetBrains Mono', value: 'JetBrainsMono' },
  { label: 'Literata', value: 'Literata' },
  { label: 'Inter', value: 'Inter' },
  { label: 'Roboto', value: 'Roboto' },
  { label: 'Open Sans', value: 'OpenSans' },
  { label: 'Montserrat', value: 'Montserrat' },
  { label: 'Source Sans Pro', value: 'SourceSansPro' },
  { label: 'Merriweather', value: 'Merriweather' },
  { label: 'Lato', value: 'Lato' },
]