import type { GoalColor, LongTermGoal, PlanItem, PlanPrecision, PlanSlot } from '../features/plan/types'
export type { GoalColor, LongTermGoal, PlanItem, PlanPrecision, PlanSlot }

/** 全局数据模型：所有集合统一存放在 AppData 中，由 storage 模块整体读写 */

export type Repeat = 'daily' | 'once' | 'weekdays' | 'weekly_target'

export type TaskCategory = 'health' | 'study' | 'work' | 'life' | 'mind'

export type CheckInStatus = 'done' | 'skipped'

export type FocusMode = 'pomodoro' | 'flowtime'

export interface Task {
  id: string
  title: string
  repeat: Repeat
  category?: TaskCategory
  /** repeat === 'weekdays' 时生效：0=周日 .. 6=周六 */
  weekdays?: number[]
  /** repeat === 'weekly_target' 时生效：每周目标次数 (1~7) */
  weeklyTarget?: number
  /** 可选触发提示 / 微步骤（Atomic Habits 提示） */
  cue?: string
  createdAt: number
  archived: boolean
}

export interface CheckIn {
  id: string
  taskId: string
  /** 本地日期，格式 YYYY-MM-DD */
  date: string
  completedAt: number
  /** done（默认/缺省）或 skipped（今日休整，保留连胜与习惯强度） */
  status?: CheckInStatus
  /** 可选单次打卡微备注 */
  note?: string
}

export interface MoodLog {
  id: string
  date: string
  /** emoji 字符，如 😊 */
  emoji: string
  /** 1~5 分，对应 😣☹️😐🙂😊 */
  score: number
  tags: string[]
  text: string
  createdAt: number
  relatedTaskId?: string
}

export interface Badge {
  id: string
  unlockedAt: number
}

/** 日记：一段按日期组织的自由文字，支持天气、心情与 #标签 */
export interface DiaryEntry {
  id: string
  /** YYYY-MM-DD，可补记历史 */
  date: string
  text: string
  weather?: string
  mood?: string
  tags?: string[]
  createdAt: number
  updatedAt: number
}

/** 便签：随手记的小卡片，支持置顶与 #标签 */
export interface Note {
  id: string
  text: string
  /** 便签配色 id，见 NOTE_COLORS */
  color: string
  pinned?: boolean
  tags?: string[]
  createdAt: number
  updatedAt: number
}

/** 专注记录（支持番茄钟与心流正向计时） */
export interface FocusSession {
  id: string
  taskId?: string
  taskTitle?: string
  /** 本地日期 YYYY-MM-DD */
  date: string
  /** 专注分钟数 */
  minutes: number
  completedAt: number
  mode?: FocusMode
  category?: TaskCategory
  reflection?: string
}

/** 壁纸：preset 为预设渐变/插画 id；image 为 IndexedDB 引用 (`idb://wallpaper`) 或兼容旧版 dataURL */
export interface Wallpaper {
  type: 'preset' | 'image'
  value: string
  /** 图片壁纸的不透明度 0.3-1，缺省 1（完全实色）；纯 CSS 实现，不重编码图片 */
  opacity?: number
}

/** 预设桌面图标 id（对应 Android activity-alias） */
export type AppIconPreset = 'default' | 'sunrise' | 'aurora' | 'moonlight'

/** 外观主题：auto 跟随系统 */
export type ThemeMode = 'auto' | 'light' | 'dark'

export interface AppSettings {
  wallpaper: Wallpaper
  /** 用户自定义的心情标签（在默认标签之外累积） */
  customTags: string[]
  /** 预设桌面图标 id（default / sunrise / aurora / moonlight） */
  appIconPreset?: AppIconPreset
  /** 自定义 App 图标/头像（dataURL，裁切后的方形图），支持导出 PNG 与创建桌面快捷方式 */
  customIcon?: string
  /** 外观主题 */
  theme: ThemeMode
  /** 卡片不透明度 0.3-1（1 = 完全实色，调低更通透） */
  cardAlpha?: number
  /** 是否在今日任务卡展示 5 天迷你打卡点阵 */
  showFiveDayStrip?: boolean
  /** 每日打卡提醒 */
  reminder: { enabled: boolean; time: string }
}

export interface AppData {
  version: number
  tasks: Task[]
  checkIns: CheckIn[]
  moodLogs: MoodLog[]
  badges: Badge[]
  diaries: DiaryEntry[]
  notes: Note[]
  focusSessions?: FocusSession[]
  /** 每日饮水杯数记录：key 为 YYYY-MM-DD，value 为杯数 (0~12) */
  waterLogs?: Record<string, number>
  /** 计划模式：未来日历排程（精确小时 / 弹性时段） */
  plans?: PlanItem[]
  /** 计划模式：长期目标 */
  longGoals?: LongTermGoal[]
  settings: AppSettings
}
