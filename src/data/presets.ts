import type { Repeat, TaskCategory } from './types'

/** 心情档位、默认标签、任务分类（含语义色系）、习惯灵感库、壁纸预设等静态配置 */

export interface MoodOption {
  emoji: string
  label: string
  score: number
  tint: string
}

/** 心情 5 档，score 用于趋势折线（分数越高越积极） */
export const MOOD_OPTIONS: MoodOption[] = [
  { emoji: '😊', label: '开心', score: 5, tint: '#F59E0B' },
  { emoji: '🙂', label: '不错', score: 4, tint: '#10B981' },
  { emoji: '😐', label: '一般', score: 3, tint: '#0EA5E9' },
  { emoji: '☹️', label: '低落', score: 2, tint: '#6366F1' },
  { emoji: '😣', label: '糟糕', score: 1, tint: '#F43F5E' },
]

export const DEFAULT_TAGS = ['开心', '平静', '满足', '期待', '充实', '治愈', '疲惫', '焦虑', '难过', '生气']

export interface CategoryMeta {
  id: TaskCategory
  label: string
  icon: string
  /** 语义主色（用于进度条、左侧竖线、勾选完成态） */
  hex: string
  darkHex: string
  /** Tailwind 类：浅底徽标 / 选中胶囊 / 勾选态 */
  badgeClass: string
  barStyle: string
  accentBg: string
  ringClass: string
}

export const TASK_CATEGORIES: CategoryMeta[] = [
  {
    id: 'health',
    label: '健康',
    icon: '🌿',
    hex: '#10B981',
    darkHex: '#34D399',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
    barStyle: 'linear-gradient(90deg, #34D399 0%, #10B981 100%)',
    accentBg: 'bg-emerald-500',
    ringClass: 'border-emerald-500/45 hover:border-emerald-500 dark:border-emerald-400/45 dark:hover:border-emerald-400',
  },
  {
    id: 'study',
    label: '学习',
    icon: '📚',
    hex: '#5856D6',
    darkHex: '#818CF8',
    badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300',
    barStyle: 'linear-gradient(90deg, #818CF8 0%, #5856D6 100%)',
    accentBg: 'bg-indigo-500',
    ringClass: 'border-indigo-500/45 hover:border-indigo-500 dark:border-indigo-400/45 dark:hover:border-indigo-400',
  },
  {
    id: 'work',
    label: '效率',
    icon: '⚡',
    hex: '#FF6B2C',
    darkHex: '#FB923C',
    badgeClass: 'bg-orange-500/12 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300',
    barStyle: 'linear-gradient(90deg, #FB923C 0%, #FF6B2C 100%)',
    accentBg: 'bg-orange-500',
    ringClass: 'border-orange-500/45 hover:border-orange-500 dark:border-orange-400/45 dark:hover:border-orange-400',
  },
  {
    id: 'life',
    label: '生活',
    icon: '🏠',
    hex: '#0EA5E9',
    darkHex: '#38BDF8',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
    barStyle: 'linear-gradient(90deg, #38BDF8 0%, #0EA5E9 100%)',
    accentBg: 'bg-sky-500',
    ringClass: 'border-sky-500/45 hover:border-sky-500 dark:border-sky-400/45 dark:hover:border-sky-400',
  },
  {
    id: 'mind',
    label: '身心',
    icon: '🧘',
    hex: '#AF52DE',
    darkHex: '#C084FC',
    badgeClass: 'bg-purple-500/12 text-purple-700 dark:bg-purple-400/15 dark:text-purple-300',
    barStyle: 'linear-gradient(90deg, #C084FC 0%, #AF52DE 100%)',
    accentBg: 'bg-purple-500',
    ringClass: 'border-purple-500/45 hover:border-purple-500 dark:border-purple-400/45 dark:hover:border-purple-400',
  },
]

export function getCategoryMeta(id?: TaskCategory): CategoryMeta {
  return TASK_CATEGORIES.find((c) => c.id === id) ?? TASK_CATEGORIES[3]
}

export interface HabitTemplate {
  title: string
  repeat: Repeat
  category: TaskCategory
  desc: string
  cue?: string
  weeklyTarget?: number
}

export const HABIT_TEMPLATES: HabitTemplate[] = [
  { title: '晨起喝一杯温水', repeat: 'daily', category: 'health', desc: '温和唤醒身体与新一天', cue: '起床后先倒一杯温水' },
  { title: '静心阅读 10 页书', repeat: 'daily', category: 'study', desc: '在文字里留一段安静时光', cue: '睡前把书放在枕边' },
  { title: '户外散步 20 分钟', repeat: 'daily', category: 'health', desc: '迎着微风走走，舒展视线' },
  { title: '静心冥想 5 分钟', repeat: 'daily', category: 'mind', desc: '放慢呼吸，把注意力带回当下' },
  { title: '23:00 前放下手机', repeat: 'daily', category: 'health', desc: '给夜晚留出温柔的入睡缓冲' },
  { title: '每周运动 3 次', repeat: 'weekly_target', weeklyTarget: 3, category: 'health', desc: '灵活安排，保持轻松节奏' },
  { title: '专注推进一件要事', repeat: 'weekdays', category: 'work', desc: '工作日开启一个专注时段' },
  { title: '随手整理桌面一角', repeat: 'once', category: 'life', desc: '桌面清爽了，心情也会跟着明朗' },
]

export const DIARY_WEATHERS = [
  { id: 'sunny', label: '☀️ 晴朗' },
  { id: 'cloudy', label: '⛅ 多云' },
  { id: 'breeze', label: '🍃 微风' },
  { id: 'rainy', label: '🌧️ 听雨' },
  { id: 'night', label: '🌙 星夜' },
]

export const DIARY_PROMPTS = [
  {
    label: '今日三件小确幸',
    template: '今天值得记下来的三件小确幸：\n1. \n2. \n3. \n\n此刻想对自己轻轻说一句：',
  },
  {
    label: '肯定今天的自己',
    template: '今天虽然平凡，但我认真做到了：\n\n最让我觉得踏实的一个瞬间：\n',
  },
  {
    label: '晚间思绪轻放',
    template: '今天在脑海里盘旋的事：\n\n今夜可以安心放下的事：\n\n明天最期待的一件小事：',
  },
  {
    label: '一句微复盘',
    template: '今天最值得延续的一个小动作：\n#复盘 ',
  },
]

export interface WallpaperPreset {
  id: string
  name: string
  css: string
  darkCss: string
  /** photo = 内置图片壁纸（public/wallpapers 下），选择器用缩略图而非纯色块 */
  kind?: 'gradient' | 'photo'
  /** photo 类型对应的缩略图地址 */
  thumb?: string
  /** 浅色模式下底色偏深（如星夜 / 暗夜插画），页面顶部标题自动切换为浅色字保证对比度 */
  isDarkWallpaper?: boolean
}

export const WALLPAPERS: WallpaperPreset[] = [
  {
    id: 'sunrise',
    name: '晨光',
    css: 'linear-gradient(165deg, #FBF8F4 0%, #F7EDE2 52%, #F3DEC8 100%)',
    darkCss: 'linear-gradient(165deg, #0A0B0F 0%, #15141B 52%, #1D1517 100%)',
  },
  {
    id: 'peach',
    name: '蜜桃',
    css: 'linear-gradient(165deg, #FDF6F6 0%, #FAE7E2 55%, #F6D5C9 100%)',
    darkCss: 'linear-gradient(165deg, #0B0B11 0%, #19131C 55%, #23151B 100%)',
  },
  {
    id: 'cream',
    name: '纸笺',
    css: 'linear-gradient(165deg, #F9F8F5 0%, #F3EFE6 55%, #EBE4D6 100%)',
    darkCss: 'linear-gradient(165deg, #0B0C10 0%, #15171D 60%, #1C1B1E 100%)',
  },
  {
    id: 'mint',
    name: '青瓷',
    css: 'linear-gradient(165deg, #F3F9F6 0%, #E1F1E9 55%, #CBE5D8 100%)',
    darkCss: 'linear-gradient(165deg, #080E10 0%, #0E1B1D 55%, #112321 100%)',
  },
  {
    id: 'bamboo',
    name: '松烟',
    css: 'linear-gradient(165deg, #F4F7F2 0%, #E4EEDF 52%, #CFE0C9 100%)',
    darkCss: 'linear-gradient(165deg, #090F0E 0%, #111D18 52%, #15241C 100%)',
  },
  {
    id: 'ocean',
    name: '海盐',
    css: 'linear-gradient(165deg, #F2F7FC 0%, #DFECF9 52%, #C9DDF4 100%)',
    darkCss: 'linear-gradient(165deg, #080C14 0%, #0E1826 52%, #132136 100%)',
  },
  {
    id: 'dusk',
    name: '暮蓝',
    css: 'linear-gradient(165deg, #F5F2FB 0%, #E9E2F6 52%, #F1DFDF 100%)',
    darkCss: 'linear-gradient(165deg, #0C0B16 0%, #171426 52%, #221726 100%)',
  },
  {
    id: 'night',
    name: '星夜',
    isDarkWallpaper: true,
    css: 'linear-gradient(165deg, #1E2844 0%, #273256 55%, #342B54 100%)',
    darkCss: 'linear-gradient(165deg, #060810 0%, #0E1324 55%, #18152B 100%)',
  },
  // ===== 内置图片壁纸 =====
  {
    id: 'photo-starwish',
    name: '星愿',
    kind: 'photo',
    thumb: 'wallpapers/starwish.webp',
    css: "linear-gradient(rgba(250,248,245,0.46), rgba(250,248,245,0.36)), url('wallpapers/starwish.webp')",
    darkCss: "linear-gradient(rgba(10,11,16,0.62), rgba(10,11,16,0.68)), url('wallpapers/starwish.webp')",
  },
  {
    id: 'photo-blossom',
    name: '花语',
    kind: 'photo',
    thumb: 'wallpapers/blossom.webp',
    css: "linear-gradient(rgba(250,248,245,0.42), rgba(250,248,245,0.32)), url('wallpapers/blossom.webp')",
    darkCss: "linear-gradient(rgba(10,11,16,0.60), rgba(10,11,16,0.66)), url('wallpapers/blossom.webp')",
  },
  {
    id: 'photo-lantern',
    name: '灯夜',
    kind: 'photo',
    isDarkWallpaper: true,
    thumb: 'wallpapers/lanternight.webp',
    css: "linear-gradient(rgba(12,14,22,0.38), rgba(12,14,22,0.32)), url('wallpapers/lanternight.webp')",
    darkCss: "linear-gradient(rgba(8,10,16,0.58), rgba(8,10,16,0.64)), url('wallpapers/lanternight.webp')",
  },
  {
    id: 'photo-neonpaws',
    name: '霓虹',
    kind: 'photo',
    isDarkWallpaper: true,
    thumb: 'wallpapers/neonpaws.webp',
    css: "linear-gradient(rgba(12,14,22,0.38), rgba(12,14,22,0.30)), url('wallpapers/neonpaws.webp')",
    darkCss: "linear-gradient(rgba(8,10,16,0.58), rgba(8,10,16,0.64)), url('wallpapers/neonpaws.webp')",
  },
]

/** 应用默认壁纸（选择器里标记为「默认」，供一键恢复） */
export const DEFAULT_WALLPAPER_ID = 'sunrise'

export function findPreset(id: string): WallpaperPreset | undefined {
  return WALLPAPERS.find((w) => w.id === id)
}

/** 便签配色（柔和苹果纸笺色系） */
export const NOTE_COLORS = [
  {
    id: 'amber',
    name: '暖杏',
    dot: '#F59E0B',
    card: 'bg-amber-50/95 border-amber-200/75 dark:bg-amber-950/35 dark:border-amber-700/40',
  },
  {
    id: 'rose',
    name: '樱粉',
    dot: '#F43F5E',
    card: 'bg-rose-50/95 border-rose-200/75 dark:bg-rose-950/35 dark:border-rose-700/40',
  },
  {
    id: 'sky',
    name: '晴空',
    dot: '#0EA5E9',
    card: 'bg-sky-50/95 border-sky-200/75 dark:bg-sky-950/35 dark:border-sky-700/40',
  },
  {
    id: 'lime',
    name: '新芽',
    dot: '#10B981',
    card: 'bg-emerald-50/95 border-emerald-200/75 dark:bg-emerald-950/35 dark:border-emerald-700/40',
  },
  {
    id: 'violet',
    name: '薰衣草',
    dot: '#8B5CF6',
    card: 'bg-violet-50/95 border-violet-200/75 dark:bg-violet-950/35 dark:border-violet-700/40',
  },
]

export function noteColorClass(id: string): string {
  return NOTE_COLORS.find((c) => c.id === id)?.card ?? NOTE_COLORS[0].card
}

export const REPEAT_LABELS: Record<Repeat, string> = {
  daily: '每日',
  weekdays: '指定日',
  weekly_target: '周目标',
  once: '单次',
}

export const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六']
