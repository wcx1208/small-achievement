import type { FocusMode } from '../data/types'

export const MIN_FOCUS_MINUTES = 1
export const MAX_FOCUS_MINUTES = 180
export const DEFAULT_FOCUS_MINUTES = 25
export const STALE_FOCUS_MS = 6 * 3600_000
export const MAX_FUTURE_FOCUS_MS = (MAX_FOCUS_MINUTES + 1) * 60_000

export interface PersistedFocus {
  sessionId?: string
  epoch?: string
  status: 'running' | 'paused'
  /** 缺省视为 pomodoro，100% 兼容旧版持久化格式 */
  mode?: FocusMode
  minutes: number
  /** pomodoro running 时的挂钟目标结束时间 */
  targetEndTime: number | null
  /** pomodoro paused 时的剩余秒数 */
  remainingAtPause: number | null
  /** flowtime running 时的起点时间戳（已扣除之前暂停时长） */
  startedAt?: number | null
  /** flowtime paused 时已累积的秒数 */
  elapsedAtPause?: number | null
  taskId: string | null
  taskTitle: string | null
  alsoCheckIn: boolean
}

export type SanitizedFocusResult =
  | { kind: 'running'; session: PersistedFocus; secondsLeft: number; elapsedSeconds?: number }
  | { kind: 'paused'; session: PersistedFocus; secondsLeft: number; elapsedSeconds?: number }
  | { kind: 'settle-recovered'; session: PersistedFocus }
  | { kind: 'settle-stale'; session: PersistedFocus }
  | { kind: 'invalid' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFinitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** 将专注分钟数限制在 1..180 的整数，遇到 NaN / 非有限 / <=0 安全回退 */
export function clampFocusMinutes(raw: unknown, fallback = DEFAULT_FOCUS_MINUTES): number {
  const safeFallback =
    typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0
      ? Math.min(MAX_FOCUS_MINUTES, Math.max(MIN_FOCUS_MINUTES, Math.round(fallback)))
      : DEFAULT_FOCUS_MINUTES
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return safeFallback
  }
  return Math.min(MAX_FOCUS_MINUTES, Math.max(MIN_FOCUS_MINUTES, Math.round(raw)))
}

/** 启动恢复时对持久化的专注状态做完整清洗与超龄判定（兼容 pomodoro 与 flowtime） */
export function sanitizePersistedFocus(raw: unknown, now = Date.now()): SanitizedFocusResult {
  if (!isRecord(raw)) return { kind: 'invalid' }
  if (raw.status !== 'running' && raw.status !== 'paused') return { kind: 'invalid' }

  if (raw.mode !== undefined && raw.mode !== 'flowtime' && raw.mode !== 'pomodoro') return { kind: 'invalid' }
  const identity = {
    sessionId: typeof raw.sessionId === 'string' && raw.sessionId.length <= 100 ? raw.sessionId.trim() : undefined,
    epoch: typeof raw.epoch === 'string' ? raw.epoch : '',
  }
  const mode: FocusMode = raw.mode === 'flowtime' ? 'flowtime' : 'pomodoro'
  const taskId = typeof raw.taskId === 'string' && raw.taskId.trim() ? raw.taskId.trim().slice(0, 100) : null
  const taskTitle = typeof raw.taskTitle === 'string' && raw.taskTitle.trim() ? raw.taskTitle.trim().slice(0, 60) : null
  const alsoCheckIn = raw.alsoCheckIn === true

  if (mode === 'flowtime') {
    const minutes = clampFocusMinutes(raw.minutes, DEFAULT_FOCUS_MINUTES)
    if (raw.status === 'running') {
      if (!isFinitePositive(raw.startedAt)) return { kind: 'invalid' }
      const elapsedSec = Math.floor((now - raw.startedAt) / 1000)
      if (elapsedSec < 0) return { kind: 'invalid' }
      const safeElapsed = Math.max(0, elapsedSec)
      const session: PersistedFocus = {
        ...identity,
        status: 'running',
        mode: 'flowtime',
        minutes,
        targetEndTime: null,
        remainingAtPause: null,
        startedAt: raw.startedAt,
        elapsedAtPause: null,
        taskId,
        taskTitle,
        alsoCheckIn,
      }
      if (safeElapsed >= MAX_FOCUS_MINUTES * 60) {
        return { kind: 'settle-stale', session: { ...session, minutes: MAX_FOCUS_MINUTES } }
      }
      return { kind: 'running', session, secondsLeft: 0, elapsedSeconds: safeElapsed }
    }
    if (!isFiniteNonNegative(raw.elapsedAtPause) || raw.elapsedAtPause > MAX_FOCUS_MINUTES * 60) {
      return { kind: 'invalid' }
    }
    const elapsedAtPause = Math.floor(raw.elapsedAtPause)
    const session: PersistedFocus = {
      ...identity,
      status: 'paused',
      mode: 'flowtime',
      minutes,
      targetEndTime: null,
      remainingAtPause: null,
      startedAt: null,
      elapsedAtPause,
      taskId,
      taskTitle,
      alsoCheckIn,
    }
    return { kind: 'paused', session, secondsLeft: 0, elapsedSeconds: elapsedAtPause }
  }

  // ===== Pomodoro 倒计时模式（保持原有严格校验契约） =====
  if (!isFinitePositive(raw.minutes)) return { kind: 'invalid' }
  const minutes = clampFocusMinutes(raw.minutes)

  if (raw.status === 'running') {
    if (!isFinitePositive(raw.targetEndTime)) return { kind: 'invalid' }
    if (raw.targetEndTime - now > Math.min(MAX_FUTURE_FOCUS_MS, minutes * 60_000 + 1000)) return { kind: 'invalid' }

    const session: PersistedFocus = {
      ...identity,
      status: 'running',
      mode: 'pomodoro',
      minutes,
      targetEndTime: raw.targetEndTime,
      remainingAtPause: null,
      taskId,
      taskTitle,
      alsoCheckIn,
    }

    if (raw.targetEndTime > now) {
      return {
        kind: 'running',
        session,
        secondsLeft: Math.ceil((raw.targetEndTime - now) / 1000),
      }
    }
    if (raw.targetEndTime < now - STALE_FOCUS_MS) {
      return { kind: 'settle-stale', session }
    }
    return { kind: 'settle-recovered', session }
  }

  // paused 状态校验 remainingAtPause 为有限正数，且不超出合理上限
  if (!isFinitePositive(raw.remainingAtPause)) return { kind: 'invalid' }
  if (raw.remainingAtPause > MAX_FOCUS_MINUTES * 60) return { kind: 'invalid' }

  const remainingAtPause = Math.min(minutes * 60, Math.max(1, Math.ceil(raw.remainingAtPause)))
  const session: PersistedFocus = {
    ...identity,
    status: 'paused',
    mode: 'pomodoro',
    minutes,
    targetEndTime: null,
    remainingAtPause,
    taskId,
    taskTitle,
    alsoCheckIn,
  }
  return {
    kind: 'paused',
    session,
    secondsLeft: remainingAtPause,
  }
}
