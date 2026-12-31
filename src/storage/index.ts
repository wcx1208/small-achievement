import type {
  AppData,
  AppIconPreset,
  AppSettings,
  Badge,
  CheckIn,
  DiaryEntry,
  FocusMode,
  FocusSession,
  MoodLog,
  Note,
  Repeat,
  Task,
  TaskCategory,
  ThemeMode,
  Wallpaper,
} from '../data/types'
import { IDB_WALLPAPER_REF, isIdbWallpaperRef } from './mediaStore'
import { BADGE_MAP } from '../data/badges'
import { NOTE_COLORS, TASK_CATEGORIES, findPreset } from '../data/presets'
import { dateAt, isValidDateKey, todayStr } from '../lib/date'
import { MAX_WATER_CUPS } from '../lib/stats'
import { mergeTags } from '../lib/tags'
import { uid } from '../lib/uid'
import {
  normalizeLongGoals,
  normalizePlans,
  validatePlanBackupCollections,
} from '../features/plan/planLogic'

/**
 * 独立存储模块：整个 App 的所有数据读写都必须经过这里。
 * 启动、迁移和导入统一走 normalizeData，畸形备份不会进入渲染层，
 * 且 100% 向后兼容已有 localStorage 数据。
 */

export const STORAGE_KEY = 'xiaochengjiu/data/v1'
export const PRE_IMPORT_SNAPSHOT_KEY = 'xiaochengjiu/data/pre-import-snapshot'
const CORRUPT_KEY = 'xiaochengjiu/data/corrupt'
export const FOCUS_ACTIVE_KEY = 'xiaochengjiu/focus/active'
const DATA_VERSION = 1
const MAX_WALLPAPER_DATA_URL = 1_200_000
export const MAX_BACKUP_WALLPAPER_DATA_URL = 28_000_000
export const MAX_ICON_DATA_URL = 800_000
const SNAPSHOT_STRIP_THRESHOLD_BYTES = 800 * 1024
const QUOTA_BYTES = 5 * 1024 * 1024

function asAppIconPreset(value: unknown): AppIconPreset | undefined {
  return value === 'default' || value === 'sunrise' || value === 'aurora' || value === 'moonlight'
    ? value
    : undefined
}

export interface LoadResult {
  data: AppData
  warning?: string
  corruptRaw?: string
}

export interface PreImportSnapshotMeta {
  savedAt: number
  tasksCount: number
  checkInsCount: number
  diariesCount: number
  moodLogsCount: number
  notesCount: number
  focusCount: number
  plansCount?: number
  longGoalsCount?: number
  strippedMedia?: boolean
}

export interface StorageUsageInfo {
  usedBytes: number
  quotaBytes: number
  percent: number
  wallpaperBytes: number
  iconBytes: number
  recordsBytes: number
  snapshotBytes: number
}

interface StoredPreImportSnapshot {
  meta: PreImportSnapshotMeta
  data: AppData
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOwnField(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined
}

function isFinitePositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function asText(value: unknown, max = 5000): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function asId(value: unknown): string {
  const id = asText(value, 100).trim()
  return id || uid()
}

function asTime(value: unknown, fallback: number): number {
  return isFinitePositiveNumber(value) ? value : fallback
}

function asTheme(value: unknown): ThemeMode {
  return value === 'light' || value === 'dark' || value === 'auto' ? value : 'auto'
}

function asCategory(value: unknown): TaskCategory | undefined {
  return typeof value === 'string' && TASK_CATEGORIES.some((c) => c.id === value)
    ? (value as TaskCategory)
    : undefined
}

function asRepeat(value: unknown): Repeat {
  if (value === 'daily' || value === 'once' || value === 'weekdays' || value === 'weekly_target') {
    return value
  }
  return 'once'
}

function asWeekdays(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: number[] = []
  for (const item of value) {
    const n = Number(item)
    if (Number.isInteger(n) && n >= 0 && n <= 6 && !out.includes(n)) out.push(n)
  }
  return out.length > 0 ? out.sort((a, b) => a - b) : undefined
}

function asTagList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: string[] = []
  for (const item of value) {
    const tag = asText(item, 12).trim()
    if (tag && !out.includes(tag)) out.push(tag)
    if (out.length >= 12) break
  }
  return out.length > 0 ? out : undefined
}

function estimateBytes(text: string): number {
  return text.length * 2
}

function safeGetItem(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function defaultSettings(): AppSettings {
  return {
    wallpaper: { type: 'preset', value: 'sunrise' },
    cardAlpha: 1,
    customTags: [],
    theme: 'auto',
    reminder: { enabled: false, time: '21:00' },
  }
}

function normalizeWallpaper(value: unknown): Wallpaper {
  if (isRecord(value)) {
    if (value.type === 'image') {
      const opacity = typeof value.opacity === 'number' && Number.isFinite(value.opacity)
        ? Math.min(1, Math.max(0.3, value.opacity))
        : 1
      if (isIdbWallpaperRef(value.value)) {
        return { type: 'image', value: value.value, opacity }
      }
      const url = asText(value.value, MAX_WALLPAPER_DATA_URL + 1)
      if (url.startsWith('data:image/') && url.length <= MAX_WALLPAPER_DATA_URL) {
        return { type: 'image', value: url, opacity }
      }
    }
    if (value.type === 'preset' && typeof value.value === 'string' && findPreset(value.value)) {
      return { type: 'preset', value: value.value }
    }
  }
  return { type: 'preset', value: 'sunrise' }
}

/**
 * 从导入的原始备份 JSON 中分离高清壁纸 dataURL（避免超出 localStorage 5MB 限额），
 * 调用方先将 wallpaperDataUrl 写入 IndexedDB，再把 `idb://wallpaper` 提交给 normalizeBackup。
 */
export function extractBackupWallpaper(raw: unknown): {
  sanitized: unknown
  wallpaperDataUrl?: string
  wallpaperOpacity?: number
} {
  if (!isRecord(raw)) return { sanitized: raw }
  const isWrapped = isRecord(raw.data) && Array.isArray((raw.data as Record<string, unknown>).tasks)
  const payload = isWrapped ? (raw.data as Record<string, unknown>) : raw
  const settings = isRecord(payload.settings) ? payload.settings : null
  const wp = settings && isRecord(settings.wallpaper) ? settings.wallpaper : null
  if (!wp || wp.type !== 'image' || typeof wp.value !== 'string') {
    return { sanitized: raw }
  }
  if (!wp.value.startsWith('data:image/')) return { sanitized: raw }
  const opacity = typeof wp.opacity === 'number' && Number.isFinite(wp.opacity)
    ? Math.min(1, Math.max(0.3, wp.opacity))
    : 1
  if (wp.value.length > MAX_BACKUP_WALLPAPER_DATA_URL) {
    const nextSettings = { ...settings, wallpaper: { type: 'preset', value: 'sunrise' } }
    const nextPayload = { ...payload, settings: nextSettings }
    return { sanitized: isWrapped ? { ...raw, data: nextPayload } : nextPayload }
  }
  const nextSettings = { ...settings, wallpaper: { type: 'image', value: IDB_WALLPAPER_REF, opacity } }
  const nextPayload = { ...payload, settings: nextSettings }
  return {
    sanitized: isWrapped ? { ...raw, data: nextPayload } : nextPayload,
    wallpaperDataUrl: wp.value,
    wallpaperOpacity: opacity,
  }
}

function normalizeSettings(value: unknown): AppSettings {
  const raw = isRecord(value) ? value : {}
  const customTags: string[] = []
  if (Array.isArray(raw.customTags)) {
    for (const item of raw.customTags) {
      const tag = asText(item, 12).trim()
      if (tag && !customTags.includes(tag)) customTags.push(tag)
      if (customTags.length >= 40) break
    }
  }

  const reminderRaw = isRecord(raw.reminder) ? raw.reminder : {}
  const time = typeof reminderRaw.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(reminderRaw.time)
    ? reminderRaw.time
    : '21:00'

  // 卡片不透明度：0.3~1，非法值回落到完全实色
  const alphaRaw = typeof raw.cardAlpha === 'number' && Number.isFinite(raw.cardAlpha) ? raw.cardAlpha : 1
  const cardAlpha = Math.min(1, Math.max(0.3, alphaRaw))

  const settings: AppSettings = {
    wallpaper: normalizeWallpaper(raw.wallpaper),
    customTags,
    theme: asTheme(raw.theme),
    reminder: { enabled: reminderRaw.enabled === true, time },
    cardAlpha,
  }
  if (typeof raw.showFiveDayStrip === 'boolean') {
    settings.showFiveDayStrip = raw.showFiveDayStrip
  }
  const iconPreset = asAppIconPreset(raw.appIconPreset)
  if (iconPreset) {
    settings.appIconPreset = iconPreset
  }
  const icon = asText(raw.customIcon, MAX_ICON_DATA_URL + 1)
  if (icon.startsWith('data:image/') && icon.length <= MAX_ICON_DATA_URL) settings.customIcon = icon
  return settings
}

/** 单一清洗入口：缺字段补默认值，非法记录直接丢弃，合法记录去重并清理孤儿外键 */
export function normalizeData(value: unknown): AppData {
  const raw = isRecord(value) ? value : {}
  const now = Date.now()
  const taskIds = new Set<string>()
  const checkInIds = new Set<string>()
  const checkInKeys = new Set<string>()
  const moodIds = new Set<string>()
  const badgeIds = new Set<string>()
  const diaryIds = new Set<string>()
  const noteIds = new Set<string>()
  const focusIds = new Set<string>()

  const tasks: Task[] = []
  if (Array.isArray(raw.tasks)) {
    for (const item of raw.tasks) {
      if (!isRecord(item)) continue
      const title = asText(item.title, 60).trim()
      if (!title) continue
      const id = asId(item.id)
      if (taskIds.has(id)) continue
      taskIds.add(id)
      const category = asCategory(item.category)
      const repeat = asRepeat(item.repeat)
      const weekdays = repeat === 'weekdays' ? (asWeekdays(item.weekdays) ?? [1, 2, 3, 4, 5]) : undefined
      const weeklyTarget =
        repeat === 'weekly_target'
          ? Math.min(7, Math.max(1, Math.round(Number(item.weeklyTarget) || 3)))
          : undefined
      const cue = asText(item.cue, 40).trim() || undefined
      tasks.push({
        id,
        title,
        repeat,
        ...(category ? { category } : {}),
        ...(weekdays ? { weekdays } : {}),
        ...(weeklyTarget ? { weeklyTarget } : {}),
        ...(cue ? { cue } : {}),
        createdAt: asTime(item.createdAt, now),
        archived: item.archived === true,
      })
    }
  }

  // taskIds 已包含归档任务（archived: true），仅过滤已彻底删除任务的孤儿打卡
  const checkIns: CheckIn[] = []
  if (Array.isArray(raw.checkIns)) {
    for (const item of raw.checkIns) {
      if (!isRecord(item)) continue
      const taskId = asText(item.taskId, 100).trim()
      if (!taskId || !taskIds.has(taskId) || !isValidDateKey(item.date)) continue
      const key = `${taskId}|${item.date}`
      if (checkInKeys.has(key)) continue
      checkInKeys.add(key)
      let id = asId(item.id)
      while (checkInIds.has(id)) id = uid()
      checkInIds.add(id)
      const status = item.status === 'skipped' ? 'skipped' : item.status === 'done' ? 'done' : undefined
      const note = asText(item.note, 200).trim() || undefined
      checkIns.push({
        id,
        taskId,
        date: item.date,
        completedAt: asTime(item.completedAt, dateAt(item.date, 20) ?? now),
        ...(status ? { status } : {}),
        ...(note ? { note } : {}),
      })
    }
  }

  const moodLogs: MoodLog[] = []
  if (Array.isArray(raw.moodLogs)) {
    for (const item of raw.moodLogs) {
      if (!isRecord(item) || !isValidDateKey(item.date)) continue
      const id = asId(item.id)
      if (moodIds.has(id)) continue
      const scoreRaw = Number(item.score)
      if (!Number.isFinite(scoreRaw)) continue
      const score = Math.min(5, Math.max(1, Math.round(scoreRaw)))
      const tags: string[] = []
      if (Array.isArray(item.tags)) {
        for (const tagValue of item.tags) {
          const tag = asText(tagValue, 12).trim()
          if (tag && !tags.includes(tag)) tags.push(tag)
          if (tags.length >= 12) break
        }
      }
      const emoji = asText(item.emoji, 8).trim() || ['', '😣', '☹️', '😐', '🙂', '😊'][score]
      const rawRelatedTaskId = asText(item.relatedTaskId, 100).trim()
      const relatedTaskId = rawRelatedTaskId && taskIds.has(rawRelatedTaskId) ? rawRelatedTaskId : undefined
      moodIds.add(id)
      moodLogs.push({
        id,
        date: item.date,
        emoji,
        score,
        tags,
        text: asText(item.text, 500),
        createdAt: asTime(item.createdAt, dateAt(item.date, 21) ?? now),
        ...(relatedTaskId ? { relatedTaskId } : {}),
      })
    }
  }

  const badges: Badge[] = []
  if (Array.isArray(raw.badges)) {
    for (const item of raw.badges) {
      if (!isRecord(item)) continue
      const id = asText(item.id, 80)
      if (!BADGE_MAP[id] || badgeIds.has(id)) continue
      badgeIds.add(id)
      badges.push({ id, unlockedAt: asTime(item.unlockedAt, now) })
    }
  }

  const diaries: DiaryEntry[] = []
  if (Array.isArray(raw.diaries)) {
    for (const item of raw.diaries) {
      if (!isRecord(item) || !isValidDateKey(item.date)) continue
      const text = asText(item.text, 10000).trim()
      if (!text) continue
      const id = asId(item.id)
      if (diaryIds.has(id)) continue
      const createdAt = asTime(item.createdAt, now)
      const weather = asText(item.weather, 20).trim() || undefined
      const mood = asText(item.mood, 20).trim() || undefined
      const tags = mergeTags(asTagList(item.tags), text)
      diaryIds.add(id)
      diaries.push({
        id,
        date: item.date,
        text,
        ...(weather ? { weather } : {}),
        ...(mood ? { mood } : {}),
        ...(tags.length ? { tags } : {}),
        createdAt,
        updatedAt: Math.max(createdAt, asTime(item.updatedAt, createdAt)),
      })
    }
  }

  const notes: Note[] = []
  if (Array.isArray(raw.notes)) {
    for (const item of raw.notes) {
      if (!isRecord(item)) continue
      const text = asText(item.text, 1000).trim()
      if (!text) continue
      const id = asId(item.id)
      if (noteIds.has(id)) continue
      const createdAt = asTime(item.createdAt, now)
      const color = typeof item.color === 'string' && NOTE_COLORS.some((c) => c.id === item.color)
        ? item.color
        : 'amber'
      const tags = mergeTags(asTagList(item.tags), text)
      noteIds.add(id)
      notes.push({
        id,
        text,
        color,
        pinned: item.pinned === true,
        ...(tags.length ? { tags } : {}),
        createdAt,
        updatedAt: Math.max(createdAt, asTime(item.updatedAt, createdAt)),
      })
    }
  }

  const focusSessions: FocusSession[] = []
  if (Array.isArray(raw.focusSessions)) {
    for (const item of raw.focusSessions) {
      if (!isRecord(item) || !isValidDateKey(item.date)) continue
      const duration = Number(item.minutes)
      if (!Number.isFinite(duration) || duration <= 0) continue
      const minutes = Math.min(240, Math.max(1, Math.round(duration)))
      const id = asId(item.id)
      if (focusIds.has(id)) continue
      focusIds.add(id)
      const rawTaskId = asText(item.taskId, 100).trim()
      const taskId = rawTaskId && taskIds.has(rawTaskId) ? rawTaskId : undefined
      const taskTitle = asText(item.taskTitle, 60).trim() || undefined
      const mode: FocusMode | undefined =
        item.mode === 'flowtime' || item.mode === 'pomodoro' ? item.mode : undefined
      const category = asCategory(item.category)
      const reflection = asText(item.reflection, 200).trim() || undefined
      focusSessions.push({
        id,
        date: item.date,
        minutes,
        ...(taskId ? { taskId } : {}),
        ...(taskTitle ? { taskTitle } : {}),
        ...(mode ? { mode } : {}),
        ...(category ? { category } : {}),
        ...(reflection ? { reflection } : {}),
        completedAt: asTime(item.completedAt, now),
      })
    }
  }

  const waterLogs: Record<string, number> = {}
  if (isRecord(raw.waterLogs)) {
    for (const [k, v] of Object.entries(raw.waterLogs)) {
      if (!isValidDateKey(k)) continue
      const cups = Math.min(MAX_WATER_CUPS, Math.max(0, Math.round(Number(v) || 0)))
      if (cups > 0) waterLogs[k] = cups
    }
  }

  const longGoals = normalizeLongGoals(raw.longGoals, now)
  const validGoalIds = new Set(longGoals.map((g) => g.id))
  const plans = normalizePlans(raw.plans, validGoalIds, now)

  return {
    version: DATA_VERSION,
    tasks,
    checkIns,
    moodLogs,
    badges,
    diaries,
    notes,
    focusSessions,
    waterLogs,
    plans,
    longGoals,
    settings: normalizeSettings(raw.settings),
  }
}

export function emptyData(settings: AppSettings = defaultSettings()): AppData {
  return {
    version: DATA_VERSION,
    tasks: [],
    checkIns: [],
    moodLogs: [],
    badges: [],
    diaries: [],
    notes: [],
    focusSessions: [],
    waterLogs: {},
    plans: [],
    longGoals: [],
    settings,
  }
}

function recordCount(data: AppData): number {
  return data.tasks.length + data.checkIns.length + data.moodLogs.length +
    data.badges.length + data.diaries.length + data.notes.length +
    (data.focusSessions?.length ?? 0) + (data.plans?.length ?? 0) + (data.longGoals?.length ?? 0)
}

function rawRecordCount(raw: Record<string, unknown>): number {
  return ['tasks', 'checkIns', 'moodLogs', 'badges', 'diaries', 'notes', 'focusSessions', 'plans', 'longGoals'].reduce((sum, key) => {
    const value = raw[key]
    return sum + (Array.isArray(value) ? value.length : 0)
  }, 0)
}

function assertValidTimestampFields(item: Record<string, unknown>, fields: string[]) {
  for (const field of fields) {
    if (!hasOwnField(item, field)) continue
    if (!isFinitePositiveNumber(item[field])) {
      throw new Error('备份中含有异常的时间戳记录，为保护现有数据已取消导入')
    }
  }
}

function validateBackupBeforeNormalize(payload: Record<string, unknown>) {
  if (Array.isArray(payload.tasks)) {
    for (const item of payload.tasks) {
      if (isRecord(item)) assertValidTimestampFields(item, ['createdAt'])
    }
  }

  const dateCheckedCollections: { key: string; tsFields: string[] }[] = [
    { key: 'checkIns', tsFields: ['completedAt'] },
    { key: 'moodLogs', tsFields: ['createdAt'] },
    { key: 'diaries', tsFields: ['createdAt', 'updatedAt'] },
    { key: 'focusSessions', tsFields: ['completedAt'] },
  ]

  for (const { key, tsFields } of dateCheckedCollections) {
    const list = payload[key]
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (!isRecord(item)) continue
      if (!isValidDateKey(item.date)) {
        throw new Error('备份中含有无法识别的日期格式（需为 YYYY-MM-DD），为保护现有记录已取消导入')
      }
      assertValidTimestampFields(item, tsFields)
    }
  }

  if (Array.isArray(payload.badges)) {
    for (const item of payload.badges) {
      if (isRecord(item)) assertValidTimestampFields(item, ['unlockedAt'])
    }
  }

  if (Array.isArray(payload.notes)) {
    for (const item of payload.notes) {
      if (isRecord(item)) assertValidTimestampFields(item, ['createdAt', 'updatedAt'])
    }
  }

  if (isRecord(payload.waterLogs)) {
    for (const dateKey of Object.keys(payload.waterLogs)) {
      if (!isValidDateKey(dateKey)) {
        throw new Error('备份中含有无法识别的日期格式（需为 YYYY-MM-DD），为保护现有记录已取消导入')
      }
    }
  }

  validatePlanBackupCollections(payload)
}

/** 导入前预检：兼容 {app,schema,data} 外壳，严格校验脏日期与非法时间戳 */
export function normalizeBackup(value: unknown): AppData {
  if (!isRecord(value)) {
    throw new Error('备份文件格式无法识别，请选择从「小成就」导出的 JSON 备份文件')
  }
  const payload = isRecord(value.data) && Array.isArray((value.data as Record<string, unknown>).tasks) ? value.data : value
  if (!Array.isArray(payload.tasks) || !Array.isArray(payload.checkIns)) {
    throw new Error('备份文件缺少任务或打卡数据，请检查文件是否完整')
  }
  for (const key of ['diaries', 'notes', 'moodLogs', 'badges', 'focusSessions']) {
    if (hasOwnField(payload, key) && !Array.isArray(payload[key])) throw new Error('备份记录结构不完整，已取消导入')
  }
  if (hasOwnField(payload, 'waterLogs') && !isRecord(payload.waterLogs)) throw new Error('饮水记录格式异常，已取消导入')
  validateBackupBeforeNormalize(payload)
  const normalized = normalizeData(payload)
  if (rawRecordCount(payload) > 0 && recordCount(normalized) === 0) {
    throw new Error('备份文件中没有可识别的记录，已取消导入')
  }
  return normalized
}

function isEmbeddedWallpaper(wallpaper: Wallpaper): boolean {
  return wallpaper.type === 'image' && !isIdbWallpaperRef(wallpaper.value)
}

function hasEmbeddedMedia(data: AppData): boolean {
  return isEmbeddedWallpaper(data.settings.wallpaper) || Boolean(data.settings.customIcon)
}

function stripSnapshotMedia(data: AppData): AppData {
  const nextSettings: AppSettings = {
    ...data.settings,
    wallpaper: isEmbeddedWallpaper(data.settings.wallpaper)
      ? { type: 'preset', value: 'sunrise' }
      : data.settings.wallpaper,
  }
  delete nextSettings.customIcon
  return {
    ...data,
    settings: nextSettings,
  }
}

// 主数据仍保持 v1 顶层结构。私有快照随主数据单键替换，不进入 AppData 或常规导出。
function makeSnapshot(data: AppData, strip: boolean): StoredPreImportSnapshot {
  const baseMeta: PreImportSnapshotMeta = {
    savedAt: Date.now(),
    tasksCount: data.tasks.length,
    checkInsCount: data.checkIns.length,
    diariesCount: data.diaries.length,
    moodLogsCount: data.moodLogs.length,
    notesCount: data.notes.length,
    focusCount: data.focusSessions?.length ?? 0,
    plansCount: data.plans?.length ?? 0,
    longGoalsCount: data.longGoals?.length ?? 0,
  }
  return strip
    ? { meta: { ...baseMeta, strippedMedia: true }, data: stripSnapshotMedia(data) }
    : { meta: baseMeta, data }
}

export const READ_ONLY_WARNING = '无法锁定本地记录，已进入只读模式。可在「我的」导出备份，重新打开后再试。'

export async function withWriteLock<T>(work: () => T): Promise<Awaited<T>> {
  const locks = globalThis.navigator?.locks
  if (locks?.request) return locks.request(STORAGE_KEY, work) as Promise<Awaited<T>>
  // 只有缺少 Web Locks 时才选用 IDB。锁请求或业务回调失败都不能换锁重试。
  if (!globalThis.indexedDB) throw new Error(READ_ONLY_WARNING)
  return new Promise<Awaited<T>>((resolve, reject) => {
    const open = indexedDB.open('xiaochengjiu-writes', 1)
    // 阻塞解除时可能迟到一个成功事件，已拒绝的请求绝不能再执行回调。
    let expired = false
    const fail = () => {
      expired = true
      clearTimeout(timer)
      reject(new Error(READ_ONLY_WARNING))
    }
    const timer = setTimeout(fail, 5000)
    open.onblocked = open.onerror = fail
    open.onupgradeneeded = () => {
      if (expired) open.transaction?.abort()
      else open.result.createObjectStore('mutex')
    }
    open.onsuccess = () => {
      const db = open.result
      try {
        if (expired) return
        const tx = db.transaction('mutex', 'readwrite')
        tx.onabort = fail
        tx.objectStore('mutex').get(0).onsuccess = () => {
          if (expired) return
          clearTimeout(timer)
          try { resolve(work() as Awaited<T>) } catch (error) { reject(error) }
        }
      } catch {
        fail()
      } finally {
        db.close()
      }
    }
  })
}

export function assertCurrent(expected: string | null) {
  if (localStorage.getItem(STORAGE_KEY) !== expected) {
    throw new Error('其他页面已更新记录，本次操作未保存。请核对最新内容后重试。')
  }
}

function extras(raw: string | null) {
  const value = raw && JSON.parse(raw)
  return {
    _epoch: typeof value?._epoch === 'string' ? value._epoch : undefined,
    _snapshot: value?._snapshot as StoredPreImportSnapshot | null | undefined,
  }
}

export function dataEpoch(raw: string | null) {
  return extras(raw)._epoch ?? ''
}

export type WriteMode = 'edit' | 'import' | 'restore' | 'reset'

// 必须在 withWriteLock 内同步完成比对、变更和写入。null 表示已消费，undefined 才读取旧版独立快照。
export function writeData(next: AppData, expected: string | null, mode: WriteMode = 'edit', previous?: AppData) {
  assertCurrent(expected)
  let fields: ReturnType<typeof extras>
  try { fields = extras(expected) } catch {
    if (mode !== 'reset') throw new Error('原记录损坏，请先下载原始备份再重置。')
    fields = { _epoch: undefined, _snapshot: undefined }
  }
  if (mode !== 'edit') fields._epoch = uid()
  if (mode === 'restore') fields._snapshot = null
  const importing = mode === 'import'
  if (importing && !previous) throw new Error('缺少导入前数据')
  const canStrip = importing && previous && hasEmbeddedMedia(previous)
  if (importing && previous) {
    fields._snapshot = makeSnapshot(previous, false)
    if (canStrip && estimateBytes(JSON.stringify(fields._snapshot)) > SNAPSHOT_STRIP_THRESHOLD_BYTES) {
      fields._snapshot = makeSnapshot(previous, true)
    }
  }
  const save = () => {
    const raw = JSON.stringify({ ...next, ...fields })
    localStorage.setItem(STORAGE_KEY, raw)
    return raw
  }
  let raw: string
  try {
    try { raw = save() } catch (error) {
      if (!canStrip || !previous || fields._snapshot?.meta.strippedMedia) throw error
      fields._snapshot = makeSnapshot(previous, true)
      raw = save()
    }
  } catch {
    throw new Error('本地存储空间不足或不可用，保存失败。原记录和快照均未更改。')
  }
  if (importing || mode === 'restore') {
    try { localStorage.removeItem(PRE_IMPORT_SNAPSHOT_KEY) } catch { /* 新字段已屏蔽旧快照 */ }
  }
  if (mode !== 'edit') {
    try { localStorage.removeItem(FOCUS_ACTIVE_KEY) } catch { /* 旧计时会被 epoch 拦截 */ }
  }
  return raw
}

function readStoredSnapshot(): StoredPreImportSnapshot | null {
  try {
    const embedded = extras(localStorage.getItem(STORAGE_KEY))._snapshot
    const parsed: unknown = embedded === undefined
      ? JSON.parse(localStorage.getItem(PRE_IMPORT_SNAPSHOT_KEY) ?? 'null')
      : embedded
    if (!isRecord(parsed) || !isRecord(parsed.meta) || !isRecord(parsed.data)) return null
    if (!isFinitePositiveNumber(parsed.meta.savedAt)) return null
    for (const field of ['tasksCount', 'checkInsCount']) {
      if (!Number.isSafeInteger(parsed.meta[field]) || Number(parsed.meta[field]) < 0) return null
    }
    const meta: PreImportSnapshotMeta = {
      savedAt: parsed.meta.savedAt,
      tasksCount: typeof parsed.meta.tasksCount === 'number' && Number.isFinite(parsed.meta.tasksCount) ? Math.max(0, Math.round(parsed.meta.tasksCount)) : 0,
      checkInsCount: typeof parsed.meta.checkInsCount === 'number' && Number.isFinite(parsed.meta.checkInsCount) ? Math.max(0, Math.round(parsed.meta.checkInsCount)) : 0,
      diariesCount: typeof parsed.meta.diariesCount === 'number' && Number.isFinite(parsed.meta.diariesCount) ? Math.max(0, Math.round(parsed.meta.diariesCount)) : 0,
      moodLogsCount: typeof parsed.meta.moodLogsCount === 'number' && Number.isFinite(parsed.meta.moodLogsCount) ? Math.max(0, Math.round(parsed.meta.moodLogsCount)) : 0,
      notesCount: typeof parsed.meta.notesCount === 'number' && Number.isFinite(parsed.meta.notesCount) ? Math.max(0, Math.round(parsed.meta.notesCount)) : 0,
      focusCount: typeof parsed.meta.focusCount === 'number' && Number.isFinite(parsed.meta.focusCount) ? Math.max(0, Math.round(parsed.meta.focusCount)) : 0,
      plansCount: typeof parsed.meta.plansCount === 'number' && Number.isFinite(parsed.meta.plansCount) ? Math.max(0, Math.round(parsed.meta.plansCount)) : 0,
      longGoalsCount: typeof parsed.meta.longGoalsCount === 'number' && Number.isFinite(parsed.meta.longGoalsCount) ? Math.max(0, Math.round(parsed.meta.longGoalsCount)) : 0,
      ...(parsed.meta.strippedMedia === true ? { strippedMedia: true } : {}),
    }
    const data = normalizeBackup(parsed.data)
    if (data.tasks.length !== meta.tasksCount || data.checkIns.length !== meta.checkInsCount ||
        data.diaries.length !== meta.diariesCount || data.notes.length !== meta.notesCount ||
        data.moodLogs.length !== meta.moodLogsCount || (data.focusSessions?.length ?? 0) !== meta.focusCount ||
        (parsed.meta.plansCount !== undefined && (data.plans?.length ?? 0) !== meta.plansCount) ||
        (parsed.meta.longGoalsCount !== undefined && (data.longGoals?.length ?? 0) !== meta.longGoalsCount)) return null
    return { meta, data }
  } catch {
    return null
  }
}

export function getPreImportSnapshotMeta(): PreImportSnapshotMeta | null {
  return readStoredSnapshot()?.meta ?? null
}

export function loadPreImportSnapshot(): AppData | null {
  return readStoredSnapshot()?.data ?? null
}

/** 估算本地存储各部分占用字节（按 UTF-16 2 bytes/char 计算，与 5MB 本地配额对齐） */
export function getStorageUsage(): StorageUsageInfo {
  const rawMain = safeGetItem(STORAGE_KEY) ?? ''
  const rawSnapshot = safeGetItem(PRE_IMPORT_SNAPSHOT_KEY) ?? ''
  const rawCorrupt = safeGetItem(CORRUPT_KEY) ?? ''
  const rawFocus = safeGetItem(FOCUS_ACTIVE_KEY) ?? ''

  const mainBytes = estimateBytes(rawMain)
  let snapshotBytes = estimateBytes(rawSnapshot)
  const corruptBytes = estimateBytes(rawCorrupt)
  const focusBytes = estimateBytes(rawFocus)
  const usedBytes = mainBytes + snapshotBytes + corruptBytes + focusBytes

  let wallpaperBytes = 0
  let iconBytes = 0
  if (rawMain) {
    try {
      const parsed = JSON.parse(rawMain) as unknown
      if (isRecord(parsed) && isRecord(parsed.settings)) {
        if (isRecord(parsed._snapshot)) snapshotBytes += estimateBytes(JSON.stringify(parsed._snapshot))
        const wp = parsed.settings.wallpaper
        if (isRecord(wp) && wp.type === 'image' && typeof wp.value === 'string') {
          wallpaperBytes = Math.min(mainBytes, estimateBytes(wp.value))
        }
        if (typeof parsed.settings.customIcon === 'string') {
          iconBytes = Math.min(Math.max(0, mainBytes - wallpaperBytes), estimateBytes(parsed.settings.customIcon))
        }
      }
    } catch {
      /* ignore parse failure */
    }
  }

  const recordsBytes = usedBytes - snapshotBytes - wallpaperBytes - iconBytes
  const percent = Math.min(100, Math.round((usedBytes / QUOTA_BYTES) * 100))

  return {
    usedBytes,
    quotaBytes: QUOTA_BYTES,
    percent,
    wallpaperBytes,
    iconBytes,
    recordsBytes,
    snapshotBytes,
  }
}

/** 首次启动的示例数据：含近 8 天的打卡历史与 4 条心情，方便立刻体验连胜/热力图/徽章 */
export function createSeedData(): AppData {
  const now = Date.now()
  const today = todayStr()

  const mkTask = (title: string, repeat: Task['repeat'], category: TaskCategory, createdDaysAgo: number, cue?: string): Task => ({
    id: uid(),
    title,
    repeat,
    category,
    ...(cue ? { cue } : {}),
    createdAt: dateAt(addDaysSafe(today, -createdDaysAgo), 8, 30) ?? now,
    archived: false,
  })

  const walk = mkTask('晨间散步 20 分钟', 'daily', 'health', 9, '出门顺便晒晒太阳')
  const water = mkTask('喝够 8 杯温水', 'daily', 'health', 9)
  const read = mkTask('睡前阅读 10 页书', 'daily', 'study', 8, '睡前先把书放枕边')
  const meditate = mkTask('静心冥想 5 分钟', 'daily', 'mind', 6)
  const desk = mkTask('整理书桌与充电线', 'once', 'life', 7)
  const tasks = [walk, water, read, meditate, desk]

  const plan: [number, Task[]][] = [
    [-8, [walk, water, read]],
    [-7, [walk, water]],
    [-6, [walk, water, read]],
    [-5, [walk, read, meditate]],
    [-4, [walk, water]],
    [-3, [read, water, meditate]],
    [-2, [walk, water, read]],
    [-1, [walk, water, meditate]],
  ]
  const checkIns: CheckIn[] = []
  for (const [offset, list] of plan) {
    const ds = addDaysSafe(today, offset)
    for (const t of list) {
      checkIns.push({
        id: uid(),
        taskId: t.id,
        date: ds,
        completedAt: dateAt(ds, 20, 0) ?? now,
      })
    }
  }
  checkIns.push({ id: uid(), taskId: walk.id, date: today, completedAt: now - 2 * 3600_000 })

  const moodLogs: MoodLog[] = [
    {
      id: uid(),
      date: today,
      emoji: '😊',
      score: 5,
      tags: ['开心', '充实'],
      text: '散步完神清气爽，阳光透过树叶特别好看，今天也要加油呀！',
      createdAt: now - 1.5 * 3600_000,
      relatedTaskId: walk.id,
    },
    {
      id: uid(),
      date: addDaysSafe(today, -2),
      emoji: '🙂',
      score: 4,
      tags: ['平静', '满足'],
      text: '晚上留了半小时专心看书，不看短视频后睡眠都变踏实了。',
      createdAt: dateAt(addDaysSafe(today, -2), 21, 30) ?? now,
    },
    {
      id: uid(),
      date: addDaysSafe(today, -5),
      emoji: '😐',
      score: 3,
      tags: ['疲惫'],
      text: '今天事有点多，但还是把基础习惯坚持下来了，给自己点个赞。',
      createdAt: dateAt(addDaysSafe(today, -5), 22, 0) ?? now,
    },
    {
      id: uid(),
      date: addDaysSafe(today, -8),
      emoji: '🙂',
      score: 4,
      tags: ['期待', '开心'],
      text: '开始记录的第一天，从最简单的小事做起！',
      createdAt: dateAt(addDaysSafe(today, -8), 21, 0) ?? now,
    },
  ]

  const dayTs = (offset: number, h: number) => dateAt(addDaysSafe(today, offset), h, 0) ?? now
  const badges: Badge[] = [
    { id: 'first-checkin', unlockedAt: dayTs(-8, 20) },
    { id: 'mood-1', unlockedAt: dayTs(-8, 21) },
    { id: 'streak-3', unlockedAt: dayTs(-6, 20) },
    { id: 'total-10', unlockedAt: dayTs(-5, 20) },
    { id: 'streak-7', unlockedAt: dayTs(-2, 20) },
    { id: 'focus-1', unlockedAt: dayTs(-1, 21) },
  ]

  const diaries: DiaryEntry[] = [
    {
      id: uid(),
      date: today,
      weather: '☀️ 晴朗',
      mood: '😊 开心',
      tags: ['晨间', '微习惯'],
      text: '今天开始用「小成就」记录自己。早上出门散步的时候微风很舒服，突然觉得坚持一件小事也没那么难，不需要宏大的目标，只要每天给自己一点点正反馈就很好。#晨间 #微习惯',
      createdAt: now - 3 * 3600_000,
      updatedAt: now - 3 * 3600_000,
    },
    {
      id: uid(),
      date: addDaysSafe(today, -3),
      weather: '🍃 微风',
      mood: '🙂 平静',
      tags: ['小确幸'],
      text: '今日三件小确幸：\n1. 买到了很甜的砂糖橘\n2. 睡前读完了第十章\n3. 按时喝够了八杯水 #小确幸',
      createdAt: dayTs(-3, 21),
      updatedAt: dayTs(-3, 21),
    },
  ]
  const notes: Note[] = [
    {
      id: uid(),
      text: '记得周末给爸妈打个视频电话 #家人',
      color: 'amber',
      pinned: true,
      tags: ['家人'],
      createdAt: now - 5 * 3600_000,
      updatedAt: now - 5 * 3600_000,
    },
    {
      id: uid(),
      text: '想读的书单：\n· 《微习惯》\n· 《蛤蟆先生去看心理医生》 #书单',
      color: 'sky',
      pinned: false,
      tags: ['书单'],
      createdAt: now - 26 * 3600_000,
      updatedAt: now - 26 * 3600_000,
    },
    {
      id: uid(),
      text: '累的时候就先做 5 分钟，开始本身就是胜利 #心法',
      color: 'rose',
      pinned: false,
      tags: ['心法'],
      createdAt: now - 48 * 3600_000,
      updatedAt: now - 48 * 3600_000,
    },
  ]

  const focusSessions: FocusSession[] = [
    {
      id: uid(),
      taskId: read.id,
      taskTitle: read.title,
      date: addDaysSafe(today, -1),
      minutes: 25,
      mode: 'pomodoro',
      category: 'study',
      completedAt: dayTs(-1, 21),
    },
    {
      id: uid(),
      taskId: walk.id,
      taskTitle: walk.title,
      date: today,
      minutes: 20,
      mode: 'pomodoro',
      category: 'health',
      completedAt: now - 2 * 3600_000,
    },
  ]

  const waterLogs: Record<string, number> = {
    [addDaysSafe(today, -3)]: 7,
    [addDaysSafe(today, -2)]: 8,
    [addDaysSafe(today, -1)]: 6,
    [today]: 5,
  }

  return {
    version: DATA_VERSION,
    tasks,
    checkIns,
    moodLogs,
    badges,
    diaries,
    notes,
    focusSessions,
    waterLogs,
    plans: [],
    longGoals: [],
    settings: { ...defaultSettings(), wallpaper: { type: 'preset', value: 'sunrise' } },
  }
}

function addDaysSafe(ds: string, offset: number): string {
  const [y, m, d] = ds.split('-').map(Number)
  const value = new Date(y, m - 1, d)
  value.setDate(value.getDate() + offset)
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

function corruptResult(raw: string, readOnly: boolean): LoadResult {
  try {
    if (!readOnly) localStorage.setItem(CORRUPT_KEY, raw)
  } catch {
    /* 配额不足时仍把原文返回给当前会话，至少允许用户立刻下载 */
  }
  return {
    data: emptyData(),
    warning: '原数据无法读取，已切换到安全空白模式。原始内容已保留，请先下载备份再重新开始。',
    corruptRaw: raw,
  }
}

export function loadData(rawText = localStorage.getItem(STORAGE_KEY), readOnly = false): LoadResult {
  if (rawText === null) {
    if (readOnly) return { data: emptyData() }
    const fresh = createSeedData()
    try {
      writeData(fresh, null)
      return { data: fresh }
    } catch (error) {
      return { data: fresh, warning: (error as Error).message }
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return corruptResult(rawText, readOnly)
  }
  if (!isRecord(parsed)) return corruptResult(rawText, readOnly)

  try {
    const data = normalizeData(parsed)
    if (rawRecordCount(parsed) > 0 && recordCount(data) === 0) return corruptResult(rawText, readOnly)
    return { data }
  } catch {
    return corruptResult(rawText, readOnly)
  }
}

export function getRawSnapshot(): string | null {
  return safeGetItem(STORAGE_KEY)
}

export function getCorruptSnapshot(): string | null {
  return safeGetItem(CORRUPT_KEY)
}

export async function clearStorage(): Promise<void> {
  localStorage.removeItem(STORAGE_KEY)
  localStorage.removeItem(CORRUPT_KEY)
}

/** 兼容旧代码的默认设置常量；不要直接修改它 */
export const DEFAULT_SETTINGS: AppSettings = defaultSettings()
