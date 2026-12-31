import { addDays, dateStr, isValidDateKey, todayStr, weekdayCN } from '../../lib/date'
import { uid } from '../../lib/uid'
import {
  GOAL_COLOR_LIST,
  PLAN_SLOT_META,
  PLAN_SLOT_ORDER,
  type BatchScheduleParams,
  type BatchScheduleResult,
  type GoalColor,
  type LongTermGoal,
  type PlanItem,
  type PlanSlot,
} from './types'

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/
const MS_PER_DAY = 86_400_000
const DEFAULT_MAX_BATCH_DAYS = 90

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function asTimeMs(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function parseLocalMidnight(ds: string): number | null {
  if (!isValidDateKey(ds)) return null
  const [y, m, d] = ds.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function isGoalColor(value: unknown): value is GoalColor {
  return typeof value === 'string' && GOAL_COLOR_LIST.includes(value as GoalColor)
}

export function isPlanSlot(value: unknown): value is PlanSlot {
  return typeof value === 'string' && PLAN_SLOT_ORDER.includes(value as PlanSlot)
}

export function isValidTimeKey(value: unknown): value is string {
  return typeof value === 'string' && TIME_RE.test(value)
}

export function timeToMinutes(time: string): number | null {
  const match = TIME_RE.exec(time)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)))
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0')
  const mm = String(clamped % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

export function formatDurationLabel(startTime?: string, endTime?: string): string {
  if (!startTime || !endTime) return ''
  const s = timeToMinutes(startTime)
  const e = timeToMinutes(endTime)
  if (s === null || e === null || e <= s) return ''
  const diff = e - s
  const h = Math.floor(diff / 60)
  const m = diff % 60
  if (h > 0 && m > 0) return `${h}小时${m}分`
  if (h > 0) return `${h}小时`
  return `${m}分钟`
}

/** 计算两个 YYYY-MM-DD 之间的日历天数差 (to - from)，规避夏令时偏移 */
export function diffDays(fromDs: string, toDs: string): number {
  const a = parseLocalMidnight(fromDs)
  const b = parseLocalMidnight(toDs)
  if (a === null || b === null) return 0
  return Math.round((b - a) / MS_PER_DAY)
}

export function getDayOfWeek(ds: string): number {
  if (!isValidDateKey(ds)) return -1
  const [y, m, d] = ds.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

export function getDayNumber(ds: string): number {
  if (!isValidDateKey(ds)) return 0
  return Number(ds.slice(8, 10))
}

export function getMonthTitleCN(ds: string): string {
  if (!isValidDateKey(ds)) return ''
  const y = Number(ds.slice(0, 4))
  const m = Number(ds.slice(5, 7))
  return `${y}年${m}月`
}

export function getMonthDayLabel(ds: string): string {
  if (!isValidDateKey(ds)) return ''
  return `${Number(ds.slice(5, 7))}/${Number(ds.slice(8, 10))}`
}

export function formatRelativeDayLabel(ds: string, today = todayStr()): string {
  const d = diffDays(today, ds)
  if (d === 0) return '今天'
  if (d === 1) return '明天'
  if (d === 2) return '后天'
  if (d === -1) return '昨天'
  if (d === -2) return '前天'
  if (d > 2) return `${d}天后`
  return `${Math.abs(d)}天前`
}

/** 返回 anchorDate 所在周的 7 天 YYYY-MM-DD 数组（默认周一至周日） */
export function getWeekDays(anchorDate: string, weekStartsOnMonday = true): string[] {
  if (!isValidDateKey(anchorDate)) return []
  const dow = getDayOfWeek(anchorDate)
  const offset = weekStartsOnMonday ? (dow + 6) % 7 : dow
  return Array.from({ length: 7 }, (_, i) => addDays(anchorDate, -offset + i))
}

export interface CalendarCell {
  date: string
  day: number
  inMonth: boolean
  isWeekend: boolean
}

/** 生成月历矩阵（周一至周日 7 列，5 行或 6 行完整矩形） */
export function getMonthCalendarGrid(year: number, monthIndex0: number): CalendarCell[] {
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex0)) return []
  const first = new Date(year, monthIndex0, 1)
  if (Number.isNaN(first.getTime())) return []
  const firstDs = dateStr(first)
  const startDow = first.getDay()
  const leadDays = (startDow + 6) % 7
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate()
  const totalSlots = Math.ceil((leadDays + daysInMonth) / 7) * 7
  const cells: CalendarCell[] = []
  for (let i = 0; i < totalSlots; i++) {
    const ds = addDays(firstDs, i - leadDays)
    const dow = getDayOfWeek(ds)
    const inMonth = i >= leadDays && i < leadDays + daysInMonth
    cells.push({
      date: ds,
      day: getDayNumber(ds),
      inMonth,
      isWeekend: dow === 0 || dow === 6,
    })
  }
  return cells
}

/** 切换月份，自动夹紧月末日期（如 1 月 31 日 -> 2 月 28/29 日） */
export function shiftMonth(anchorDate: string, deltaMonths: number): string {
  if (!isValidDateKey(anchorDate) || !Number.isFinite(deltaMonths)) return anchorDate
  const [y, m, d] = anchorDate.split('-').map(Number)
  const target = new Date(y, m - 1 + Math.trunc(deltaMonths), 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d, lastDay))
  return dateStr(target)
}

export function getNextNDays(startDate: string, n: number): string[] {
  if (!isValidDateKey(startDate)) return []
  const count = Math.max(0, Math.floor(n))
  return Array.from({ length: count }, (_, i) => addDays(startDate, i))
}

/** 清洗长期目标集合（供 storage normalizeData 复用） */
export function normalizeLongGoals(raw: unknown, now = Date.now()): LongTermGoal[] {
  if (!Array.isArray(raw)) return []
  const seenIds = new Set<string>()
  const out: LongTermGoal[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const title = asText(item.title, 40).trim()
    if (!title) continue
    const id = asText(item.id, 100).trim() || uid()
    if (seenIds.has(id)) continue
    const startDate = isValidDateKey(item.startDate) ? item.startDate : todayStr()
    const rawTarget = isValidDateKey(item.targetDate) ? item.targetDate : undefined
    const targetDate = rawTarget && diffDays(startDate, rawTarget) >= 0 ? rawTarget : undefined
    const color: GoalColor = isGoalColor(item.color) ? item.color : 'orange'
    const note = asText(item.note, 240).trim() || undefined
    seenIds.add(id)
    out.push({
      id,
      title,
      color,
      startDate,
      ...(targetDate ? { targetDate } : {}),
      ...(note ? { note } : {}),
      createdAt: asTimeMs(item.createdAt, now),
      archived: item.archived === true,
    })
  }
  return out
}

/** 清洗单日/未来计划集合，清理孤儿 goalId 并校正时间精度一致性 */
export function normalizePlans(raw: unknown, validGoalIds: Set<string>, now = Date.now()): PlanItem[] {
  if (!Array.isArray(raw)) return []
  const seenIds = new Set<string>()
  const out: PlanItem[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const title = asText(item.title, 60).trim()
    if (!title || !isValidDateKey(item.date)) continue
    const id = asText(item.id, 100).trim() || uid()
    if (seenIds.has(id)) continue
    seenIds.add(id)

    const rawPrecision = item.precision === 'exact' ? 'exact' : 'flexible'
    let precision: PlanItem['precision'] = rawPrecision
    let startTime: string | undefined
    let endTime: string | undefined
    let slot: PlanSlot | undefined

    if (rawPrecision === 'exact' && isValidTimeKey(item.startTime)) {
      startTime = item.startTime
      const sMin = timeToMinutes(startTime)!
      if (isValidTimeKey(item.endTime)) {
        const eMin = timeToMinutes(item.endTime)!
        if (eMin > sMin) endTime = item.endTime
      }
      if (!endTime) {
        // 默认补齐 60 分钟（不超过 23:59），避免畸形区间
        endTime = minutesToTime(Math.min(23 * 60 + 59, Math.max(sMin + 15, sMin + 60)))
        if (timeToMinutes(endTime)! <= sMin) {
          precision = 'flexible'
          startTime = undefined
          endTime = undefined
          slot = 'evening'
        }
      }
    } else {
      precision = 'flexible'
      slot = isPlanSlot(item.slot) ? item.slot : 'anytime'
    }

    const rawGoalId = asText(item.goalId, 100).trim()
    const goalId = rawGoalId && validGoalIds.has(rawGoalId) ? rawGoalId : undefined
    const note = asText(item.note, 300).trim() || undefined
    const completed = item.completed === true
    const completedAt = completed ? asTimeMs(item.completedAt, now) : undefined

    out.push({
      id,
      title,
      date: item.date,
      precision,
      ...(precision === 'exact' && startTime ? { startTime } : {}),
      ...(precision === 'exact' && endTime ? { endTime } : {}),
      ...(precision === 'flexible' && slot ? { slot } : {}),
      ...(goalId ? { goalId } : {}),
      ...(note ? { note } : {}),
      completed,
      ...(completedAt ? { completedAt } : {}),
      createdAt: asTimeMs(item.createdAt, now),
    })
  }
  return out
}

/** 备份导入前预检 plans / longGoals 脏日期与非法时间戳 */
export function validatePlanBackupCollections(payload: Record<string, unknown>): void {
  const hasField = (key: string) =>
    Object.prototype.hasOwnProperty.call(payload, key) && payload[key] !== undefined

  if (hasField('longGoals') && !Array.isArray(payload.longGoals)) {
    throw new Error('备份中的长期目标格式异常，已取消导入')
  }
  if (hasField('plans') && !Array.isArray(payload.plans)) {
    throw new Error('备份中的计划记录格式异常，已取消导入')
  }

  if (Array.isArray(payload.longGoals)) {
    for (const item of payload.longGoals) {
      if (!isRecord(item)) continue
      if (item.startDate !== undefined && !isValidDateKey(item.startDate)) {
        throw new Error('备份中的长期目标含有无法识别的开始日期，为保护现有记录已取消导入')
      }
      if (item.targetDate !== undefined && !isValidDateKey(item.targetDate)) {
        throw new Error('备份中的长期目标含有无法识别的截止日期，为保护现有记录已取消导入')
      }
      if (item.createdAt !== undefined && (typeof item.createdAt !== 'number' || !Number.isFinite(item.createdAt) || item.createdAt <= 0)) {
        throw new Error('备份中的长期目标含有异常时间戳，已取消导入')
      }
    }
  }

  if (Array.isArray(payload.plans)) {
    for (const item of payload.plans) {
      if (!isRecord(item)) continue
      if (!isValidDateKey(item.date)) {
        throw new Error('备份中的计划含有无法识别的日期格式（需为 YYYY-MM-DD），为保护现有记录已取消导入')
      }
      if (item.createdAt !== undefined && (typeof item.createdAt !== 'number' || !Number.isFinite(item.createdAt) || item.createdAt <= 0)) {
        throw new Error('备份中的计划含有异常时间戳，已取消导入')
      }
      if (item.completedAt !== undefined && (typeof item.completedAt !== 'number' || !Number.isFinite(item.completedAt) || item.completedAt <= 0)) {
        throw new Error('备份中的计划含有异常完成时间戳，已取消导入')
      }
    }
  }
}

/** 精确时间重叠检测：相邻边界（如 09:00-10:00 与 10:00-11:00）不视为重叠 */
export function detectTimeOverlaps(items: PlanItem[], opts?: { ignoreCompleted?: boolean }): Set<string> {
  const ignoreCompleted = opts?.ignoreCompleted === true
  const intervals: { id: string; start: number; end: number }[] = []
  for (const item of items) {
    if (item.precision !== 'exact' || !item.startTime) continue
    if (ignoreCompleted && item.completed) continue
    const start = timeToMinutes(item.startTime)
    const rawEnd = item.endTime ? timeToMinutes(item.endTime) : null
    if (start === null) continue
    const end = rawEnd !== null && rawEnd > start ? rawEnd : Math.min(24 * 60, start + 60)
    intervals.push({ id: item.id, start, end })
  }
  const overlapping = new Set<string>()
  for (let i = 0; i < intervals.length; i++) {
    for (let j = i + 1; j < intervals.length; j++) {
      const a = intervals[i]
      const b = intervals[j]
      if (a.start < b.end && b.start < a.end) {
        overlapping.add(a.id)
        overlapping.add(b.id)
      }
    }
  }
  return overlapping
}

export interface DayPlanGroups {
  flexible: PlanItem[]
  exact: PlanItem[]
  overlappingIds: Set<string>
}

/** 将某日计划拆分为「弹性安排」与「精确时间轴」并按温柔清晰的顺序排列 */
export function groupDayPlans(plans: PlanItem[], date: string, goalIdFilter?: string | null): DayPlanGroups {
  const dayItems = plans.filter(
    (p) => p.date === date && (!goalIdFilter || p.goalId === goalIdFilter),
  )

  const flexible = dayItems
    .filter((p) => p.precision !== 'exact')
    .sort((a, b) => {
      const slotDiff =
        PLAN_SLOT_META[a.slot ?? 'anytime'].order - PLAN_SLOT_META[b.slot ?? 'anytime'].order
      if (slotDiff !== 0) return slotDiff
      if (a.completed !== b.completed) return a.completed ? 1 : -1
      return a.createdAt - b.createdAt
    })

  const exact = dayItems
    .filter((p) => p.precision === 'exact')
    .sort((a, b) => {
      const sA = a.startTime ? (timeToMinutes(a.startTime) ?? 0) : 0
      const sB = b.startTime ? (timeToMinutes(b.startTime) ?? 0) : 0
      if (sA !== sB) return sA - sB
      const eA = a.endTime ? (timeToMinutes(a.endTime) ?? sA + 60) : sA + 60
      const eB = b.endTime ? (timeToMinutes(b.endTime) ?? sB + 60) : sB + 60
      if (eA !== eB) return eA - eB
      return a.createdAt - b.createdAt
    })

  return {
    flexible,
    exact,
    overlappingIds: detectTimeOverlaps(exact),
  }
}

export interface DayPlanSummary {
  date: string
  total: number
  completed: number
  pending: number
  exactCount: number
  flexibleCount: number
  goalIds: string[]
  hasPlans: boolean
  allDone: boolean
}

export function getDayPlanSummary(plans: PlanItem[], date: string, goalIdFilter?: string | null): DayPlanSummary {
  const items = plans.filter((p) => p.date === date && (!goalIdFilter || p.goalId === goalIdFilter))
  const completed = items.filter((p) => p.completed).length
  const exactCount = items.filter((p) => p.precision === 'exact').length
  const goalIds: string[] = []
  for (const item of items) {
    if (item.goalId && !goalIds.includes(item.goalId)) goalIds.push(item.goalId)
  }
  return {
    date,
    total: items.length,
    completed,
    pending: items.length - completed,
    exactCount,
    flexibleCount: items.length - exactCount,
    goalIds,
    hasPlans: items.length > 0,
    allDone: items.length > 0 && completed === items.length,
  }
}

export interface FutureDayOverview {
  date: string
  relativeLabel: string
  weekday: string
  summary: DayPlanSummary
  previewItems: PlanItem[]
}

export function getFutureDaysOverview(
  plans: PlanItem[],
  startDate: string,
  days = 7,
  goalIdFilter?: string | null,
): FutureDayOverview[] {
  return getNextNDays(startDate, days).map((date) => {
    const groups = groupDayPlans(plans, date, goalIdFilter)
    const combined = [...groups.exact, ...groups.flexible]
    return {
      date,
      relativeLabel: formatRelativeDayLabel(date, startDate),
      weekday: `周${weekdayCN(date)}`,
      summary: getDayPlanSummary(plans, date, goalIdFilter),
      previewItems: combined.slice(0, 4),
    }
  })
}

/** 顺延到次日（保留标题、时段与目标关联，状态重置为待完成） */
export function postponePlanToNextDay(item: PlanItem, baseDate?: string): PlanItem {
  const nextDate = addDays(baseDate && isValidDateKey(baseDate) ? baseDate : item.date, 1)
  const { completedAt: _dropped, ...rest } = item
  return {
    ...rest,
    date: nextDate,
    completed: false,
  }
}

/** 去重签名：同日 + 同标题（忽略首尾空白与大小写）+ 同精度 + 同时间/弹性时段 */
function planSignature(candidate: {
  date: string
  title: string
  precision: PlanItem['precision']
  startTime?: string
  endTime?: string
  slot?: PlanSlot
}): string {
  const titleKey = candidate.title.trim().toLowerCase()
  if (candidate.precision === 'exact') {
    return `${candidate.date}|${titleKey}|exact|${candidate.startTime ?? ''}|${candidate.endTime ?? ''}`
  }
  return `${candidate.date}|${titleKey}|flexible|${candidate.slot ?? 'anytime'}`
}

export function hasDuplicatePlan(
  existing: PlanItem[],
  candidate: {
    date: string
    title: string
    precision: PlanItem['precision']
    startTime?: string
    endTime?: string
    slot?: PlanSlot
  },
): boolean {
  const sig = planSignature(candidate)
  return existing.some((item) => planSignature(item) === sig)
}

export interface GoalProgress {
  goalId: string
  total: number
  completed: number
  pending: number
  futureCount: number
  percent: number
  daysRemaining: number | null
  isOverdue: boolean
  items: PlanItem[]
}

export function getGoalProgress(goal: LongTermGoal, plans: PlanItem[], today = todayStr()): GoalProgress {
  const items = plans
    .filter((p) => p.goalId === goal.id)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      if (a.precision !== b.precision) return a.precision === 'exact' ? -1 : 1
      if (a.precision === 'exact' && b.precision === 'exact') {
        return (timeToMinutes(a.startTime ?? '00:00') ?? 0) - (timeToMinutes(b.startTime ?? '00:00') ?? 0)
      }
      return PLAN_SLOT_META[a.slot ?? 'anytime'].order - PLAN_SLOT_META[b.slot ?? 'anytime'].order
    })
  const completed = items.filter((p) => p.completed).length
  const futureCount = items.filter((p) => diffDays(today, p.date) >= 0 && !p.completed).length
  const daysRemaining = goal.targetDate ? diffDays(today, goal.targetDate) : null
  return {
    goalId: goal.id,
    total: items.length,
    completed,
    pending: items.length - completed,
    futureCount,
    percent: items.length > 0 ? Math.round((completed / items.length) * 100) : 0,
    daysRemaining,
    isOverdue: daysRemaining !== null && daysRemaining < 0 && !goal.archived,
    items,
  }
}

/** 渲染批量排程标题模板：支持 {n} (序号 1..k)、{day} (周X)、{date} (M月D日) */
export function formatBatchTitle(template: string, index1: number, ds: string): string {
  const trimmed = template.trim()
  if (!trimmed) return ''
  const month = Number(ds.slice(5, 7))
  const day = Number(ds.slice(8, 10))
  return trimmed
    .replace(/\{n\}/g, String(index1))
    .replace(/\{day\}/g, `周${weekdayCN(ds)}`)
    .replace(/\{date\}/g, `${month}月${day}日`)
    .slice(0, 60)
}

/** 长期任务一键批量排程生成器（含星期过滤、时间校验与同日防重） */
export function generateBatchPlans(
  params: BatchScheduleParams,
  existingPlans: PlanItem[],
  now = Date.now(),
): BatchScheduleResult {
  const rawTitle = params.titleTemplate.trim()
  if (!rawTitle) {
    return { created: [], skippedDuplicates: 0, matchedDays: 0, error: '请先填写每步的安排标题' }
  }
  if (!isValidDateKey(params.startDate) || !isValidDateKey(params.endDate)) {
    return { created: [], skippedDuplicates: 0, matchedDays: 0, error: '请选择有效的开始与结束日期' }
  }
  const spanDays = diffDays(params.startDate, params.endDate)
  if (spanDays < 0) {
    return { created: [], skippedDuplicates: 0, matchedDays: 0, error: '结束日期不能早于开始日期' }
  }
  const maxDays = Math.min(DEFAULT_MAX_BATCH_DAYS, Math.max(1, params.maxCount ?? DEFAULT_MAX_BATCH_DAYS))
  if (spanDays + 1 > maxDays) {
    return {
      created: [],
      skippedDuplicates: 0,
      matchedDays: 0,
      error: `单次最多连续铺排 ${maxDays} 天，建议先排近期这一段更轻松`,
    }
  }

  const weekdaySet = new Set(params.weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  if (weekdaySet.size === 0) {
    return { created: [], skippedDuplicates: 0, matchedDays: 0, error: '请至少选择一天星期' }
  }

  let startTime: string | undefined
  let endTime: string | undefined
  let slot: PlanSlot | undefined
  if (params.precision === 'exact') {
    if (!isValidTimeKey(params.startTime) || !isValidTimeKey(params.endTime)) {
      return { created: [], skippedDuplicates: 0, matchedDays: 0, error: '请设置有效的开始与结束时间' }
    }
    const sMin = timeToMinutes(params.startTime)!
    const eMin = timeToMinutes(params.endTime)!
    if (eMin <= sMin) {
      return { created: [], skippedDuplicates: 0, matchedDays: 0, error: '结束时间需要晚于开始时间' }
    }
    startTime = params.startTime
    endTime = params.endTime
  } else {
    slot = isPlanSlot(params.slot) ? params.slot : 'anytime'
  }

  const existingSigs = new Set(existingPlans.map((p) => planSignature(p)))
  const created: PlanItem[] = []
  let skippedDuplicates = 0
  let matchedDays = 0
  const cleanNote = params.note?.trim().slice(0, 300) || undefined

  for (let i = 0; i <= spanDays; i++) {
    const ds = addDays(params.startDate, i)
    const dow = getDayOfWeek(ds)
    if (!weekdaySet.has(dow)) continue
    matchedDays++
    const title = formatBatchTitle(rawTitle, matchedDays, ds)
    const candidateBase = {
      date: ds,
      title,
      precision: params.precision,
      ...(params.precision === 'exact' ? { startTime, endTime } : { slot }),
    }
    const sig = planSignature(candidateBase)
    if (existingSigs.has(sig)) {
      skippedDuplicates++
      continue
    }
    existingSigs.add(sig)
    created.push({
      id: uid(),
      ...candidateBase,
      ...(params.goalId ? { goalId: params.goalId } : {}),
      ...(cleanNote ? { note: cleanNote } : {}),
      completed: false,
      createdAt: now + i,
    })
  }

  return { created, skippedDuplicates, matchedDays }
}
