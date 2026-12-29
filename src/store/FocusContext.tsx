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
import { uid } from '../lib/uid'
import { dataEpoch, FOCUS_ACTIVE_KEY, STORAGE_KEY, withWriteLock } from '../storage'
import { creditFor } from './focusCredit'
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

const FOCUS_DONE_NOTIFICATION_ID = 2002

export type FocusStatus = 'idle' | 'running' | 'paused' | 'done'
export type TimerDisplayStyle = 'exact' | 'approx' | 'percent'

export interface FocusDoneResult {
  sessionId: string
  date: string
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
  const rawRef = useRef<string | null>(null)
  const epoch = useRef('')
  const ready = ctx?.ready && !ctx.readOnly
  const notify = ctx?.notify
  const retryAt = useRef(0)

  const setSound = useCallback((next: SoundscapeType) => {
    const applied = soundscape.setSound(next)
    setSoundState(applied)
  }, [])

  const stopAmbient = useCallback(() => {
    soundscape.stop()
    setSoundState('off')
  }, [])

  const install = useCallback((session: PersistedFocus | null, raw: string | null) => {
    rawRef.current = raw
    activeRef.current = session
    retryAt.current = 0
    setActive(session)
    if (session) {
      setDone(null)
      setMinutes(session.minutes)
      setModeState(session.mode ?? 'pomodoro')
      if (session.mode === 'flowtime') setDisplayStyle(prev => prev === 'percent' ? 'exact' : prev)
    }
    if (session?.status !== 'running') stopAmbient()
  }, [stopAmbient])

  // 旧版会话在锁内只分配一次 ID。跨标签变更与冷启动走同一条恢复路径。
  const refresh = useCallback(() => withWriteLock(() => {
    const raw = localStorage.getItem(FOCUS_ACTIVE_KEY)
    const main = localStorage.getItem(STORAGE_KEY)
    const currentEpoch = dataEpoch(main)
    if (currentEpoch !== epoch.current) {
      epoch.current = currentEpoch
      setDone(null)
      setModalTask(null)
      setModalOpen(false)
    }
    if (raw === rawRef.current && !raw) return
    if (!raw) return install(null, null)
    let value: unknown
    try { value = JSON.parse(raw) } catch { value = null }
    const result = sanitizePersistedFocus(value)
    if (result.kind === 'invalid' || result.session.epoch !== currentEpoch) {
      install(null, null)
      localStorage.removeItem(FOCUS_ACTIVE_KEY)
      void cancelNative()
      notify?.('上次专注状态已失效，已重置')
      return
    }
    const session = result.session
    if (raw === rawRef.current) return
    // 主记录写入后、活跃键清除前若进程中断，重启只清理残留状态。
    if (session.sessionId && main && JSON.parse(main).focusSessions?.some(
      (item: { id: string }) => item?.id === session.sessionId,
    )) {
      install(null, null)
      localStorage.removeItem(FOCUS_ACTIVE_KEY)
      void cancelNative()
      return
    }
    if (!session.sessionId) {
      session.sessionId = uid()
      localStorage.setItem(FOCUS_ACTIVE_KEY, JSON.stringify(session))
    }
    const saved = localStorage.getItem(FOCUS_ACTIVE_KEY)
    install(session, saved)
    if (result.kind === 'running' && session.targetEndTime) {
      void scheduleNative(session.targetEndTime, session.taskTitle, session.minutes)
    }
  }).catch(() => notify?.('无法读取或恢复专注计时，请检查本地存储。')), [install, notify])

  // 仅允许修改自己看到的那一版会话，落盘失败时保留原有状态。
  const change = useCallback(async (prior: PersistedFocus | null, next: PersistedFocus | null) => {
    if (!ready) {
      notify?.('只读模式下无法更改专注计时。')
      return false
    }
    const expected = rawRef.current
    try {
      const ok = await withWriteLock(() => {
        if (settledRef.current || prior !== activeRef.current ||
            expected !== localStorage.getItem(FOCUS_ACTIVE_KEY) ||
            epoch.current !== dataEpoch(localStorage.getItem(STORAGE_KEY))) return false
        const raw = next ? JSON.stringify(next) : null
        if (raw) localStorage.setItem(FOCUS_ACTIVE_KEY, raw)
        else localStorage.removeItem(FOCUS_ACTIVE_KEY)
        install(next, raw)
        return true
      })
      if (!ok) await refresh()
      return ok
    } catch {
      notify?.('计时状态保存失败，请检查本地存储后重试。')
      return false
    }
  }, [install, notify, ready, refresh])

  useEffect(() => {
    if (!ready) return
    const sync = () => { void refresh() }
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === FOCUS_ACTIVE_KEY || e.key === STORAGE_KEY) sync()
    }
    const reset = () => {
      install(null, null)
      setDone(null)
      setModalTask(null)
      setModalOpen(false)
      void cancelNative()
      sync()
    }
    const onTaskDeleted = (event: Event) => {
      const id = (event as CustomEvent).detail?.taskId
      const a = activeRef.current
      if (a && a.taskId === id) void change(a, { ...a, taskId: null, alsoCheckIn: false })
      setModalTask(prev => prev?.id === id ? null : prev)
      setDone(prev => prev && prev.taskId === id ? { ...prev, taskId: null } : prev)
    }
    sync()
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', sync)
    window.addEventListener('xcj:data-reset', reset)
    window.addEventListener('xcj:task-deleted', onTaskDeleted)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', sync)
      window.removeEventListener('xcj:data-reset', reset)
      window.removeEventListener('xcj:task-deleted', onTaskDeleted)
    }
  }, [ready, change, install, refresh])

  /** 结算：先可靠落库，校验 taskId 存活且未归档，成功后清持久化（修复 P0 #2 & P2 #22） */
  const settle = useCallback(
    async (auto: boolean) => {
      const a = activeRef.current
      const raw = rawRef.current
      if (!ctx || !a || !raw || settledRef.current || (auto && Date.now() < retryAt.current)) return false
      const credit = creditFor(a, auto)
      if (!credit) return false
      settledRef.current = true
      const ok = await ctx.addFocusSession(credit, raw)
      settledRef.current = false
      if (!ok) {
        retryAt.current = Date.now() + 15000
        await refresh()
        return false
      }
      if (activeRef.current !== a) return true
      install(null, null)
      const liveTask = ctx.data.tasks.find(t => t.id === credit.taskId && !t.archived)
      const checkedIn = !!liveTask && (a.alsoCheckIn || ctx.data.checkIns.some(
        c => c.taskId === liveTask.id && c.date === credit.date && c.status !== 'skipped',
      ))
      const safeMinutes = credit.minutes
      const stale = Date.now() - credit.completedAt > 60000
      void cancelNative()
      stopAmbient()

      if (!stale) {
        hapticSuccess()
        soundscape.playChime()
        burstAt(window.innerWidth / 2, window.innerHeight / 2)
      }

      if (
        !stale &&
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
        sessionId: credit.id,
        date: credit.date,
        minutes: safeMinutes,
        mode: credit.mode ?? 'pomodoro',
        earnedBreakMinutes: Math.max(1, Math.round(safeMinutes / 5)),
        taskId: liveTask?.id ?? null,
        taskTitle: liveTask?.title ?? a.taskTitle,
        checkedIn,
        auto,
      })

      ctx.notify(stale ? `已补记 ${credit.date} 的 ${safeMinutes} 分钟专注` : `已完成 ${safeMinutes} 分钟专注`)
      return true
    },
    [ctx, install, refresh, stopAmbient],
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
          void settle(true)
        }
      } else if (a.targetEndTime) {
        const remaining = Math.max(0, Math.ceil((a.targetEndTime - Date.now()) / 1000))
        if (remaining <= 0) void settle(true)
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

    next.sessionId = uid()
    next.epoch = epoch.current
    if (!await change(null, next)) return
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
  }, [minutes, mode, modalTask, alsoCheckIn, change])

  /** 暂停专注（修复 P1 #7：倒计时剩余 0s 时直接触发结算，杜绝保存 remainingAtPause: 0） */
  const pause = useCallback(async () => {
    const a = activeRef.current
    if (!a || a.status !== 'running') return
    if (a.mode === 'flowtime') {
      const elapsed = a.startedAt ? Math.max(0, Math.floor((Date.now() - a.startedAt) / 1000)) : 0
      if (elapsed >= MAX_FOCUS_MINUTES * 60) {
        void settle(true)
        return
      }
      const next: PersistedFocus = {
        ...a,
        status: 'paused',
        startedAt: null,
        elapsedAtPause: elapsed,
      }
      if (!await change(a, next)) return
      stopAmbient()
      hapticTap()
      return
    }
    if (!a.targetEndTime) return
    const remaining = Math.max(0, Math.ceil((a.targetEndTime - Date.now()) / 1000))
    if (remaining <= 0) {
      void settle(true)
      return
    }
    const next: PersistedFocus = { ...a, status: 'paused', targetEndTime: null, remainingAtPause: remaining }
    if (!await change(a, next)) return
    void cancelNative()
    stopAmbient()
    hapticTap()
  }, [settle, stopAmbient, change])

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
      if (!await change(a, next)) return
      hapticTap()
      return
    }
    const safeMinutes = clampFocusMinutes(a.minutes)
    const rawRemaining = a.remainingAtPause
    if (typeof rawRemaining === 'number' && rawRemaining <= 0) {
      void settle(true)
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
    if (!await change(a, next)) return
    hapticTap()
    void scheduleNative(next.targetEndTime as number, next.taskTitle, next.minutes)
  }, [settle, change])

  const reset = useCallback(async () => {
    if (await change(activeRef.current, null)) void cancelNative()
  }, [change])

  const completeEarly = useCallback(() => settle(false), [settle])

  /** 仅收尾 done 状态，绝不触碰运行中或已暂停的 active 持久化（修复 P0 #1） */
  const acknowledgeDone = useCallback(() => {
    setDone(null)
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
    if (await ctx.ensureFocusCheckIn(done.taskId, done.date, done.sessionId)) {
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
    }
    setModalTask(task)
    setModalOpen(true)
  }, [])

  /** 关闭弹窗（修复 P0 #1：仅隐藏弹窗并清除 done 态，绝不销毁 paused 持久化） */
  const closeModal = useCallback(() => {
    setModalOpen(false)
    setDone(null)
  }, [])

  const setAlsoCheckInValue = useCallback((v: boolean) => {
    const a = activeRef.current
    if (a) void change(a, { ...a, alsoCheckIn: v })
    else setAlsoCheckIn(v)
  }, [change])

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
        nextElapsed = active.startedAt ? Math.min(MAX_FOCUS_MINUTES * 60, Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000))) : 0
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
    const resolvedTaskId = done ? done.taskId : (active ? active.taskId : modalTask?.id ?? null)
    const resolvedTaskTitle = done ? done.taskTitle : (active ? active.taskTitle : modalTask?.title ?? null)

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
