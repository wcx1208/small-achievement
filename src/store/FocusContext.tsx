import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { FocusMode } from '../data/types'
import { useData } from './DataContext'
import {
  clampFocusMinutes,
  MAX_FOCUS_MINUTES,
  sanitizePersistedFocus,
  type PersistedFocus,
} from './focusSanitize'
import { burstAt } from '../features/rewards/celebrate'
import { hapticSuccess, hapticTap } from '../lib/haptics'
import { soundscape, type SoundscapeType } from '../lib/soundscape'

/**
 * 全局专注引擎（修复 P0 #1 / #2，P1 #6 / #7，P2 #22，并升级支持心流正向计时 + 离线白噪音）：
 * - 暂停状态关闭弹窗绝对保留 localStorage 持久化（P0 #1）
 * - 结算/提前结算校验 taskId 未删除未归档，reset/import/rollback 立即清空专注态（P0 #2）
 * - done 态归属严格读取 done.taskTitle，切换新任务自动清理旧 done（P1 #6）
 * - start() 同步加锁、通知权限非阻塞申请；pause() 遇 0s 自动结算（P1 #7）
 * - addFocusSession 落库失败不抹除持久化；移除冗余 secondsLeft 状态（P2 #22）
 */

const FOCUS_ACTIVE_KEY = 'xiaochengjiu/focus/active'
const FOCUS_DONE_NOTIFICATION_ID = 2002

export type FocusStatus = 'idle' | 'running' | 'paused' | 'done'
export type TimerDisplayStyle = 'exact' | 'approx' | 'percent'

export interface FocusDoneResult {
  sessionId: string | null
  minutes: number
  mode: FocusMode
  earnedBreakMinutes: number
  taskId: string | null
  taskTitle: string | null
  checkedIn: boolean
  /** true = 归零自动结算（含离开期间的补结算） */
  auto: boolean
}

export interface FocusSnapshot {
  status: FocusStatus
  mode: FocusMode
  secondsLeft: number
  elapsedSeconds: number
  earnedBreakMinutes: number
  minutes: number
  taskId: string | null
  taskTitle: string | null
  alsoCheckIn: boolean
}

interface FocusContextValue {
  focus: FocusSnapshot
  done: FocusDoneResult | null
  modalOpen: boolean
  modalTaskTitle: string | null
  minutes: number
  mode: FocusMode
  displayStyle: TimerDisplayStyle
  sound: SoundscapeType
  alsoCheckIn: boolean
  setMode: (m: FocusMode) => void
  setDisplayStyle: (s: TimerDisplayStyle) => void
  setSound: (s: SoundscapeType) => void
  setPresetMinutes: (m: number) => void
  setAlsoCheckIn: (v: boolean) => void
  openModal: (task: { id: string; title: string } | null) => void
  closeModal: () => void
  start: () => Promise<void>
  pause: () => void
  resume: () => Promise<void>
  reset: () => void
  completeEarly: () => Promise<boolean>
  acknowledgeDone: () => void
  saveDoneReflection: (text: string) => Promise<boolean>
  checkInDoneTask: () => Promise<boolean>
}

const FocusContext = createContext<FocusContextValue | null | undefined>(undefined)

function persist(a: PersistedFocus | null) {
  try {
    if (a) localStorage.setItem(FOCUS_ACTIVE_KEY, JSON.stringify(a))
    else localStorage.removeItem(FOCUS_ACTIVE_KEY)
  } catch {
    /* 存储异常不阻断主流程 */
  }
}

async function scheduleNative(target: number, taskTitle: string | null, minutes: number) {
  if (!Capacitor.isNativePlatform()) return
  if (!Number.isFinite(target) || target <= Date.now()) return
  try {
    const perm = await LocalNotifications.checkPermissions()
    if (perm.display !== 'granted') return
    await LocalNotifications.schedule({
      notifications: [
        {
          id: FOCUS_DONE_NOTIFICATION_ID,
          title: '专注时间到',
          body: taskTitle
            ? `「${taskTitle}」已完成 ${minutes} 分钟专注，给自己鼓个掌吧`
            : `已完成 ${minutes} 分钟静心专注，休息一下眼睛吧`,
          schedule: { at: new Date(target), allowWhileIdle: true },
        },
      ],
    })
  } catch {
    /* 通知不可用时静默降级 */
  }
}

async function cancelNative() {
  if (!Capacitor.isNativePlatform()) return
  try {
    await LocalNotifications.cancel({ notifications: [{ id: FOCUS_DONE_NOTIFICATION_ID }] })
  } catch {
    /* ignore */
  }
}

export function FocusProvider({ children }: { children: ReactNode }) {
  const ctx = useData()
  const [minutes, setMinutes] = useState(25)
  const [mode, setModeState] = useState<FocusMode>('pomodoro')
  const [displayStyle, setDisplayStyle] = useState<TimerDisplayStyle>('exact')
  const [sound, setSoundState] = useState<SoundscapeType>('off')
  const [alsoCheckIn, setAlsoCheckIn] = useState(true)
  const [active, setActive] = useState<PersistedFocus | null>(null)
  const [done, setDone] = useState<FocusDoneResult | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [modalTask, setModalTask] = useState<{ id: string; title: string } | null>(null)
  const [tick, forceTick] = useState(0)
  const activeRef = useRef<PersistedFocus | null>(null)
  const settledRef = useRef(false)
  const hydratedRef = useRef(false)

  activeRef.current = active

  const setSound = useCallback((next: SoundscapeType) => {
    const applied = soundscape.setSound(next)
    setSoundState(applied)
  }, [])

  const stopAmbient = useCallback(() => {
    soundscape.stop()
    setSoundState('off')
  }, [])

  // 响应全局数据重置 / 导入 / 回退 / 删除任务（修复 P0 #2）
  useEffect(() => {
    const onDataReset = () => {
      activeRef.current = null
      settledRef.current = false
      setActive(null)
      setDone(null)
      setModalTask(null)
      setModalOpen(false)
      persist(null)
      void cancelNative()
      stopAmbient()
    }
    const onTaskDeleted = (event: Event) => {
      const deletedId = (event as CustomEvent<{ taskId?: string }>).detail?.taskId
      if (!deletedId) return
      const a = activeRef.current
      if (a && a.taskId === deletedId) {
        const cleaned: PersistedFocus = { ...a, taskId: null, alsoCheckIn: false }
        activeRef.current = cleaned
        setActive(cleaned)
        persist(cleaned)
      }
      setModalTask((prev) => (prev?.id === deletedId ? null : prev))
      setDone((prev) => (prev && prev.taskId === deletedId ? { ...prev, taskId: null } : prev))
    }
    window.addEventListener('xcj:data-reset', onDataReset)
    window.addEventListener('xcj:task-deleted', onTaskDeleted)
    return () => {
      window.removeEventListener('xcj:data-reset', onDataReset)
      window.removeEventListener('xcj:task-deleted', onTaskDeleted)
    }
  }, [stopAmbient])

  /** 结算：先可靠落库，校验 taskId 存活且未归档，成功后清持久化（修复 P0 #2 & P2 #22） */
  const settle = useCallback(
    async (opts: { auto: boolean; viaRecovery?: boolean; stale?: boolean; session?: PersistedFocus }) => {
      if (settledRef.current) return false
      const a = opts.session ?? activeRef.current
      if (!a || !ctx) return false
      settledRef.current = true

      const sessionMode: FocusMode = a.mode === 'flowtime' ? 'flowtime' : 'pomodoro'
      const safeMinutes = clampFocusMinutes(a.minutes)
      const liveTask = a.taskId ? ctx.data.tasks.find((t) => t.id === a.taskId && !t.archived) : undefined

      const sessionId = await ctx.addFocusSession({
        taskId: liveTask?.id,
        taskTitle: liveTask?.title ?? a.taskTitle ?? '自由专注',
        minutes: safeMinutes,
        date: ctx.today,
        mode: sessionMode,
        category: liveTask?.category,
      })

      if (!sessionId) {
        // 落库失败不丢失会话，允许重试
        settledRef.current = false
        return false
      }

      let checkedIn = false
      if (liveTask) {
        const alreadyDone = ctx.data.checkIns.some(
          (c) => c.taskId === liveTask.id && c.date === ctx.today && c.status !== 'skipped',
        )
        if (alreadyDone) {
          checkedIn = true
        } else if (a.alsoCheckIn) {
          const toggleRes = await ctx.toggleCheckIn(liveTask.id, ctx.today)
          checkedIn = toggleRes === 'added'
        }
      }

      persist(null)
      activeRef.current = null
      setActive(null)
      void cancelNative()
      stopAmbient()

      if (!opts.stale) {
        hapticSuccess()
        soundscape.playChime()
        burstAt(window.innerWidth / 2, window.innerHeight / 2)
      }

      if (
        !opts.stale &&
        !Capacitor.isNativePlatform() &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification('专注时间到', {
            body: a.taskTitle
              ? `「${a.taskTitle}」已完成 ${safeMinutes} 分钟专注`
              : `已完成 ${safeMinutes} 分钟静心专注`,
          })
        } catch {
          /* ignore */
        }
      }

      setMinutes(safeMinutes)
      setDone({
        sessionId,
        minutes: safeMinutes,
        mode: sessionMode,
        earnedBreakMinutes: Math.max(1, Math.round(safeMinutes / 5)),
        taskId: liveTask?.id ?? null,
        taskTitle: liveTask?.title ?? a.taskTitle,
        checkedIn,
        auto: opts.auto,
      })

      if (opts.stale) {
        ctx.notify(`发现一次较早前的 ${safeMinutes} 分钟专注尚未收尾，已为你温和补记入账`)
      } else if (opts.viaRecovery) {
        ctx.notify(`你在离开期间完成了一次 ${safeMinutes} 分钟专注，已自动记入今日成就`)
      } else {
        ctx.notify(`达成 ${safeMinutes} 分钟静心专注！`)
      }
      return true
    },
    [ctx, stopAmbient],
  )

  // 挂钟计时循环：每秒刷新 tick；pomodoro 归零或 flowtime 达 180m 上限自动结算
  useEffect(() => {
    if (active?.status !== 'running') return
    const tickFn = () => {
      const a = activeRef.current
      if (!a || a.status !== 'running') return
      forceTick((n) => n + 1)
      if (a.mode === 'flowtime') {
        const elapsed = a.startedAt ? Math.max(0, Math.floor((Date.now() - a.startedAt) / 1000)) : 0
        if (elapsed >= MAX_FOCUS_MINUTES * 60) {
          void settle({ auto: true, session: { ...a, minutes: MAX_FOCUS_MINUTES } })
        }
      } else if (a.targetEndTime) {
        const remaining = Math.max(0, Math.ceil((a.targetEndTime - Date.now()) / 1000))
        if (remaining <= 0) void settle({ auto: true })
      }
    }
    tickFn()
    const id = window.setInterval(tickFn, 1000)
    const onVis = () => {
      if (document.visibilityState === 'visible') tickFn()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [active, settle])

  // 启动恢复：App 重启后按持久化状态恢复 running / paused 或补结算
  useEffect(() => {
    if (!ctx || !ctx.ready || hydratedRef.current) return
    hydratedRef.current = true
    let raw: string | null = null
    try {
      raw = localStorage.getItem(FOCUS_ACTIVE_KEY)
    } catch {
      return
    }
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as unknown
      const result = sanitizePersistedFocus(parsed)
      if (result.kind === 'running') {
        activeRef.current = result.session
        setActive(result.session)
        const restoredMode = result.session.mode ?? 'pomodoro'
        setModeState(restoredMode)
        if (restoredMode === 'flowtime') {
          setDisplayStyle((prev) => (prev === 'percent' ? 'exact' : prev))
        }
        setMinutes(result.session.minutes)
        if (restoredMode !== 'flowtime' && result.session.targetEndTime) {
          void scheduleNative(
            result.session.targetEndTime,
            result.session.taskTitle,
            result.session.minutes,
          )
          const remainMin = Math.max(1, Math.ceil(result.secondsLeft / 60))
          ctx.notify(`已为你接续专注计时，还剩 ${remainMin} 分钟`)
        } else {
          ctx.notify('已为你接续心流专注计时')
        }
        return
      }
      if (result.kind === 'paused') {
        activeRef.current = result.session
        setActive(result.session)
        const restoredMode = result.session.mode ?? 'pomodoro'
        setModeState(restoredMode)
        if (restoredMode === 'flowtime') {
          setDisplayStyle((prev) => (prev === 'percent' ? 'exact' : prev))
        }
        setMinutes(result.session.minutes)
        return
      }
      if (result.kind === 'settle-recovered') {
        void settle({ auto: true, viaRecovery: true, session: result.session })
        return
      }
      if (result.kind === 'settle-stale') {
        void settle({ auto: true, viaRecovery: true, stale: true, session: result.session })
        return
      }
      persist(null)
      void cancelNative()
      ctx.notify('上次专注计时状态异常，已为你自动重置')
    } catch {
      persist(null)
      void cancelNative()
      ctx.notify('上次专注计时状态异常，已为你自动重置')
    }
  }, [ctx, settle])

  /** 开始专注（修复 P1 #7：同步锁定状态并先落盘，通知权限非阻塞请求避免竞态） */
  const start = useCallback(async () => {
    if (activeRef.current) return
    const safeMinutes = clampFocusMinutes(minutes)
    const now = Date.now()
    const next: PersistedFocus =
      mode === 'flowtime'
        ? {
            status: 'running',
            mode: 'flowtime',
            minutes: safeMinutes,
            targetEndTime: null,
            remainingAtPause: null,
            startedAt: now,
            elapsedAtPause: null,
            taskId: modalTask?.id ?? null,
            taskTitle: modalTask?.title ?? null,
            alsoCheckIn,
          }
        : {
            status: 'running',
            mode: 'pomodoro',
            minutes: safeMinutes,
            targetEndTime: now + safeMinutes * 60_000,
            remainingAtPause: null,
            taskId: modalTask?.id ?? null,
            taskTitle: modalTask?.title ?? null,
            alsoCheckIn,
          }

    activeRef.current = next
    settledRef.current = false
    setDone(null)
    setActive(next)
    setMinutes(safeMinutes)
    persist(next)
    hapticTap()

    if (next.mode !== 'flowtime' && next.targetEndTime) {
      void scheduleNative(next.targetEndTime, next.taskTitle, next.minutes)
    }

    // 非阻塞申请浏览器通知权限，绝不阻塞 start() 或导致关闭弹窗后的幽灵启动
    if (
      !Capacitor.isNativePlatform() &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      try {
        void Notification.requestPermission()
      } catch {
        /* ignore */
      }
    }
  }, [minutes, mode, modalTask, alsoCheckIn])

  /** 暂停专注（修复 P1 #7：倒计时剩余 0s 时直接触发结算，杜绝保存 remainingAtPause: 0） */
  const pause = useCallback(() => {
    const a = activeRef.current
    if (!a || a.status !== 'running') return
    if (a.mode === 'flowtime') {
      const elapsed = a.startedAt ? Math.max(0, Math.floor((Date.now() - a.startedAt) / 1000)) : 0
      const next: PersistedFocus = {
        ...a,
        status: 'paused',
        startedAt: null,
        elapsedAtPause: elapsed,
      }
      activeRef.current = next
      setActive(next)
      persist(next)
      stopAmbient()
      hapticTap()
      return
    }
    if (!a.targetEndTime) return
    const remaining = Math.max(0, Math.ceil((a.targetEndTime - Date.now()) / 1000))
    if (remaining <= 0) {
      void settle({ auto: true })
      return
    }
    const next: PersistedFocus = { ...a, status: 'paused', targetEndTime: null, remainingAtPause: remaining }
    activeRef.current = next
    setActive(next)
    persist(next)
    void cancelNative()
    stopAmbient()
    hapticTap()
  }, [settle, stopAmbient])

  const resume = useCallback(async () => {
    const a = activeRef.current
    if (!a || a.status !== 'paused') return
    if (a.mode === 'flowtime') {
      const elapsed = typeof a.elapsedAtPause === 'number' && Number.isFinite(a.elapsedAtPause) ? Math.max(0, a.elapsedAtPause) : 0
      const next: PersistedFocus = {
        ...a,
        status: 'running',
        startedAt: Date.now() - elapsed * 1000,
        elapsedAtPause: null,
      }
      activeRef.current = next
      setActive(next)
      persist(next)
      hapticTap()
      return
    }
    const safeMinutes = clampFocusMinutes(a.minutes)
    const rawRemaining = a.remainingAtPause
    if (typeof rawRemaining === 'number' && rawRemaining <= 0) {
      void settle({ auto: true })
      return
    }
    const base =
      typeof rawRemaining === 'number' && Number.isFinite(rawRemaining) && rawRemaining > 0
        ? Math.min(safeMinutes * 60, Math.ceil(rawRemaining))
        : safeMinutes * 60
    const next: PersistedFocus = {
      ...a,
      minutes: safeMinutes,
      status: 'running',
      targetEndTime: Date.now() + base * 1000,
      remainingAtPause: null,
    }
    activeRef.current = next
    setActive(next)
    setMinutes(safeMinutes)
    persist(next)
    hapticTap()
    void scheduleNative(next.targetEndTime as number, next.taskTitle, next.minutes)
  }, [settle])

  const reset = useCallback(() => {
    const safeMinutes = clampFocusMinutes(minutes)
    activeRef.current = null
    settledRef.current = false
    setActive(null)
    setMinutes(safeMinutes)
    persist(null)
    void cancelNative()
    stopAmbient()
  }, [minutes, stopAmbient])

  /** 提前结算（番茄暂停或心流任意时刻满足 ≥ 1 分钟时结算） */
  const completeEarly = useCallback(async () => {
    if (settledRef.current) return false
    const a = activeRef.current
    if (!a || !ctx) return false
    settledRef.current = true

    const sessionMode: FocusMode = a.mode === 'flowtime' ? 'flowtime' : 'pomodoro'
    let elapsed = 0
    if (sessionMode === 'flowtime') {
      elapsed =
        a.status === 'running' && a.startedAt
          ? Math.max(0, Math.floor((Date.now() - a.startedAt) / 1000))
          : typeof a.elapsedAtPause === 'number' && Number.isFinite(a.elapsedAtPause)
            ? Math.max(0, a.elapsedAtPause)
            : 0
    } else {
      const safeMinutes = clampFocusMinutes(a.minutes)
      const total = safeMinutes * 60
      const remaining =
        a.status === 'running' && a.targetEndTime
          ? Math.max(0, Math.ceil((a.targetEndTime - Date.now()) / 1000))
          : typeof a.remainingAtPause === 'number' && Number.isFinite(a.remainingAtPause)
            ? Math.max(0, a.remainingAtPause)
            : 0
      elapsed = Math.max(0, total - remaining)
    }

    const elapsedMin = clampFocusMinutes(Math.max(1, Math.round(elapsed / 60)), 1)
    const liveTask = a.taskId ? ctx.data.tasks.find((t) => t.id === a.taskId && !t.archived) : undefined

    const sessionId = await ctx.addFocusSession({
      taskId: liveTask?.id,
      taskTitle: liveTask?.title ?? a.taskTitle ?? '自由专注',
      minutes: elapsedMin,
      date: ctx.today,
      mode: sessionMode,
      category: liveTask?.category,
    })
    if (!sessionId) {
      settledRef.current = false
      return false
    }

    let checkedIn = false
    if (liveTask) {
      const alreadyDone = ctx.data.checkIns.some(
        (c) => c.taskId === liveTask.id && c.date === ctx.today && c.status !== 'skipped',
      )
      if (alreadyDone) {
        checkedIn = true
      } else if (a.alsoCheckIn) {
        const res = await ctx.toggleCheckIn(liveTask.id, ctx.today)
        checkedIn = res === 'added'
      }
    }

    persist(null)
    activeRef.current = null
    setActive(null)
    void cancelNative()
    stopAmbient()
    burstAt(window.innerWidth / 2, window.innerHeight / 2)
    hapticSuccess()
    soundscape.playChime()
    ctx.notify(`已完成 ${elapsedMin} 分钟专注`)
    setDone({
      sessionId,
      minutes: elapsedMin,
      mode: sessionMode,
      earnedBreakMinutes: Math.max(1, Math.round(elapsedMin / 5)),
      taskId: liveTask?.id ?? null,
      taskTitle: liveTask?.title ?? a.taskTitle,
      checkedIn,
      auto: false,
    })
    return true
  }, [ctx, stopAmbient])

  /** 仅收尾 done 状态，绝不触碰运行中或已暂停的 active 持久化（修复 P0 #1） */
  const acknowledgeDone = useCallback(() => {
    setDone(null)
    settledRef.current = false
  }, [])

  const saveDoneReflection = useCallback(
    async (text: string) => {
      if (!ctx || !done?.sessionId) return false
      const ok = await ctx.updateFocusReflection(done.sessionId, text)
      if (ok) ctx.notify('专注感想已记录')
      return ok
    },
    [ctx, done],
  )

  const checkInDoneTask = useCallback(async () => {
    if (!ctx || !done?.taskId) return false
    const alreadyDone = ctx.data.checkIns.some(
      (c) => c.taskId === done.taskId && c.date === ctx.today && c.status !== 'skipped',
    )
    if (alreadyDone) {
      setDone((prev) => (prev ? { ...prev, checkedIn: true } : prev))
      return true
    }
    const res = await ctx.toggleCheckIn(done.taskId, ctx.today)
    if (res === 'added') {
      hapticSuccess()
      setDone((prev) => (prev ? { ...prev, checkedIn: true } : prev))
      ctx.notify(`已同步为「${done.taskTitle ?? '任务'}」打卡`)
      return true
    }
    return false
  }, [ctx, done])

  const setPresetMinutes = useCallback(
    (m: number) => {
      if (activeRef.current) return
      const safeMinutes = clampFocusMinutes(m, minutes)
      setMinutes(safeMinutes)
    },
    [minutes],
  )

  const setMode = useCallback((m: FocusMode) => {
    if (activeRef.current) return
    setModeState(m)
    if (m === 'flowtime') {
      setDisplayStyle((prev) => (prev === 'percent' ? 'exact' : prev))
    }
  }, [])

  /** 打开专注弹窗（修复 P1 #6：从具体任务打开时清除旧 done，防止把上次完成错归给新任务） */
  const openModal = useCallback((task: { id: string; title: string } | null) => {
    if (task !== null) {
      setDone(null)
      settledRef.current = false
    }
    setModalTask(task)
    setModalOpen(true)
  }, [])

  /** 关闭弹窗（修复 P0 #1：仅隐藏弹窗并清除 done 态，绝不销毁 paused 持久化） */
  const closeModal = useCallback(() => {
    setModalOpen(false)
    setDone(null)
    settledRef.current = false
  }, [])

  const setAlsoCheckInValue = useCallback((v: boolean) => {
    setAlsoCheckIn(v)
    const a = activeRef.current
    if (a) {
      const next = { ...a, alsoCheckIn: v }
      activeRef.current = next
      setActive(next)
      persist(next)
    }
  }, [])

  const focus: FocusSnapshot = useMemo(() => {
    const safeMinutes = clampFocusMinutes(minutes)
    const total = safeMinutes * 60
    const currentMode: FocusMode = done ? done.mode : (active?.mode ?? mode)
    let status: FocusStatus = 'idle'
    let nextSecondsLeft = total
    let nextElapsed = 0

    if (done) {
      status = 'done'
      nextSecondsLeft = 0
      nextElapsed = done.minutes * 60
    } else if (active?.status === 'running') {
      status = 'running'
      if (currentMode === 'flowtime') {
        nextElapsed = active.startedAt ? Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000)) : 0
        nextSecondsLeft = 0
      } else {
        nextSecondsLeft = active.targetEndTime
          ? Math.max(0, Math.ceil((active.targetEndTime - Date.now()) / 1000))
          : 0
        nextElapsed = Math.max(0, total - nextSecondsLeft)
      }
    } else if (active?.status === 'paused') {
      status = 'paused'
      if (currentMode === 'flowtime') {
        nextElapsed = active.elapsedAtPause ?? 0
        nextSecondsLeft = 0
      } else {
        nextSecondsLeft = active.remainingAtPause ?? 0
        nextElapsed = Math.max(0, total - nextSecondsLeft)
      }
    } else {
      nextSecondsLeft = currentMode === 'flowtime' ? 0 : total
      nextElapsed = 0
    }

    // 修复 P1 #6：done 状态优先展示 done.taskId / done.taskTitle
    const resolvedTaskId = done ? done.taskId : (active?.taskId ?? modalTask?.id ?? null)
    const resolvedTaskTitle = done ? done.taskTitle : (active?.taskTitle ?? modalTask?.title ?? null)

    return {
      status,
      mode: currentMode,
      secondsLeft: nextSecondsLeft,
      elapsedSeconds: nextElapsed,
      earnedBreakMinutes: Math.max(1, Math.round(nextElapsed / 300)),
      minutes: safeMinutes,
      taskId: resolvedTaskId,
      taskTitle: resolvedTaskTitle,
      alsoCheckIn: active?.alsoCheckIn ?? alsoCheckIn,
    }
    // tick 驱动 running 状态每秒重算
  }, [done, active, minutes, mode, alsoCheckIn, modalTask, tick])

  const value: FocusContextValue = {
    focus,
    done,
    modalOpen,
    modalTaskTitle: focus.taskTitle,
    minutes: focus.minutes,
    mode: focus.mode,
    displayStyle,
    sound,
    alsoCheckIn: focus.alsoCheckIn,
    setMode,
    setDisplayStyle,
    setSound,
    setPresetMinutes,
    setAlsoCheckIn: setAlsoCheckInValue,
    openModal,
    closeModal,
    start,
    pause,
    resume,
    reset,
    completeEarly,
    acknowledgeDone,
    saveDoneReflection,
    checkInDoneTask,
  }

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
}

export function useFocus(): FocusContextValue {
  const v = useContext(FocusContext)
  if (v === undefined || v === null) throw new Error('useFocus 必须在 FocusProvider 内使用')
  return v
}
