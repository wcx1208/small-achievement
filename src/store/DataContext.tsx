import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Preferences } from '@capacitor/preferences'
import type {
  AppData,
  AppSettings,
  DiaryEntry,
  MoodLog,
  Note,
  Repeat,
  Task,
  TaskCategory,
  Wallpaper,
} from '../data/types'
import * as storage from '../storage'
import type { PreImportSnapshotMeta } from '../storage'
import { BADGE_MAP, evaluateBadges } from '../data/badges'
import type { BadgeDef } from '../data/badges'
import { DEFAULT_TAGS, NOTE_COLORS } from '../data/presets'
import { getStreak, getTodayStatus, isSkippedCheckIn, MAX_WATER_CUPS } from '../lib/stats'
import { isValidDateKey, todayStr } from '../lib/date'
import { mergeTags } from '../lib/tags'
import { refreshWidgetNow } from '../plugins/widget'
import { applyFocus, ensureDone, type FocusCredit } from './focusCredit'
import { uid } from '../lib/uid'

/** 全局数据上下文：页面组件不直接碰 localStorage，一律通过这里的 action 修改 */

export interface MoodInput {
  date: string
  emoji: string
  score: number
  tags: string[]
  text: string
  relatedTaskId?: string
}

export interface TaskExtraOptions {
  weekdays?: number[]
  weeklyTarget?: number
  cue?: string
}

export type ToggleResult = 'added' | 'removed' | 'failed'
export type SkipResult = 'skipped' | 'restored' | 'failed'

/** 把今日进度摘要写入原生存储（桌面小组件从 SharedPreferences 读取）并触发即时刷新 */
async function syncWidget(data: AppData, today = todayStr()) {
  try {
    const status = getTodayStatus(data.tasks, data.checkIns, today)
    await Preferences.set({
      key: 'widget',
      value: JSON.stringify({
        completed: status.completed,
        total: status.total,
        streak: getStreak(data.checkIns, today),
        date: today,
      }),
    })
    await refreshWidgetNow()
  } catch {
    /* 网页端无妨；原生端失败也不影响主流程 */
  }
}

function emitGlobalEvent(name: string, detail?: unknown) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(name, { detail }))
}

interface DataContextValue {
  ready: boolean
  readOnly: boolean
  data: AppData
  today: string
  /** 当前在「今日页」选中的查看/补卡日期（默认 today） */
  selectedDate: string
  setSelectedDate: (date: string) => void
  /** 只读时常驻提醒，并保留未经清洗的下载内容 */
  storageWarning: string | null
  downloadRaw: string | null
  dismissStorageWarning: () => void
  /** 轻量级状态提示通知（替代原生 alert） */
  notice: string | null
  notify: (msg: string) => void
  /** 待展示的解锁徽章队列（一次可能连解多个） */
  badgeQueue: BadgeDef[]
  ackBadge: () => void
  /** 导入前自动留存的安全快照摘要 */
  preImportSnapshotMeta: PreImportSnapshotMeta | null
  restorePreImportSnapshot: () => Promise<boolean>
  addTask: (title: string, repeat: Repeat, category?: TaskCategory, extra?: TaskExtraOptions) => Promise<boolean>
  updateTask: (
    id: string,
    patch: {
      title?: string
      repeat?: Repeat
      category?: TaskCategory
      weekdays?: number[]
      weeklyTarget?: number
      cue?: string
    },
  ) => Promise<boolean>
  renameTask: (id: string, title: string) => Promise<boolean>
  moveTask: (id: string, direction: 'up' | 'down') => Promise<boolean>
  deleteTask: (id: string) => Promise<boolean>
  setArchived: (id: string, archived: boolean) => Promise<boolean>
  toggleCheckIn: (taskId: string, targetDate?: string) => Promise<ToggleResult>
  skipCheckIn: (taskId: string, targetDate?: string) => Promise<SkipResult>
  addFocusSession: (input: FocusCredit, activeRaw: string) => Promise<boolean>
  ensureFocusCheckIn: (id: string, date: string, sessionId: string) => Promise<boolean>
  updateFocusReflection: (sessionId: string, reflection: string) => Promise<boolean>
  setWaterCups: (cups: number, targetDate?: string) => Promise<boolean>
  addMoodLog: (input: MoodInput) => Promise<boolean>
  deleteMoodLog: (id: string) => Promise<boolean>
  saveDiary: (input: {
    updatedAt?: number
    id?: string
    date: string
    text: string
    weather?: string
    mood?: string
    tags?: string[]
  }) => Promise<boolean>
  deleteDiary: (id: string) => Promise<boolean>
  saveNote: (input: { id?: string; updatedAt?: number; text: string; color?: string; pinned?: boolean; tags?: string[] }) => Promise<boolean>
  togglePinNote: (id: string) => Promise<boolean>
  deleteNote: (id: string, updatedAt: number) => Promise<boolean>
  setWallpaper: (w: Wallpaper) => Promise<boolean>
  setCustomIcon: (dataUrl: string | null) => Promise<boolean>
  updateSettings: (patch: Partial<AppSettings>) => Promise<boolean>
  importData: (raw: unknown) => Promise<boolean>
  resetData: (mode: 'seed' | 'empty') => Promise<boolean>
}

// undefined 表示「不在 Provider 内」，null 表示「数据仍在加载中」
const DataContext = createContext<DataContextValue | null | undefined>(undefined)

export function DataProvider({ children }: { children: ReactNode }) {
  const initialDay = todayStr()
  const [data, setData] = useState<AppData | null>(null)
  const [today, setToday] = useState(initialDay)
  const [selectedDate, setSelectedDateState] = useState(initialDay)
  const [badgeQueue, setBadgeQueue] = useState<BadgeDef[]>([])
  const [storageWarning, setStorageWarning] = useState<string | null>(null)
  const [downloadRaw, setDownloadRaw] = useState<string | null>(null)
  const [preImportSnapshotMeta, setPreImportSnapshotMeta] = useState<PreImportSnapshotMeta | null>(
    () => storage.getPreImportSnapshotMeta(),
  )
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimer = useRef<number | undefined>(undefined)
  const widgetSyncTimer = useRef<number | undefined>(undefined)
  const dataRef = useRef<AppData | null>(null)
  const todayRef = useRef<string>(initialDay)
  const selectedDateRef = useRef<string>(initialDay)
  const revision = useRef<string | null>(null)
  const readOnly = useRef(false)
  const externalChange = useRef(0)
  const saveChain = useRef<Promise<void>>(Promise.resolve())

  const notify = useCallback((msg: string) => {
    setNotice(msg)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3200)
  }, [])

  /** 原子跨天同步（修复 P1 #9）：无论定时器还是先触发的写入，只要用户原本停留在 today，就同步推进 selectedDate */
  const syncToday = useCallback((nextDay = todayStr()): string => {
    const prevDay = todayRef.current
    if (prevDay !== nextDay) {
      todayRef.current = nextDay
      setToday(nextDay)
      if (selectedDateRef.current === prevDay) {
        selectedDateRef.current = nextDay
        setSelectedDateState(nextDay)
      }
    }
    return nextDay
  }, [])

  const scheduleWidgetSync = useCallback((nextData: AppData, day = todayStr()) => {
    window.clearTimeout(widgetSyncTimer.current)
    widgetSyncTimer.current = window.setTimeout(() => {
      void syncWidget(nextData, day)
    }, 300)
  }, [])

  useEffect(() => {
    return () => {
      window.clearTimeout(noticeTimer.current)
      window.clearTimeout(widgetSyncTimer.current)
    }
  }, [])

  const setSelectedDate = useCallback((d: string) => {
    if (isValidDateKey(d)) {
      selectedDateRef.current = d
      setSelectedDateState(d)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const load = () => {
      try {
        const raw = localStorage.getItem(storage.STORAGE_KEY)
        if (cancelled || (!readOnly.current && dataRef.current && raw === revision.current)) return
        const result = storage.loadData(raw, readOnly.current)
        if (dataRef.current) {
          externalChange.current++
          setBadgeQueue([])
          emitGlobalEvent('xcj:external-change')
        }
        revision.current = readOnly.current ? raw : localStorage.getItem(storage.STORAGE_KEY)
        if (cancelled) return
        const missingBadges = evaluateBadges(result.data)
        const hydrated = missingBadges.length
          ? {
              ...result.data,
              badges: [
                ...result.data.badges,
                ...missingBadges.map((id) => ({ id, unlockedAt: Date.now() })),
              ],
            }
          : result.data
        dataRef.current = hydrated
        setData(hydrated)
        const warning = result.corruptRaw !== undefined
          ? '只读模式下无法解析原记录，请先下载原始数据。'
          : storage.READ_ONLY_WARNING
        setStorageWarning(readOnly.current ? warning : result.warning ?? null)
        setDownloadRaw(readOnly.current ? raw : result.corruptRaw ?? null)
        setPreImportSnapshotMeta(storage.getPreImportSnapshotMeta())
        if (!readOnly.current) void syncWidget(hydrated)
      } catch (error) {
        if (cancelled) return
        const fallback = storage.emptyData()
        dataRef.current = fallback
        setData(fallback)
        setStorageWarning((error as Error).message || '数据读取失败，已进入安全模式。')
      }
    }
    const refresh = () => {
      if (readOnly.current) return load()
      void storage.withWriteLock(load).catch(() => {
        if (cancelled) return
        readOnly.current = true
        window.clearTimeout(widgetSyncTimer.current)
        load()
      })
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === storage.STORAGE_KEY || event.key === null) refresh()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('xcj:reload', refresh)
    refresh()
    return () => {
      cancelled = true
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('xcj:reload', refresh)
    }
  }, [])

  // 跨天后自动刷新所有以 today 为基准的派生数据；回到前台时也会补一次检查。
  useEffect(() => {
    let timer: number | undefined
    let appListener: { remove: () => Promise<void> } | undefined
    let disposed = false
    const refresh = () => {
      syncToday(todayStr())
    }
    const scheduleMidnight = () => {
      window.clearTimeout(timer)
      const now = new Date()
      const next = new Date(now)
      next.setHours(24, 0, 0, 0)
      timer = window.setTimeout(() => {
        refresh()
        scheduleMidnight()
      }, Math.max(1000, next.getTime() - now.getTime()))
    }
    const onVisible = () => {
      if (document.hidden) return
      refresh()
      scheduleMidnight()
    }
    scheduleMidnight()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) return
        refresh()
        scheduleMidnight()
      }).then((handle) => {
        if (disposed) void handle.remove()
        else appListener = handle
      })
    }
    return () => {
      disposed = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      void appListener?.remove()
    }
  }, [syncToday])

  // 跨天/回前台时，小组件即使没有新操作也要从“昨天”切到今天。
  useEffect(() => {
    if (!readOnly.current && dataRef.current) void syncWidget(dataRef.current, today)
  }, [today])

  /** 统一提交入口：串行写入，避免连续点击时后一次覆盖前一次；返回 null 表示业务校验未通过不落库 */
  const commit = useCallback(
    async (
      updater: (current: AppData) => AppData | null,
      announceBadges = true,
      mode: storage.WriteMode = 'edit',
      activeRaw?: string,
    ): Promise<boolean> => {
      if (readOnly.current) {
        notify(storage.READ_ONLY_WARNING)
        return false
      }
      const seen = externalChange.current
      let succeeded = false
      const run = () => storage.withWriteLock(() => {
        if (readOnly.current) throw new Error(storage.READ_ONLY_WARNING)
        const current = dataRef.current
        if (!current) return
        // 另一个标签已结算、暂停或取消时，旧计时器只需同步，无需弹出写冲突。
        if (activeRaw && localStorage.getItem(storage.FOCUS_ACTIVE_KEY) !== activeRaw) return
        if (seen !== externalChange.current) throw new Error('记录已更新，请核对后重试。')
        storage.assertCurrent(revision.current)
        const updated = updater(current)
        if (!updated) return
        let next = updated
        const newIds = evaluateBadges(next)
        if (newIds.length) {
          next = {
            ...next,
            badges: [...next.badges, ...newIds.map((id) => ({ id, unlockedAt: Date.now() }))],
          }
        }
        revision.current = storage.writeData(next, revision.current, mode, current)
        if (mode !== 'edit') {
          setBadgeQueue([])
          setPreImportSnapshotMeta(storage.getPreImportSnapshotMeta())
          emitGlobalEvent('xcj:data-reset')
        }
        if (activeRaw) {
          try { localStorage.removeItem(storage.FOCUS_ACTIVE_KEY) } catch { /* 恢复时按 ID 去重 */ }
        }
        dataRef.current = next
        setData(next)
        if (newIds.length) {
          setBadgeQueue((q) => (announceBadges ? [...q, ...newIds.map((id) => BADGE_MAP[id])] : q))
        }
        const currentDay = syncToday(todayStr())
        if (next.tasks !== current.tasks || next.checkIns !== current.checkIns) {
          scheduleWidgetSync(next, currentDay)
        }
        succeeded = true
      }).catch((error) => {
        emitGlobalEvent('xcj:reload')
        notify(error?.message || '保存失败，请稍后再试。')
      })
      const queued = saveChain.current.then(run, run)
      saveChain.current = queued
      await queued
      return succeeded
    },
    [notify, scheduleWidgetSync, syncToday],
  )

  const addTask = useCallback(
    async (title: string, repeat: Repeat, category: TaskCategory = 'life', extra?: TaskExtraOptions) => {
      const clean = title.trim().slice(0, 60)
      if (!clean) return false
      const cleanCue = extra?.cue?.trim().slice(0, 40) || undefined
      const weekdays =
        repeat === 'weekdays'
          ? (extra?.weekdays && extra.weekdays.length > 0 ? [...new Set(extra.weekdays)].sort((a, b) => a - b) : [1, 2, 3, 4, 5])
          : undefined
      const weeklyTarget =
        repeat === 'weekly_target'
          ? Math.min(7, Math.max(1, Math.round(extra?.weeklyTarget ?? 3)))
          : undefined
      return commit((current) => {
        const task: Task = {
          id: uid(),
          title: clean,
          repeat,
          category,
          ...(weekdays ? { weekdays } : {}),
          ...(weeklyTarget ? { weeklyTarget } : {}),
          ...(cleanCue ? { cue: cleanCue } : {}),
          createdAt: Date.now(),
          archived: false,
        }
        return { ...current, tasks: [...current.tasks, task] }
      })
    },
    [commit],
  )

  const updateTask = useCallback(
    async (
      id: string,
      patch: {
        title?: string
        repeat?: Repeat
        category?: TaskCategory
        weekdays?: number[]
        weeklyTarget?: number
        cue?: string
      },
    ) => {
      const cleanTitle = patch.title !== undefined ? patch.title.trim().slice(0, 60) : undefined
      if (cleanTitle !== undefined && !cleanTitle) return false
      return commit((current) => ({
        ...current,
        tasks: current.tasks.map((t) => {
          if (t.id !== id) return t
          const nextRepeat = patch.repeat ?? t.repeat
          const next: Task = {
            ...t,
            ...(cleanTitle !== undefined ? { title: cleanTitle } : {}),
            repeat: nextRepeat,
            ...(patch.category !== undefined ? { category: patch.category } : {}),
          }
          if (nextRepeat === 'weekdays') {
            const wd = patch.weekdays ?? t.weekdays ?? [1, 2, 3, 4, 5]
            next.weekdays = wd.length > 0 ? [...new Set(wd)].sort((a, b) => a - b) : [1, 2, 3, 4, 5]
            delete next.weeklyTarget
          } else if (nextRepeat === 'weekly_target') {
            next.weeklyTarget = Math.min(7, Math.max(1, Math.round(patch.weeklyTarget ?? t.weeklyTarget ?? 3)))
            delete next.weekdays
          } else {
            delete next.weekdays
            delete next.weeklyTarget
          }
          if (patch.cue !== undefined) {
            const cleanCue = patch.cue.trim().slice(0, 40)
            if (cleanCue) next.cue = cleanCue
            else delete next.cue
          }
          return next
        }),
      }))
    },
    [commit],
  )

  const renameTask = useCallback(async (id: string, title: string) => {
    return updateTask(id, { title })
  }, [updateTask])

  /** 在非归档任务中上下微调展示顺序 */
  const moveTask = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      return commit((current) => {
        const activeIndices = current.tasks
          .map((t, idx) => (!t.archived ? idx : -1))
          .filter((idx) => idx >= 0)
        const pos = activeIndices.findIndex((idx) => current.tasks[idx].id === id)
        if (pos < 0) return null
        const targetPos = direction === 'up' ? pos - 1 : pos + 1
        if (targetPos < 0 || targetPos >= activeIndices.length) return null
        const fromIdx = activeIndices[pos]
        const toIdx = activeIndices[targetPos]
        const nextTasks = [...current.tasks]
        const temp = nextTasks[fromIdx]
        nextTasks[fromIdx] = nextTasks[toIdx]
        nextTasks[toIdx] = temp
        return { ...current, tasks: nextTasks }
      }, false)
    },
    [commit],
  )

  /** 彻底删除任务：同步级联清理该任务的打卡记录，并通知 FocusContext 清理失效任务关联 */
  const deleteTask = useCallback(
    async (id: string) => {
      const ok = await commit((current) => ({
        ...current,
        tasks: current.tasks.filter((t) => t.id !== id),
        checkIns: current.checkIns.filter((c) => c.taskId !== id),
        moodLogs: current.moodLogs.map((m) => {
          if (m.relatedTaskId !== id) return m
          const { relatedTaskId: _removed, ...rest } = m
          return rest
        }),
        focusSessions: (current.focusSessions ?? []).map((s) => {
          if (s.taskId !== id) return s
          const { taskId: _removed, ...rest } = s
          return rest
        }),
      }))
      if (ok) emitGlobalEvent('xcj:task-deleted', { taskId: id })
      return ok
    },
    [commit],
  )

  const setArchived = useCallback(async (id: string, archived: boolean) => {
    return commit((current) => ({
      ...current,
      tasks: current.tasks.map((t) => (t.id === id ? { ...t, archived } : t)),
    }))
  }, [commit])

  /** 打卡切换（修复 P0 #2 校验任务存在且未归档，修复 P1 #9 跨天同步） */
  const toggleCheckIn = useCallback(
    async (taskId: string, targetDate?: string): Promise<ToggleResult> => {
      let result: ToggleResult = 'failed'
      const currentDay = syncToday(todayStr())
      const dateToUse = targetDate && isValidDateKey(targetDate) ? targetDate : selectedDateRef.current || currentDay
      const ok = await commit((current) => {
        const task = current.tasks.find((t) => t.id === taskId)
        if (!task) return null
        const existing = current.checkIns.find((c) => c.taskId === taskId && c.date === dateToUse)
        if (existing && !isSkippedCheckIn(existing)) {
          result = 'removed'
          return {
            ...current,
            checkIns: current.checkIns.filter((c) => !(c.taskId === taskId && c.date === dateToUse)),
          }
        }
        // 新增打卡仅允许未归档的有效任务（防止后台专注结算或已删任务写入孤儿记录）
        if (task.archived) return null
        result = 'added'
        const filtered = existing
          ? current.checkIns.filter((c) => !(c.taskId === taskId && c.date === dateToUse))
          : current.checkIns
        return {
          ...current,
          checkIns: [...filtered, { id: uid(), taskId, date: dateToUse, completedAt: Date.now(), status: 'done' }],
        }
      })
      return ok ? result : 'failed'
    },
    [commit, syncToday],
  )

  /** 温和休整（Skip）：保留连胜与习惯强度，不扣分也不虚增 XP */
  const skipCheckIn = useCallback(
    async (taskId: string, targetDate?: string): Promise<SkipResult> => {
      let result: SkipResult = 'failed'
      const currentDay = syncToday(todayStr())
      const dateToUse = targetDate && isValidDateKey(targetDate) ? targetDate : selectedDateRef.current || currentDay
      const ok = await commit((current) => {
        const task = current.tasks.find((t) => t.id === taskId)
        if (!task) return null
        const existing = current.checkIns.find((c) => c.taskId === taskId && c.date === dateToUse)
        if (existing && isSkippedCheckIn(existing)) {
          result = 'restored'
          return {
            ...current,
            checkIns: current.checkIns.filter((c) => !(c.taskId === taskId && c.date === dateToUse)),
          }
        }
        if (task.archived) return null
        result = 'skipped'
        const filtered = existing
          ? current.checkIns.filter((c) => !(c.taskId === taskId && c.date === dateToUse))
          : current.checkIns
        return {
          ...current,
          checkIns: [...filtered, { id: uid(), taskId, date: dateToUse, completedAt: Date.now(), status: 'skipped' }],
        }
      }, false)
      return ok ? result : 'failed'
    },
    [commit, syncToday],
  )

  const addFocusSession = useCallback(
    (credit: FocusCredit, activeRaw: string) =>
      commit(current => applyFocus(current, credit), true, 'edit', activeRaw),
    [commit],
  )

  const ensureFocusCheckIn = useCallback(
    (id: string, date: string, sessionId: string) => commit((current) => {
      if (!current.focusSessions?.some(s => s.id === sessionId && s.taskId === id && s.date === date)) return null
      return ensureDone(current, id, date, Date.now())
    }),
    [commit],
  )

  const updateFocusReflection = useCallback(
    async (sessionId: string, reflection: string) => {
      const clean = reflection.trim().slice(0, 200)
      if (!clean) return false
      return commit((current) => ({
        ...current,
        focusSessions: (current.focusSessions ?? []).map((s) =>
          s.id === sessionId ? { ...s, reflection: clean } : s,
        ),
      }), false)
    },
    [commit],
  )

  const setWaterCups = useCallback(
    async (cups: number, targetDate?: string) => {
      const currentDay = syncToday(todayStr())
      const date = targetDate && isValidDateKey(targetDate) ? targetDate : selectedDateRef.current || currentDay
      const clamped = Math.min(MAX_WATER_CUPS, Math.max(0, Math.round(cups)))
      return commit((current) => {
        const nextWater = { ...(current.waterLogs ?? {}) }
        if (clamped <= 0) delete nextWater[date]
        else nextWater[date] = clamped
        return { ...current, waterLogs: nextWater }
      })
    },
    [commit, syncToday],
  )

  const addMoodLog = useCallback(async (input: MoodInput) => {
    return commit((current) => {
      const validRelated = input.relatedTaskId && current.tasks.some((t) => t.id === input.relatedTaskId)
        ? input.relatedTaskId
        : undefined
      const log: MoodLog = {
        id: uid(),
        createdAt: Date.now(),
        date: input.date,
        emoji: input.emoji,
        score: input.score,
        tags: input.tags,
        text: input.text,
        ...(validRelated ? { relatedTaskId: validRelated } : {}),
      }
      const merged = new Set(current.settings.customTags)
      for (const t of input.tags) if (!DEFAULT_TAGS.includes(t)) merged.add(t)
      return {
        ...current,
        moodLogs: [log, ...current.moodLogs],
        settings: { ...current.settings, customTags: [...merged] },
      }
    })
  }, [commit])

  const deleteMoodLog = useCallback(async (id: string) => {
    return commit((current) => ({ ...current, moodLogs: current.moodLogs.filter((m) => m.id !== id) }))
  }, [commit])

  /** 日记：新建或编辑（自动提取 #标签） */
  const saveDiary = useCallback(
    async (input: { id?: string; updatedAt?: number; date: string; text: string; weather?: string; mood?: string; tags?: string[] }) => {
      const text = input.text.trim()
      if (!text) return false
      const tags = mergeTags(input.tags, text)
      return commit((current) => {
        const now = Date.now()
        let diaries: DiaryEntry[]
        if (input.id) {
          const existing = current.diaries.find(item => item.id === input.id)
          if (!existing || existing.updatedAt !== input.updatedAt) throw new Error('原文已更改或删除。请复制草稿后重新打开。')
          diaries = current.diaries.map((d) =>
            d.id === input.id
              ? {
                  ...d,
                  date: input.date,
                  text,
                  weather: input.weather,
                  mood: input.mood,
                  tags: tags.length ? tags : undefined,
                  updatedAt: Math.max(now, existing.updatedAt + 1),
                }
              : d,
          )
        } else {
          diaries = [
            ...current.diaries,
            {
              id: uid(),
              date: input.date,
              text,
              weather: input.weather,
              mood: input.mood,
              ...(tags.length ? { tags } : {}),
              createdAt: now,
              updatedAt: now,
            },
          ]
        }
        return { ...current, diaries }
      })
    },
    [commit],
  )

  const deleteDiary = useCallback(async (id: string) => {
    return commit((current) => ({ ...current, diaries: current.diaries.filter((d) => d.id !== id) }))
  }, [commit])

  /** 便签：新建或编辑（自动提取 #标签）；不指定颜色时随机取色 */
  const saveNote = useCallback(
    async (input: { id?: string; updatedAt?: number; text: string; color?: string; pinned?: boolean; tags?: string[] }) => {
      const text = input.text.trim()
      if (!text) return false
      const tags = mergeTags(input.tags, text)
      return commit((current) => {
        const now = Date.now()
        let notes: Note[]
        if (input.id) {
          const existing = current.notes.find(item => item.id === input.id)
          if (!existing || existing.updatedAt !== input.updatedAt) throw new Error('原文已更改或删除。请复制草稿后重新打开。')
          notes = current.notes.map((n) =>
            n.id === input.id
              ? {
                  ...n,
                  text,
                  color: input.color ?? n.color,
                  pinned: input.pinned ?? n.pinned,
                  tags: tags.length ? tags : undefined,
                  updatedAt: Math.max(now, existing.updatedAt + 1),
                }
              : n,
          )
        } else {
          const color = input.color ?? NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)].id
          notes = [
            ...current.notes,
            {
              id: uid(),
              text,
              color,
              pinned: input.pinned ?? false,
              ...(tags.length ? { tags } : {}),
              createdAt: now,
              updatedAt: now,
            },
          ]
        }
        return { ...current, notes }
      })
    },
    [commit],
  )

  const togglePinNote = useCallback(
    async (id: string) => {
      return commit((current) => ({
        ...current,
        notes: current.notes.map((n) => (n.id === id ? { ...n, pinned: !n.pinned, updatedAt: Math.max(Date.now(), n.updatedAt + 1) } : n)),
      }))
    },
    [commit],
  )

  const deleteNote = useCallback(async (id: string, updatedAt: number) => {
    return commit((current) => {
      if (!current.notes.some(n => n.id === id && n.updatedAt === updatedAt)) {
        throw new Error('便签已更改或删除，请核对最新内容。')
      }
      return { ...current, notes: current.notes.filter(n => n.id !== id) }
    })
  }, [commit])

  const setWallpaper = useCallback(async (w: Wallpaper) => {
    return commit((current) => ({ ...current, settings: { ...current.settings, wallpaper: w } }))
  }, [commit])

  /** 自定义 App 图标：传 null 清除恢复默认 */
  const setCustomIcon = useCallback(async (dataUrl: string | null) => {
    return commit((current) => {
      const settings = { ...current.settings }
      if (dataUrl) settings.customIcon = dataUrl
      else delete settings.customIcon
      return { ...current, settings }
    })
  }, [commit])

  /** 通用设置更新（主题 / 提醒 / 卡片不透明度等） */
  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    return commit((current) => ({ ...current, settings: { ...current.settings, ...patch } }))
  }, [commit])

  const importData = useCallback(async (raw: unknown) => {
    try {
      const next = storage.normalizeBackup(raw)
      return await commit(() => next, false, 'import')
    } catch (error) {
      notify((error as Error).message || '备份文件格式无法识别')
      return false
    }
  }, [commit, notify])

  const restorePreImportSnapshot = useCallback(async () => {
    const ok = await commit(() => {
      const snapshot = storage.loadPreImportSnapshot()
      if (!snapshot) throw new Error('快照缺失或损坏，未更改当前记录。')
      return snapshot
    }, false, 'restore')
    if (ok) notify(preImportSnapshotMeta?.strippedMedia
      ? '已恢复导入前记录，快照因空间限制未包含自定义图片'
      : '已恢复到导入前的数据状态')
    return ok
  }, [commit, notify, preImportSnapshotMeta])

  const resetData = useCallback(
    async (mode: 'seed' | 'empty') => {
      const ok = await commit(
        (current) =>
          mode === 'seed'
            ? { ...storage.createSeedData(), settings: current.settings }
            : storage.emptyData(current.settings),
        false, 'reset',
      )
      return ok
    },
    [commit],
  )

  const ackBadge = useCallback(() => setBadgeQueue((q) => q.slice(1)), [])
  const dismissStorageWarning = useCallback(() => setStorageWarning(null), [])

  const value: DataContextValue | null = data
    ? {
        ready: true,
        readOnly: readOnly.current,
        data,
        today,
        selectedDate,
        setSelectedDate,
        storageWarning,
        downloadRaw,
        dismissStorageWarning,
        notice,
        notify,
        badgeQueue,
        ackBadge,
        preImportSnapshotMeta,
        restorePreImportSnapshot,
        addTask,
        updateTask,
        renameTask,
        moveTask,
        deleteTask,
        setArchived,
        toggleCheckIn,
        skipCheckIn,
        addFocusSession,
        ensureFocusCheckIn,
        updateFocusReflection,
        setWaterCups,
        addMoodLog,
        deleteMoodLog,
        saveDiary,
        deleteDiary,
        saveNote,
        togglePinNote,
        deleteNote,
        setWallpaper,
        setCustomIcon,
        updateSettings,
        importData,
        resetData,
      }
    : null

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataContextValue | null {
  const ctx = useContext(DataContext)
  if (ctx === undefined) throw new Error('useData 必须在 DataProvider 内使用')
  return ctx
}
