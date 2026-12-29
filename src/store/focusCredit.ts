import type { AppData, FocusSession } from '../data/types'
import { dateStr, isValidDateKey } from '../lib/date'
import { uid } from '../lib/uid'
import { MAX_FOCUS_MINUTES, type PersistedFocus } from './focusSanitize'

export type FocusCredit = FocusSession & { alsoCheckIn: boolean }

export function creditFor(a: PersistedFocus, auto: boolean, now = Date.now()): FocusCredit | null {
  const flow = a.mode === 'flowtime'
  const cap = MAX_FOCUS_MINUTES * 60
  const deadline = flow && a.startedAt ? a.startedAt + cap * 1000 : a.targetEndTime
  const elapsed = flow
    ? a.elapsedAtPause ?? Math.floor((now - (a.startedAt ?? now)) / 1000)
    : a.minutes * 60 - Math.max(0, a.remainingAtPause ?? Math.ceil(((deadline ?? now) - now) / 1000))
  if (!a.sessionId || elapsed < 60 || !Number.isFinite(elapsed)) return null
  if (auto && (!deadline || deadline > now)) return null
  const completedAt = deadline && deadline <= now ? deadline : now
  const date = dateStr(new Date(completedAt))
  if (!isValidDateKey(date)) return null
  return {
    id: a.sessionId,
    mode: flow ? 'flowtime' : 'pomodoro',
    date, completedAt,
    minutes: Math.min(MAX_FOCUS_MINUTES, Math.round(elapsed / 60)),
    taskId: a.taskId ?? undefined,
    taskTitle: a.taskTitle ?? '自由专注',
    alsoCheckIn: a.alsoCheckIn,
  }
}

export function ensureDone(data: AppData, taskId: string, date: string, completedAt: number) {
  if (!data.tasks.some(t => t.id === taskId && !t.archived)) return null
  const existing = data.checkIns.find(c => c.taskId === taskId && c.date === date)
  if (existing && existing.status !== 'skipped') return data
  const checkIns = data.checkIns.filter(c => c !== existing)
  checkIns.push({ id: existing?.id ?? uid(), taskId, date, completedAt, status: 'done' })
  return { ...data, checkIns }
}

export function applyFocus(data: AppData, credit: FocusCredit): AppData {
  const sessions = data.focusSessions ?? []
  if (sessions.some(s => s.id === credit.id)) return data
  const { alsoCheckIn, taskId, ...record } = credit
  const task = data.tasks.find(t => t.id === taskId && !t.archived)
  const session = task
    ? { ...record, taskId: task.id, category: task.category, taskTitle: task.title }
    : record
  const next = { ...data, focusSessions: [...sessions, session] }
  return (task && alsoCheckIn && ensureDone(next, task.id, record.date, record.completedAt)) || next
}
