/** 计划模式类型定义：独立模块，向后兼容主仓 AppData（缺省为 []） */

export type GoalColor = 'orange' | 'blue' | 'emerald' | 'violet' | 'rose' | 'amber'

export type PlanPrecision = 'exact' | 'flexible'

export type PlanSlot = 'anytime' | 'morning' | 'afternoon' | 'evening'

export interface LongTermGoal {
  id: string
  title: string
  color: GoalColor
  /** 开始日期 YYYY-MM-DD */
  startDate: string
  /** 可选目标截止日期 YYYY-MM-DD */
  targetDate?: string
  note?: string
  createdAt: number
  archived?: boolean
}

export interface PlanItem {
  id: string
  title: string
  /** 排程日期 YYYY-MM-DD */
  date: string
  /** exact = 精确到小时/分钟；flexible = 不精确弹性安排 */
  precision: PlanPrecision
  /** exact 模式下生效：HH:mm */
  startTime?: string
  /** exact 模式下生效：HH:mm（须晚于 startTime） */
  endTime?: string
  /** flexible 模式下生效 */
  slot?: PlanSlot
  /** 可选关联长期目标 id */
  goalId?: string
  note?: string
  completed: boolean
  completedAt?: number
  createdAt: number
}

export interface GoalColorTheme {
  id: GoalColor
  label: string
  dot: string
  bar: string
  softBg: string
  text: string
  border: string
  swatch: string
}

export const GOAL_COLOR_THEMES: Record<GoalColor, GoalColorTheme> = {
  orange: {
    id: 'orange',
    label: '暖橙',
    dot: 'bg-[#ff7a3d]',
    bar: 'bg-gradient-to-r from-[#ff9457] to-[#ff6b2c]',
    softBg: 'bg-orange-500/12 dark:bg-orange-400/16',
    text: 'text-orange-700 dark:text-orange-300',
    border: 'border-orange-500/25 dark:border-orange-400/28',
    swatch: '#ff7a3d',
  },
  blue: {
    id: 'blue',
    label: '晴蓝',
    dot: 'bg-[#3b82f6]',
    bar: 'bg-gradient-to-r from-[#60a5fa] to-[#2563eb]',
    softBg: 'bg-blue-500/12 dark:bg-blue-400/16',
    text: 'text-blue-700 dark:text-blue-300',
    border: 'border-blue-500/25 dark:border-blue-400/28',
    swatch: '#3b82f6',
  },
  emerald: {
    id: 'emerald',
    label: '松绿',
    dot: 'bg-[#10b981]',
    bar: 'bg-gradient-to-r from-[#34d399] to-[#059669]',
    softBg: 'bg-emerald-500/12 dark:bg-emerald-400/16',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/25 dark:border-emerald-400/28',
    swatch: '#10b981',
  },
  violet: {
    id: 'violet',
    label: '暮紫',
    dot: 'bg-[#8b5cf6]',
    bar: 'bg-gradient-to-r from-[#a78bfa] to-[#7c3aed]',
    softBg: 'bg-violet-500/12 dark:bg-violet-400/16',
    text: 'text-violet-700 dark:text-violet-300',
    border: 'border-violet-500/25 dark:border-violet-400/28',
    swatch: '#8b5cf6',
  },
  rose: {
    id: 'rose',
    label: '柔玫',
    dot: 'bg-[#f43f5e]',
    bar: 'bg-gradient-to-r from-[#fb7185] to-[#e11d48]',
    softBg: 'bg-rose-500/12 dark:bg-rose-400/16',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-500/25 dark:border-rose-400/28',
    swatch: '#f43f5e',
  },
  amber: {
    id: 'amber',
    label: '暖琥',
    dot: 'bg-[#f59e0b]',
    bar: 'bg-gradient-to-r from-[#fbbf24] to-[#d97706]',
    softBg: 'bg-amber-500/14 dark:bg-amber-400/18',
    text: 'text-amber-800 dark:text-amber-300',
    border: 'border-amber-500/28 dark:border-amber-400/30',
    swatch: '#f59e0b',
  },
}

export const GOAL_COLOR_LIST: GoalColor[] = ['orange', 'blue', 'emerald', 'violet', 'rose', 'amber']

export const PLAN_SLOT_META: Record<PlanSlot, { id: PlanSlot; label: string; hint: string; order: number }> = {
  morning: { id: 'morning', label: '上午', hint: '06:00-12:00', order: 0 },
  afternoon: { id: 'afternoon', label: '下午', hint: '12:00-18:00', order: 1 },
  evening: { id: 'evening', label: '晚上', hint: '18:00-23:00', order: 2 },
  anytime: { id: 'anytime', label: '全天随时', hint: '不卡时间，做好就行', order: 3 },
}

export const PLAN_SLOT_ORDER: PlanSlot[] = ['morning', 'afternoon', 'evening', 'anytime']

export interface PlanItemDraft {
  id?: string
  title: string
  date: string
  precision: PlanPrecision
  startTime?: string
  endTime?: string
  slot?: PlanSlot
  goalId?: string
  note?: string
}

export interface GoalDraft {
  id?: string
  title: string
  color: GoalColor
  startDate: string
  targetDate?: string
  note?: string
}

export interface BatchScheduleParams {
  goalId?: string
  titleTemplate: string
  startDate: string
  endDate: string
  /** 0=周日 .. 6=周六 */
  weekdays: number[]
  precision: PlanPrecision
  startTime?: string
  endTime?: string
  slot?: PlanSlot
  note?: string
  maxCount?: number
}

export interface BatchScheduleResult {
  created: PlanItem[]
  skippedDuplicates: number
  matchedDays: number
  error?: string
}

export interface PlanPageActions {
  savePlan: (draft: PlanItemDraft) => Promise<boolean>
  addPlansBatch: (items: PlanItem[]) => Promise<{ ok: boolean; added: number }>
  togglePlanCompleted: (id: string) => Promise<boolean>
  postponePlanToTomorrow: (id: string) => Promise<boolean>
  deletePlan: (id: string) => Promise<boolean>
  saveGoal: (draft: GoalDraft) => Promise<boolean>
  setGoalArchived: (id: string, archived: boolean) => Promise<boolean>
  deleteGoal: (id: string) => Promise<boolean>
}
