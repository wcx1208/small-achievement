import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Preferences } from '@capacitor/preferences'
import type {
  AppData,
  AppIconPreset,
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
import {
  deleteWallpaperRef,
  gcUnusedWallpapers,
  getWallpaperMediaMeta,
  isIdbWallpaperRef,
  loadWallpaperBlob,
  saveWallpaperBlob,
  saveWallpaperDataUrl,
  type WallpaperMediaMeta,
} from '../storage/mediaStore'
import { getNativeIconState, isValidAppIconPreset, switchNativePresetIcon } from '../plugins/appIcon'
import { BADGE_MAP, evaluateBadges } from '../data/badges'
import type { BadgeDef } from '../data/badges'
import { DEFAULT_TAGS, NOTE_COLORS } from '../data/presets'
import { getStreak, getTodayStatus, isSkippedCheckIn, MAX_WATER_CUPS } from '../lib/stats'
import { isValidDateKey, todayStr } from '../lib/date'
import { mergeTags } from '../lib/tags'
import { refreshWidgetNow } from '../plugins/widget'
import { applyFocus, ensureDone, type FocusCredit } from './focusCredit'
import type {
  GoalDraft,
  LongTermGoal,
  PlanItem,
  PlanItemDraft,
} from '../features/plan/types'
import {
  diffDays,
  hasDuplicatePlan,
  isGoalColor,
  isPlanSlot,
  isValidTimeKey,
  postponePlanToNextDay,
  timeToMinutes,
} from '../features/plan/planLogic'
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
  savePlan: (draft: PlanItemDraft) => Promise<boolean>
  addPlansBatch: (items: PlanItem[]) => Promise<{ ok: boolean; added: number }>
  togglePlanCompleted: (id: string) => Promise<boolean>
  postponePlanToTomorrow: (id: string) => Promise<boolean>
  deletePlan: (id: string) => Promise<boolean>
  saveGoal: (draft: GoalDraft) => Promise<boolean>
  setGoalArchived: (id: string, archived: boolean) => Promise<boolean>
  deleteGoal: (id: string) => Promise<boolean>
  setWallpaper: (w: Wallpaper) => Promise<boolean>
  setWallpaperBlob: (
    blob: Blob,
    meta?: { width?: number; height?: number; original?: boolean },
    opacity?: number,
  ) => Promise<boolean>
  setAppIconPreset: (preset: AppIconPreset) => Promise<{ ok: boolean; message?: string }>
  setCustomIcon: (dataUrl: string | null) => Promise<boolean>
  wallpaperMediaUrl: string | null
  wallpaperMediaMeta: WallpaperMediaMeta | null
  updateSettings: (patch: Partial<AppSettings>) => Promise<boolean>
  importData: (raw: unknown, opts?: { wallpaperDataUrl?: string; wallpaperOpacity?: number; onWallpaperFallback?: () => void }) => Promise<boolean>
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
  const [wallpaperMediaUrl, setWallpaperMediaUrl] = useState<string | null>(null)
  const [wallpaperMediaMeta, setWallpaperMediaMeta] = useState<WallpaperMediaMeta | null>(null)
  const [wallpaperReloadTick, setWallpaperReloadTick] = useState(0)
  const activeObjectUrlRef = useRef<string | null>(null)
  const migratingWallpaperRef = useRef(false)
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
        if (Capacitor.isNativePlatform() && (mode === 'import' || mode === 'restore')) {
          const nextSettings = { ...next.settings }
          if (current.settings.appIconPreset) nextSettings.appIconPreset = current.settings.appIconPreset
          else delete nextSettings.appIconPreset
          next = { ...next, settings: nextSettings }
        }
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

  // 高清壁纸加载与旧版 dataURL 自动无损迁移至 IndexedDB
  const wallpaperSetting = data?.settings.wallpaper
  useEffect(() => {
    let cancelled = false
    const revokePrev = () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current)
        activeObjectUrlRef.current = null
      }
    }

    if (!wallpaperSetting || wallpaperSetting.type !== 'image') {
      revokePrev()
      setWallpaperMediaUrl(null)
      setWallpaperMediaMeta(null)
      return
    }

    if (isIdbWallpaperRef(wallpaperSetting.value)) {
      const ref = wallpaperSetting.value
      void Promise.all([loadWallpaperBlob(ref), getWallpaperMediaMeta(ref)]).then(([blob, meta]) => {
        if (cancelled) return
        revokePrev()
        if (blob) {
          const url = URL.createObjectURL(blob)
          activeObjectUrlRef.current = url
          setWallpaperMediaUrl(url)
          setWallpaperMediaMeta(meta)
        } else {
          setWallpaperMediaUrl(null)
          setWallpaperMediaMeta(null)
        }
      })
      return () => {
        cancelled = true
      }
    }

    // 向后兼容旧版 localStorage data:image/... 壁纸：立即展示并后台迁移进 IndexedDB（不可变新键，失败即回收）
    if (wallpaperSetting.value.startsWith('data:image/')) {
      revokePrev()
      setWallpaperMediaUrl(wallpaperSetting.value)
      if (!readOnly.current && !migratingWallpaperRef.current) {
        migratingWallpaperRef.current = true
        const legacyDataUrl = wallpaperSetting.value
        const legacyOpacity = wallpaperSetting.opacity ?? 1
        void saveWallpaperDataUrl(legacyDataUrl, { original: false })
          .then(async ({ ref, meta }) => {
            if (cancelled) {
              await deleteWallpaperRef(ref)
              return
            }
            const ok = await commit((current) => {
              if (current.settings.wallpaper.type !== 'image' || current.settings.wallpaper.value !== legacyDataUrl) {
                return null
              }
              return {
                ...current,
                settings: {
                  ...current.settings,
                  wallpaper: { type: 'image', value: ref, opacity: legacyOpacity },
                },
              }
            }, false)
            if (ok) {
              setWallpaperMediaMeta(meta)
            } else {
              await deleteWallpaperRef(ref)
            }
          })
          .catch(() => {
            /* 若环境禁用 IndexedDB 则静默保留旧 dataURL */
          })
          .finally(() => {
            migratingWallpaperRef.current = false
          })
      }
    }

    return () => {
      cancelled = true
    }
  }, [wallpaperSetting, wallpaperReloadTick, commit])

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current)
        activeObjectUrlRef.current = null
      }
    }
  }, [])

  // 原生端启动时对齐当前真实启用的桌面图标 alias（确保 UI 与桌面一致）
  const hasHydrated = Boolean(data)
  useEffect(() => {
    if (!hasHydrated || !Capacitor.isNativePlatform()) return
    let cancelled = false
    void getNativeIconState().then((state) => {
      if (cancelled || !state || !isValidAppIconPreset(state.activePreset)) return
      const currentPreset = dataRef.current?.settings.appIconPreset ?? 'default'
      if (currentPreset !== state.activePreset && !readOnly.current) {
        void commit((current) => ({
          ...current,
          settings: { ...current.settings, appIconPreset: state.activePreset },
        }), false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [hasHydrated, commit])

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

  /** 计划模式：新建或编辑单条安排 */
  const savePlan = useCallback(async (draft: PlanItemDraft) => {
    const cleanTitle = draft.title.trim().slice(0, 60)
    if (!cleanTitle || !isValidDateKey(draft.date)) return false
    const isExact = draft.precision === 'exact'
    if (isExact) {
      if (!isValidTimeKey(draft.startTime) || !isValidTimeKey(draft.endTime)) return false
      if ((timeToMinutes(draft.endTime) ?? 0) <= (timeToMinutes(draft.startTime) ?? 0)) return false
    }
    const cleanNote = draft.note?.trim().slice(0, 300) || undefined
    return commit((current) => {
      const existingPlans = current.plans ?? []
      const goals = current.longGoals ?? []
      const validGoalId = draft.goalId && goals.some((g) => g.id === draft.goalId) ? draft.goalId : undefined
      const now = Date.now()
      const slot = !isExact ? (isPlanSlot(draft.slot) ? draft.slot : 'anytime') : undefined
      if (draft.id) {
        const idx = existingPlans.findIndex((p) => p.id === draft.id)
        if (idx < 0) return null
        const prev = existingPlans[idx]
        const updated: PlanItem = {
          id: prev.id,
          title: cleanTitle,
          date: draft.date,
          precision: isExact ? 'exact' : 'flexible',
          ...(isExact ? { startTime: draft.startTime, endTime: draft.endTime } : { slot }),
          ...(validGoalId ? { goalId: validGoalId } : {}),
          ...(cleanNote ? { note: cleanNote } : {}),
          completed: prev.completed,
          ...(prev.completed && prev.completedAt ? { completedAt: prev.completedAt } : {}),
          createdAt: prev.createdAt,
        }
        const nextPlans = [...existingPlans]
        nextPlans[idx] = updated
        return { ...current, plans: nextPlans }
      }
      const created: PlanItem = {
        id: uid(),
        title: cleanTitle,
        date: draft.date,
        precision: isExact ? 'exact' : 'flexible',
        ...(isExact ? { startTime: draft.startTime, endTime: draft.endTime } : { slot }),
        ...(validGoalId ? { goalId: validGoalId } : {}),
        ...(cleanNote ? { note: cleanNote } : {}),
        completed: false,
        createdAt: now,
      }
      return { ...current, plans: [...existingPlans, created] }
    }, false)
  }, [commit])

  /** 计划模式：批量铺排（再次防重与校验外键） */
  const addPlansBatch = useCallback(async (items: PlanItem[]) => {
    if (items.length === 0) return { ok: false, added: 0 }
    let added = 0
    const ok = await commit((current) => {
      const existingPlans = current.plans ?? []
      const goals = current.longGoals ?? []
      const goalIds = new Set(goals.map((g) => g.id))
      const next = [...existingPlans]
      const now = Date.now()
      let idx = 0
      for (const item of items) {
        const cleanTitle = item.title.trim().slice(0, 60)
        if (!cleanTitle || !isValidDateKey(item.date)) continue
        const isExact = item.precision === 'exact' && isValidTimeKey(item.startTime) && isValidTimeKey(item.endTime) &&
          (timeToMinutes(item.endTime!) ?? 0) > (timeToMinutes(item.startTime!) ?? 0)
        const candidate: PlanItem = {
          id: uid(),
          title: cleanTitle,
          date: item.date,
          precision: isExact ? 'exact' : 'flexible',
          ...(isExact
            ? { startTime: item.startTime, endTime: item.endTime }
            : { slot: isPlanSlot(item.slot) ? item.slot : 'anytime' }),
          ...(item.goalId && goalIds.has(item.goalId) ? { goalId: item.goalId } : {}),
          ...(item.note?.trim() ? { note: item.note.trim().slice(0, 300) } : {}),
          completed: false,
          createdAt: now + idx,
        }
        idx++
        if (hasDuplicatePlan(next, candidate)) continue
        next.push(candidate)
        added++
      }
      if (added === 0) return null
      return { ...current, plans: next }
    }, false)
    return { ok, added }
  }, [commit])

  const togglePlanCompleted = useCallback(async (id: string) => {
    return commit((current) => {
      const plans = current.plans ?? []
      if (!plans.some((p) => p.id === id)) return null
      const now = Date.now()
      return {
        ...current,
        plans: plans.map((p) => {
          if (p.id !== id) return p
          const nextDone = !p.completed
          if (nextDone) return { ...p, completed: true, completedAt: now }
          const { completedAt: _dropped, ...rest } = p
          return { ...rest, completed: false }
        }),
      }
    }, false)
  }, [commit])

  const postponePlanToTomorrow = useCallback(async (id: string) => {
    return commit((current) => {
      const plans = current.plans ?? []
      if (!plans.some((p) => p.id === id)) return null
      return {
        ...current,
        plans: plans.map((p) => (p.id === id ? postponePlanToNextDay(p) : p)),
      }
    }, false)
  }, [commit])

  const deletePlan = useCallback(async (id: string) => {
    return commit((current) => {
      const plans = current.plans ?? []
      if (!plans.some((p) => p.id === id)) return null
      return { ...current, plans: plans.filter((p) => p.id !== id) }
    }, false)
  }, [commit])

  const saveGoal = useCallback(async (draft: GoalDraft) => {
    const cleanTitle = draft.title.trim().slice(0, 40)
    if (!cleanTitle || !isValidDateKey(draft.startDate)) return false
    const cleanTarget = draft.targetDate && isValidDateKey(draft.targetDate) && diffDays(draft.startDate, draft.targetDate) >= 0
      ? draft.targetDate
      : undefined
    const cleanNote = draft.note?.trim().slice(0, 240) || undefined
    const color = isGoalColor(draft.color) ? draft.color : 'orange'
    return commit((current) => {
      const goals = current.longGoals ?? []
      if (draft.id) {
        if (!goals.some((g) => g.id === draft.id)) return null
        return {
          ...current,
          longGoals: goals.map((g) => {
            if (g.id !== draft.id) return g
            const next: LongTermGoal = {
              id: g.id,
              title: cleanTitle,
              color,
              startDate: draft.startDate,
              ...(cleanTarget ? { targetDate: cleanTarget } : {}),
              ...(cleanNote ? { note: cleanNote } : {}),
              createdAt: g.createdAt,
              archived: g.archived,
            }
            return next
          }),
        }
      }
      const created: LongTermGoal = {
        id: uid(),
        title: cleanTitle,
        color,
        startDate: draft.startDate,
        ...(cleanTarget ? { targetDate: cleanTarget } : {}),
        ...(cleanNote ? { note: cleanNote } : {}),
        createdAt: Date.now(),
        archived: false,
      }
      return { ...current, longGoals: [...goals, created] }
    }, false)
  }, [commit])

  const setGoalArchived = useCallback(async (id: string, archived: boolean) => {
    return commit((current) => {
      const goals = current.longGoals ?? []
      if (!goals.some((g) => g.id === id)) return null
      return {
        ...current,
        longGoals: goals.map((g) => (g.id === id ? { ...g, archived } : g)),
      }
    }, false)
  }, [commit])

  /** 删除目标时保留原排程为独立安排，仅移除关联 goalId */
  const deleteGoal = useCallback(async (id: string) => {
    return commit((current) => {
      const goals = current.longGoals ?? []
      if (!goals.some((g) => g.id === id)) return null
      const plans = (current.plans ?? []).map((p) => {
        if (p.goalId !== id) return p
        const { goalId: _removed, ...rest } = p
        return rest
      })
      return {
        ...current,
        longGoals: goals.filter((g) => g.id !== id),
        plans,
      }
    }, false)
  }, [commit])

  const collectActiveWallpaperRefs = useCallback((current: AppData | null): string[] => {
    const refs: string[] = []
    if (current?.settings.wallpaper.type === 'image' && isIdbWallpaperRef(current.settings.wallpaper.value)) {
      refs.push(current.settings.wallpaper.value)
    }
    const snap = storage.loadPreImportSnapshot()
    if (snap?.settings.wallpaper.type === 'image' && isIdbWallpaperRef(snap.settings.wallpaper.value)) {
      refs.push(snap.settings.wallpaper.value)
    }
    return refs
  }, [])

  const setWallpaper = useCallback(async (w: Wallpaper) => {
    const ok = await commit((current) => ({ ...current, settings: { ...current.settings, wallpaper: w } }))
    if (ok && w.type === 'preset') {
      void gcUnusedWallpapers(collectActiveWallpaperRefs(dataRef.current)).then(() => {
        setWallpaperMediaMeta(null)
        setWallpaperReloadTick((t) => t + 1)
      })
    }
    return ok
  }, [commit, collectActiveWallpaperRefs])

  /** 高清壁纸采用不可变键保存至 IndexedDB：先落新图再提交引用，失败回收新图，提交成功再 GC 无引用旧图 */
  const setWallpaperBlob = useCallback(
    async (
      blob: Blob,
      meta?: { width?: number; height?: number; original?: boolean },
      opacity = 1,
    ) => {
      if (readOnly.current) {
        notify(storage.READ_ONLY_WARNING)
        return false
      }
      let saved: { ref: string; meta: WallpaperMediaMeta }
      try {
        saved = await saveWallpaperBlob(blob, meta)
      } catch (error) {
        notify((error as Error).message || '高清壁纸保存失败，请检查设备存储空间')
        return false
      }
      const nextOpacity = Math.min(1, Math.max(0.3, opacity))
      const ok = await commit((current) => ({
        ...current,
        settings: {
          ...current.settings,
          wallpaper: { type: 'image', value: saved.ref, opacity: nextOpacity },
        },
      }))
      if (ok) {
        setWallpaperMediaMeta(saved.meta)
        setWallpaperReloadTick((t) => t + 1)
        void gcUnusedWallpapers(collectActiveWallpaperRefs(dataRef.current))
      } else {
        await deleteWallpaperRef(saved.ref)
      }
      return ok
    },
    [commit, notify, collectActiveWallpaperRefs],
  )

  /** 切换预设桌面图标（Android 原生通过 activity-alias 真切换桌面主图标） */
  const setAppIconPreset = useCallback(
    async (preset: AppIconPreset): Promise<{ ok: boolean; message?: string }> => {
      const nativeRes = await switchNativePresetIcon(preset)
      if (!nativeRes.ok) {
        notify(nativeRes.message || '切换桌面图标失败')
        return nativeRes
      }
      const saved = await commit((current) => ({
        ...current,
        settings: { ...current.settings, appIconPreset: preset },
      }))
      return saved ? { ok: true } : { ok: false, message: '图标设置未能保存' }
    },
    [commit, notify],
  )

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

  const importData = useCallback(async (raw: unknown, opts?: { wallpaperDataUrl?: string; wallpaperOpacity?: number; onWallpaperFallback?: () => void }) => {
    let savedRef: string | null = null
    try {
      const next = storage.normalizeBackup(raw)
      let savedMeta: WallpaperMediaMeta | null = null
      if (opts?.wallpaperDataUrl) {
        try {
          const saved = await saveWallpaperDataUrl(opts.wallpaperDataUrl)
          savedRef = saved.ref
          savedMeta = saved.meta
          next.settings.wallpaper = {
            type: 'image',
            value: saved.ref,
            opacity: Math.min(1, Math.max(0.3, opts.wallpaperOpacity ?? 1)),
          }
        } catch {
          next.settings.wallpaper = { type: 'preset', value: 'sunrise' }
          opts.onWallpaperFallback?.()
        }
      }
      const ok = await commit(() => next, false, 'import')
      if (ok) {
        if (savedMeta) setWallpaperMediaMeta(savedMeta)
        if (next.settings.wallpaper.type === 'image') {
          setWallpaperReloadTick((t) => t + 1)
        }
        void gcUnusedWallpapers(collectActiveWallpaperRefs(dataRef.current))
      } else if (savedRef) {
        await deleteWallpaperRef(savedRef)
      }
      return ok
    } catch (error) {
      if (savedRef) await deleteWallpaperRef(savedRef)
      notify((error as Error).message || '备份文件格式无法识别')
      return false
    }
  }, [commit, notify, collectActiveWallpaperRefs])

  const restorePreImportSnapshot = useCallback(async () => {
    const ok = await commit(() => {
      const snapshot = storage.loadPreImportSnapshot()
      if (!snapshot) throw new Error('快照缺失或损坏，未更改当前记录。')
      return snapshot
    }, false, 'restore')
    if (ok) {
      setWallpaperReloadTick((t) => t + 1)
      void gcUnusedWallpapers(collectActiveWallpaperRefs(dataRef.current))
      notify(preImportSnapshotMeta?.strippedMedia
        ? '已恢复导入前记录，快照因空间限制未包含自定义图片'
        : '已恢复到导入前的数据状态')
    }
    return ok
  }, [commit, notify, preImportSnapshotMeta, collectActiveWallpaperRefs])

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
        savePlan,
        addPlansBatch,
        togglePlanCompleted,
        postponePlanToTomorrow,
        deletePlan,
        saveGoal,
        setGoalArchived,
        deleteGoal,
        setWallpaper,
        setWallpaperBlob,
        setAppIconPreset,
        setCustomIcon,
        wallpaperMediaUrl,
        wallpaperMediaMeta,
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
