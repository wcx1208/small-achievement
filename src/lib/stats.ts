import type { AppData, CheckIn, DiaryEntry, FocusSession, MoodLog, Task, TaskCategory } from '../data/types'
import { TASK_CATEGORIES } from '../data/presets'
import { addDays, dateStr, isValidDateKey, lastNDays, todayStr, weekdayCN } from './date'

/** 全局饮水上限（与 types.ts、storage、TodayPage 严格对齐） */
export const MAX_WATER_CUPS = 12

/** 纯统计函数：连胜、习惯强度、今日/指定日状态、时段分布、情绪关联、日快照 */

export function isDoneCheckIn(c: CheckIn): boolean {
  return c.status !== 'skipped'
}

export function isSkippedCheckIn(c: CheckIn): boolean {
  return c.status === 'skipped'
}

function dayOfWeek(ds: string): number {
  const [y, m, d] = ds.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

/** 获取包含 targetDate 的自然周（周一~周日）起止键 */
function isoWeekRange(targetDate: string): { start: string; end: string } {
  const dow = dayOfWeek(targetDate)
  const offsetFromMon = (dow + 6) % 7
  const start = addDays(targetDate, -offsetFromMon)
  const end = addDays(start, 6)
  return { start, end }
}

/** 某任务在 targetDate 所在自然周内已完成的次数（仅统计 done） */
export function getTaskWeeklyDoneCount(taskId: string, checkIns: CheckIn[], targetDate = todayStr()): number {
  if (!isValidDateKey(targetDate)) return 0
  const { start, end } = isoWeekRange(targetDate)
  let count = 0
  for (const c of checkIns) {
    if (c.taskId === taskId && isDoneCheckIn(c) && c.date >= start && c.date <= end) count++
  }
  return count
}

/** 判断某任务在 targetDate 是否属于应执行日程（不含已完成判断） */
export function isTaskScheduledOn(task: Task, targetDate: string): boolean {
  if (task.repeat === 'daily') return true
  if (task.repeat === 'weekdays') {
    const days = task.weekdays && task.weekdays.length > 0 ? task.weekdays : [1, 2, 3, 4, 5]
    return days.includes(dayOfWeek(targetDate))
  }
  if (task.repeat === 'weekly_target') return true
  return true
}

/** 连胜天数：done 累加连胜，skipped（今日休整）作为柔和桥梁不中断也不虚增连胜 */
export function getStreak(checkIns: CheckIn[], today = todayStr()): number {
  const doneDays = new Set<string>()
  const skipDays = new Set<string>()
  for (const c of checkIns) {
    if (!isValidDateKey(c.date)) continue
    if (isDoneCheckIn(c)) doneDays.add(c.date)
    else skipDays.add(c.date)
  }
  if (doneDays.size === 0) return 0

  let cursor = doneDays.has(today) || skipDays.has(today) ? today : addDays(today, -1)
  let streak = 0
  let guard = 0
  while ((doneDays.has(cursor) || skipDays.has(cursor)) && guard < 4000) {
    if (doneDays.has(cursor)) streak++
    cursor = addDays(cursor, -1)
    guard++
  }
  return streak
}

/** 单个任务的连续打卡天数（skipped 休整日保留连胜不断档） */
export function getTaskStreak(taskId: string, checkIns: CheckIn[], today = todayStr()): number {
  const doneDays = new Set<string>()
  const skipDays = new Set<string>()
  for (const c of checkIns) {
    if (c.taskId !== taskId || !isValidDateKey(c.date)) continue
    if (isDoneCheckIn(c)) doneDays.add(c.date)
    else skipDays.add(c.date)
  }
  if (doneDays.size === 0) return 0

  let cursor = doneDays.has(today) || skipDays.has(today) ? today : addDays(today, -1)
  let streak = 0
  let guard = 0
  while ((doneDays.has(cursor) || skipDays.has(cursor)) && guard < 4000) {
    if (doneDays.has(cursor)) streak++
    cursor = addDays(cursor, -1)
    guard++
  }
  return streak
}

/** 单个任务累计打卡次数（仅统计 done，不含休整） */
export function getTaskTotalCount(taskId: string, checkIns: CheckIn[]): number {
  let count = 0
  for (const c of checkIns) {
    if (c.taskId === taskId && isDoneCheckIn(c)) count++
  }
  return count
}

/**
 * 指数平滑习惯强度分 (0–100%，源自 Loop Habit Tracker)：
 * 漏签一天仅温和回落，不会残酷归零；休整日 (skipped) 保持强度不变。
 */
export function getHabitStrength(task: Task, checkIns: CheckIn[], today = todayStr()): number {
  if (!isValidDateKey(today)) return 0
  const byDate = new Map<string, 'done' | 'skipped'>()
  for (const c of checkIns) {
    if (c.taskId !== task.id || !isValidDateKey(c.date)) continue
    byDate.set(c.date, isSkippedCheckIn(c) ? 'skipped' : 'done')
  }
  if (byDate.size === 0) return 0

  const windowDays = lastNDays(60, today)
  const createdKey = Number.isFinite(task.createdAt) ? dateStr(new Date(task.createdAt)) : windowDays[0]
  const earliestCheck = [...byDate.keys()].sort()[0] ?? createdKey
  const startKey = earliestCheck < createdKey ? earliestCheck : createdKey
  // 最少回溯 14 天，确保第一天打卡平滑起步（约 12%）而非直接跳到 100%
  const minStart = addDays(today, -13)
  const effectiveStart = startKey < windowDays[0] ? windowDays[0] : startKey > minStart ? minStart : startKey

  const freq =
    task.repeat === 'weekly_target'
      ? Math.max(1, Math.min(7, task.weeklyTarget ?? 3)) / 7
      : task.repeat === 'weekdays'
        ? Math.max(1, (task.weekdays?.length || 5)) / 7
        : 1
  const decay = Math.pow(0.5, Math.sqrt(freq) / 10.5)

  let score = 0
  for (const d of windowDays) {
    if (d < effectiveStart) continue
    const state = byDate.get(d)
    if (state === 'skipped') {
      // 休整日：完全保留当前习惯强度
      continue
    }
    if (state === 'done') {
      score = score * decay + (1 - decay)
      continue
    }
    // 未打卡：若当天是非计划日（如工作日任务的周末），或今天尚未结束且尚未打卡，温和跳过衰减
    if (d === today) continue
    if (task.repeat === 'weekdays' && !isTaskScheduledOn(task, d)) continue
    score = score * decay
  }

  return Math.min(100, Math.max(0, Math.round(score * 100)))
}

export interface TodayStatus {
  pending: Task[]
  doneToday: { task: Task; checkIn: CheckIn }[]
  skippedToday: { task: Task; checkIn: CheckIn }[]
  total: number
  completed: number
}

/**
 * 指定日期分组：待完成 / 已完成 / 今日休整
 * 修复 P1 #11：归档任务不再进入 pending，但其在 targetDate 已有的历史打卡记录完整保留在 doneToday / skippedToday，
 * 与 StatsPage、WeeklyOverview 完全一致。
 */
export function getTodayStatus(tasks: Task[], checkIns: CheckIn[], targetDate = todayStr()): TodayStatus {
  const todaysMap = new Map<string, CheckIn>()
  for (const c of checkIns) {
    if (c.date === targetDate) todaysMap.set(c.taskId, c)
  }
  const pending: Task[] = []
  const doneToday: { task: Task; checkIn: CheckIn }[] = []
  const skippedToday: { task: Task; checkIn: CheckIn }[] = []

  for (const task of tasks) {
    const ci = todaysMap.get(task.id)
    if (ci) {
      if (isSkippedCheckIn(ci)) skippedToday.push({ task, checkIn: ci })
      else doneToday.push({ task, checkIn: ci })
      continue
    }
    // 归档任务不进入待办
    if (task.archived) continue

    if (task.repeat === 'daily') {
      pending.push(task)
    } else if (task.repeat === 'weekdays') {
      if (isTaskScheduledOn(task, targetDate)) pending.push(task)
    } else if (task.repeat === 'weekly_target') {
      const target = Math.max(1, Math.min(7, task.weeklyTarget ?? 3))
      const doneThisWeek = getTaskWeeklyDoneCount(task.id, checkIns, targetDate)
      if (doneThisWeek < target) pending.push(task)
    } else {
      // 单次任务：如果在其它天已完成过，就不再出现在当前日待办
      const everDone = checkIns.some((c) => c.taskId === task.id && isDoneCheckIn(c))
      if (!everDone) pending.push(task)
    }
  }

  return {
    pending,
    doneToday,
    skippedToday,
    total: pending.length + doneToday.length,
    completed: doneToday.length,
  }
}

/** 每日打卡次数（热力图数据源，仅统计 done） */
export function countsByDay(checkIns: CheckIn[]): Record<string, number> {
  const map: Record<string, number> = {}
  for (const c of checkIns) {
    if (isValidDateKey(c.date) && isDoneCheckIn(c)) {
      map[c.date] = (map[c.date] ?? 0) + 1
    }
  }
  return map
}

/** 最近 7 天每日打卡次数列表 */
export function weeklyActivity(
  checkIns: CheckIn[],
  today = todayStr(),
): { date: string; weekday: string; dayNum: string; count: number }[] {
  const counts = countsByDay(checkIns)
  return lastNDays(7, today).map((d) => ({
    date: d,
    weekday: d === today ? '今' : weekdayCN(d),
    dayNum: d.slice(8).replace(/^0/, ''),
    count: counts[d] ?? 0,
  }))
}

export interface DayOverviewItem {
  date: string
  weekday: string
  shortDate: string
  dayNum: string
  isToday: boolean
  completed: number
  skipped: number
  total: number
  rate: number
  completedTitles: string[]
  moodEmoji?: string
  moodText?: string
  diaryCount: number
  focusMinutes: number
  waterCups: number
}

export interface WeeklyOverviewSummary {
  days: DayOverviewItem[]
  activeDaysCount: number
  totalDaysCount: number
  totalCompletedTasks: number
  averageRate: number
}

/** 生成横向滚动周视图的每日打卡与记录概览数据 */
export function getWeeklyOverview(
  data: {
    tasks: Task[]
    checkIns: CheckIn[]
    moodLogs: MoodLog[]
    diaries?: { date: string }[]
    focusSessions?: FocusSession[]
    waterLogs?: Record<string, number>
  },
  today = todayStr(),
  dayDates: string[] = lastNDays(7, today),
): WeeklyOverviewSummary {
  const safeDates = dayDates.length > 0 ? dayDates : [today]
  const days: DayOverviewItem[] = safeDates.map((d) => {
    const status = getTodayStatus(data.tasks, data.checkIns, d)
    const rate = status.total > 0 ? Math.round((status.completed / status.total) * 100) : 0
    const dayMood = data.moodLogs.find((m) => m.date === d)
    const diaryCount = (data.diaries ?? []).filter((entry) => entry.date === d).length
    const focusMinutes = (data.focusSessions ?? [])
      .filter((s) => s.date === d && Number.isFinite(s.minutes) && s.minutes > 0)
      .reduce((sum, s) => sum + s.minutes, 0)
    const waterCups = (data.waterLogs ?? {})[d] ?? 0
    const [, mStr = '', dStr = ''] = d.split('-')

    return {
      date: d,
      weekday: d === today ? '今天' : `周${weekdayCN(d)}`,
      shortDate: `${Number(mStr)}/${Number(dStr)}`,
      dayNum: dStr.replace(/^0/, ''),
      isToday: d === today,
      completed: status.completed,
      skipped: status.skippedToday.length,
      total: status.total,
      rate,
      completedTitles: status.doneToday.map((item) => item.task.title),
      moodEmoji: dayMood?.emoji,
      moodText: dayMood?.text || (dayMood?.tags?.length ? dayMood.tags.join('·') : undefined),
      diaryCount,
      focusMinutes,
      waterCups,
    }
  })

  const activeDaysCount = days.filter((d) => d.completed > 0).length
  const totalDaysCount = days.length
  const totalCompletedTasks = days.reduce((sum, d) => sum + d.completed, 0)
  const averageRate =
    totalDaysCount > 0 ? Math.round(days.reduce((sum, d) => sum + d.rate, 0) / totalDaysCount) : 0

  return {
    days,
    activeDaysCount,
    totalDaysCount,
    totalCompletedTasks,
    averageRate,
  }
}

/** 任务分类打卡分布统计（仅统计 done） */
export function categoryBreakdown(
  tasks: Task[],
  checkIns: CheckIn[],
): { id: TaskCategory; label: string; icon: string; hex: string; barStyle: string; count: number; percent: number }[] {
  const taskMap = new Map(tasks.map((t) => [t.id, t]))
  const counts: Record<TaskCategory, number> = {
    health: 0,
    study: 0,
    work: 0,
    life: 0,
    mind: 0,
  }
  let total = 0
  for (const c of checkIns) {
    if (!isDoneCheckIn(c)) continue
    const task = taskMap.get(c.taskId)
    const cat: TaskCategory = task?.category ?? 'life'
    counts[cat] = (counts[cat] ?? 0) + 1
    total++
  }
  return TASK_CATEGORIES.map((meta) => ({
    id: meta.id,
    label: meta.label,
    icon: meta.icon,
    hex: meta.hex,
    barStyle: meta.barStyle,
    count: counts[meta.id] ?? 0,
    percent: total > 0 ? Math.round(((counts[meta.id] ?? 0) / total) * 100) : 0,
  })).sort((a, b) => b.count - a.count)
}

/** 专注时长汇总 */
export function focusSummary(
  sessions: FocusSession[] = [],
  today = todayStr(),
): { todayMinutes: number; totalMinutes: number; totalSessions: number } {
  let todayMinutes = 0
  let totalMinutes = 0
  for (const s of sessions) {
    if (!Number.isFinite(s.minutes) || s.minutes <= 0) continue
    totalMinutes += s.minutes
    if (s.date === today) todayMinutes += s.minutes
  }
  return { todayMinutes, totalMinutes, totalSessions: sessions.length }
}

export interface TimeOfDaySlot {
  id: 'morning' | 'afternoon' | 'evening' | 'night'
  label: string
  range: string
  minutes: number
  sessions: number
  percent: number
}

/** 高效专注时段分布（源自 Tomato） */
export function getFocusTimeOfDay(sessions: FocusSession[] = []): {
  slots: TimeOfDaySlot[]
  peak: TimeOfDaySlot | null
} {
  const slots: TimeOfDaySlot[] = [
    { id: 'morning', label: '清晨', range: '05–11时', minutes: 0, sessions: 0, percent: 0 },
    { id: 'afternoon', label: '午后', range: '12–17时', minutes: 0, sessions: 0, percent: 0 },
    { id: 'evening', label: '傍晚', range: '18–21时', minutes: 0, sessions: 0, percent: 0 },
    { id: 'night', label: '深夜', range: '22–04时', minutes: 0, sessions: 0, percent: 0 },
  ]
  let totalMinutes = 0
  for (const s of sessions) {
    if (!Number.isFinite(s.minutes) || s.minutes <= 0 || !Number.isFinite(s.completedAt)) continue
    const h = new Date(s.completedAt).getHours()
    const idx = h >= 5 && h < 12 ? 0 : h >= 12 && h < 18 ? 1 : h >= 18 && h < 22 ? 2 : 3
    slots[idx].minutes += s.minutes
    slots[idx].sessions += 1
    totalMinutes += s.minutes
  }
  for (const slot of slots) {
    slot.percent = totalMinutes > 0 ? Math.round((slot.minutes / totalMinutes) * 100) : 0
  }
  const peak = totalMinutes > 0 ? [...slots].sort((a, b) => b.minutes - a.minutes)[0] : null
  return { slots, peak }
}

export interface PersonalInsight {
  id: string
  title: string
  detail: string
  badge: string
  tone: 'emerald' | 'indigo' | 'orange' | 'sky'
}

/** 离线情绪 × 习惯 / 专注关联洞察（零云端开销，纯本地统计） */
export function getMoodInsights(data: Pick<AppData, 'tasks' | 'checkIns' | 'moodLogs' | 'focusSessions' | 'waterLogs'>): PersonalInsight[] {
  const insights: PersonalInsight[] = []
  const moodByDate = new Map<string, number>()
  const moodAgg: Record<string, { sum: number; n: number }> = {}
  for (const m of data.moodLogs) {
    if (!isValidDateKey(m.date) || !Number.isFinite(m.score)) continue
    if (!moodAgg[m.date]) moodAgg[m.date] = { sum: 0, n: 0 }
    moodAgg[m.date].sum += m.score
    moodAgg[m.date].n += 1
  }
  for (const [d, v] of Object.entries(moodAgg)) {
    moodByDate.set(d, v.sum / v.n)
  }
  const moodDates = [...moodByDate.keys()]

  // 1. 情绪正向拉动最明显的习惯
  if (moodDates.length >= 3) {
    let bestTask: { title: string; lift: number; avgWith: number } | null = null
    for (const task of data.tasks) {
      const doneDates = new Set(
        data.checkIns.filter((c) => c.taskId === task.id && isDoneCheckIn(c)).map((c) => c.date),
      )
      const withScores: number[] = []
      const withoutScores: number[] = []
      for (const d of moodDates) {
        const s = moodByDate.get(d)!
        if (doneDates.has(d)) withScores.push(s)
        else withoutScores.push(s)
      }
      if (withScores.length >= 2 && withoutScores.length >= 1) {
        const avgWith = withScores.reduce((a, b) => a + b, 0) / withScores.length
        const avgWithout = withoutScores.reduce((a, b) => a + b, 0) / withoutScores.length
        const lift = avgWith - avgWithout
        if (lift >= 0.2 && (!bestTask || lift > bestTask.lift)) {
          bestTask = { title: task.title, lift, avgWith }
        }
      }
    }
    if (bestTask) {
      insights.push({
        id: 'habit-mood',
        title: `完成「${bestTask.title}」的日子心情更明朗`,
        detail: `打卡当天平均心情 ${bestTask.avgWith.toFixed(1)} 分，比未打卡日高 +${bestTask.lift.toFixed(1)} 分`,
        badge: `+${bestTask.lift.toFixed(1)} 分`,
        tone: 'emerald',
      })
    }
  }

  // 2. 专注日与任务完成率 / 心情的关联
  const focusDays = new Set((data.focusSessions ?? []).filter((s) => s.minutes > 0).map((s) => s.date))
  if (focusDays.size >= 1 && data.checkIns.length >= 3) {
    const counts = countsByDay(data.checkIns)
    const activeDates = Object.keys(counts)
    const withFocus = activeDates.filter((d) => focusDays.has(d)).map((d) => counts[d])
    const withoutFocus = activeDates.filter((d) => !focusDays.has(d)).map((d) => counts[d])
    if (withFocus.length >= 1 && withoutFocus.length >= 1) {
      const avgWith = withFocus.reduce((a, b) => a + b, 0) / withFocus.length
      const avgWithout = withoutFocus.reduce((a, b) => a + b, 0) / withoutFocus.length
      if (avgWith > avgWithout) {
        insights.push({
          id: 'focus-completion',
          title: '开启专注的日子行动力更强',
          detail: `有专注记录的日子平均完成 ${avgWith.toFixed(1)} 项小事（其他活跃日 ${avgWithout.toFixed(1)} 项）`,
          badge: `${avgWith.toFixed(1)} 项/天`,
          tone: 'indigo',
        })
      }
    }
  }

  // 3. 饮水达标日洞察
  const waterEntries = Object.entries(data.waterLogs ?? {}).filter(([, c]) => c >= 6)
  if (waterEntries.length >= 2) {
    const goodWaterMoods = waterEntries.map(([d]) => moodByDate.get(d)).filter((v): v is number => v !== undefined)
    if (goodWaterMoods.length >= 1) {
      const avg = goodWaterMoods.reduce((a, b) => a + b, 0) / goodWaterMoods.length
      insights.push({
        id: 'water-mood',
        title: '喝水充足的日子状态更稳',
        detail: `饮水 ≥ 6 杯的日子里，平均心情达到 ${avg.toFixed(1)} 分`,
        badge: `${waterEntries.length} 天达标`,
        tone: 'sky',
      })
    }
  }

  // 4. 最佳星期节奏
  const byDow = [0, 0, 0, 0, 0, 0, 0]
  for (const c of data.checkIns) {
    if (isValidDateKey(c.date) && isDoneCheckIn(c)) byDow[dayOfWeek(c.date)]++
  }
  const maxDow = Math.max(...byDow)
  if (maxDow >= 3) {
    const bestDow = byDow.indexOf(maxDow)
    const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
    insights.push({
      id: 'best-weekday',
      title: `${names[bestDow]}是你最有节奏感的一天`,
      detail: `历史在${names[bestDow]}累计完成 ${maxDow} 次打卡，可以顺势安排重要习惯`,
      badge: names[bestDow],
      tone: 'orange',
    })
  }

  return insights.slice(0, 3)
}

export interface DaySnapshot {
  date: string
  doneTasks: { task: Task; checkIn: CheckIn }[]
  skippedTasks: { task: Task; checkIn: CheckIn }[]
  focusMinutes: number
  focusCount: number
  waterCups: number
  moods: MoodLog[]
  diaries: DiaryEntry[]
}

/** 获取任意一天的完整快照（用于热力图点击钻取弹窗） */
export function getDaySnapshot(data: AppData, date: string): DaySnapshot {
  const status = getTodayStatus(data.tasks, data.checkIns, date)
  const daySessions = (data.focusSessions ?? []).filter((s) => s.date === date && s.minutes > 0)
  return {
    date,
    doneTasks: status.doneToday,
    skippedTasks: status.skippedToday,
    focusMinutes: daySessions.reduce((sum, s) => sum + s.minutes, 0),
    focusCount: daySessions.length,
    waterCups: (data.waterLogs ?? {})[date] ?? 0,
    moods: data.moodLogs.filter((m) => m.date === date).sort((a, b) => b.createdAt - a.createdAt),
    diaries: data.diaries.filter((d) => d.date === date).sort((a, b) => b.createdAt - a.createdAt),
  }
}

/** 每日平均心情分（趋势折线数据源，1~5，无记录的日期为 null） */
export function scoreByDay(moodLogs: MoodLog[], days: string[]): (number | null)[] {
  const map: Record<string, { sum: number; n: number }> = {}
  for (const m of moodLogs) {
    if (!isValidDateKey(m.date) || !Number.isFinite(m.score)) continue
    if (!map[m.date]) map[m.date] = { sum: 0, n: 0 }
    map[m.date].sum += m.score
    map[m.date].n += 1
  }
  return days.map((d) => (map[d] ? Number((map[d].sum / map[d].n).toFixed(2)) : null))
}

/** 坚持率：给定日期范围内「有打卡的天数」占比；分母从首次使用（范围内首次打卡）开始 */
export function adherence(checkIns: CheckIn[], days: string[]): { hit: number; total: number; rate: number } {
  const set = new Set(checkIns.filter(isDoneCheckIn).map((c) => c.date))
  const earliest = [...set].sort()[0]
  const start = earliest && days.length > 0 && earliest > days[0] ? earliest : days[0] ?? ''
  const scoped = days.filter((d) => d >= start)
  const hit = scoped.filter((d) => set.has(d)).length
  const total = scoped.length
  return { hit, total, rate: total ? hit / total : 0 }
}

/** 历史最长连胜（支持 skipped 作为保留桥梁） */
export function getLongestStreak(checkIns: CheckIn[]): number {
  const doneDays = new Set<string>()
  const skipDays = new Set<string>()
  for (const c of checkIns) {
    if (!isValidDateKey(c.date)) continue
    if (isDoneCheckIn(c)) doneDays.add(c.date)
    else skipDays.add(c.date)
  }
  const allDays = [...new Set([...doneDays, ...skipDays])].sort()
  let best = 0
  let run = 0
  let prev = ''
  for (const d of allDays) {
    if (prev && addDays(prev, 1) === d) {
      if (doneDays.has(d)) run++
    } else {
      run = doneDays.has(d) ? 1 : 0
    }
    if (run > best) best = run
    prev = d
  }
  return best
}

/** 标签使用频次（高频心情） */
export function tagFrequency(moodLogs: MoodLog[]): { tag: string; n: number }[] {
  const map: Record<string, number> = {}
  for (const m of moodLogs) for (const t of m.tags) map[t] = (map[t] ?? 0) + 1
  return Object.entries(map)
    .map(([tag, n]) => ({ tag, n }))
    .sort((a, b) => b.n - a.n)
}

export interface GrowthLevelInfo {
  level: number
  title: string
  icon: string
  totalXP: number
  todayXP: number
  currentFloor: number
  nextTarget: number
  progressPct: number
  isMaxLevel: boolean
}

const LEVEL_TIERS = [
  { level: 1, title: '初萌新芽', icon: '🌱', floor: 0, next: 80 },
  { level: 2, title: '晨露微光', icon: '💧', floor: 80, next: 200 },
  { level: 3, title: '向阳小树', icon: '🌿', floor: 200, next: 400 },
  { level: 4, title: '繁花满枝', icon: '🌸', floor: 400, next: 700 },
  { level: 5, title: '星光漫游', icon: '✨', floor: 700, next: 1200 },
  { level: 6, title: '岁月收藏家', icon: '🏆', floor: 1200, next: 2000 },
  { level: 7, title: '星海旅人', icon: '🧭', floor: 2000, next: 3200 },
  { level: 8, title: '微光传奇', icon: '🌟', floor: 3200, next: 3200 },
]

/** 计算用户成长能量值与等级：打卡+10、心情+8、日记+15、便签+5、专注每分钟+1、饮水每杯+2 */
export function getGrowthLevel(
  data: {
    checkIns: CheckIn[]
    moodLogs: MoodLog[]
    diaries: { date: string }[]
    notes: unknown[]
    focusSessions?: FocusSession[]
    waterLogs?: Record<string, number>
  },
  today = todayStr(),
): GrowthLevelInfo {
  const doneCheckIns = data.checkIns.filter(isDoneCheckIn)
  const focusMins = (data.focusSessions ?? []).reduce((s, f) => s + (f.minutes || 0), 0)
  const totalWaterCups = Object.values(data.waterLogs ?? {}).reduce((s, n) => s + (n || 0), 0)
  const totalXP =
    doneCheckIns.length * 10 +
    data.moodLogs.length * 8 +
    data.diaries.length * 15 +
    data.notes.length * 5 +
    focusMins +
    totalWaterCups * 2

  const todayCheckIns = doneCheckIns.filter((c) => c.date === today).length
  const todayMoods = data.moodLogs.filter((m) => m.date === today).length
  const todayDiaries = data.diaries.filter((d) => d.date === today).length
  const todayFocus = (data.focusSessions ?? [])
    .filter((f) => f.date === today)
    .reduce((s, f) => s + (f.minutes || 0), 0)
  const todayWater = (data.waterLogs ?? {})[today] ?? 0
  const todayXP =
    todayCheckIns * 10 + todayMoods * 8 + todayDiaries * 15 + todayFocus + todayWater * 2

  let tier = LEVEL_TIERS[0]
  for (const t of LEVEL_TIERS) {
    if (totalXP >= t.floor) tier = t
  }
  const isMaxLevel = tier.level === LEVEL_TIERS[LEVEL_TIERS.length - 1].level
  const span = Math.max(1, tier.next - tier.floor)
  const progressPct = isMaxLevel
    ? 100
    : Math.min(100, Math.max(0, Math.round(((totalXP - tier.floor) / span) * 100)))

  return {
    level: tier.level,
    title: tier.title,
    icon: tier.icon,
    totalXP,
    todayXP,
    currentFloor: tier.floor,
    nextTarget: tier.next,
    progressPct,
    isMaxLevel,
  }
}
