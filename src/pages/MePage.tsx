import { useEffect, useMemo, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useData } from '../store/DataContext'
import { BADGES, BADGE_MAP, badgeStats } from '../data/badges'
import { DEFAULT_WALLPAPER_ID, WALLPAPERS, findPreset } from '../data/presets'
import { quoteOfTheDay } from '../data/quotes'
import type { AppData, AppIconPreset, ThemeMode } from '../data/types'
import { dateStr, formatDateCN, formatTime, todayStr, weekdayCN } from '../lib/date'
import { buildMarkdownExport, renderWeeklyPosterPng } from '../lib/export'
import { focusSummary, getGrowthLevel, getStreak, getTodayStatus, isDoneCheckIn } from '../lib/stats'
import { CropModal, type CropBlobResult } from '../components/CropModal'
import { Modal } from '../components/Modal'
import { extractBackupWallpaper, getStorageUsage, normalizeBackup } from '../storage'
import { isIdbWallpaperRef, loadWallpaperDataUrl } from '../storage/mediaStore'
import { APP_ICON_PRESETS, getPresetIconPreview, pinCustomIconShortcut } from '../plugins/appIcon'
import {
  ArchiveIcon,
  AwardIcon,
  BellIcon,
  CheckIcon,
  ChevronRightIcon,
  ContrastIcon,
  DownloadIcon,
  FileTextIcon,
  ImageIcon,
  MoonIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ShareIcon,
  ShieldCheckIcon,
  SlidersIcon,
  SparklesIcon,
  SunIcon,
  TrashIcon,
  UploadIcon,
} from '../components/Icons'

const REMINDER_ID = 1001
const MAX_IMAGE_FILE_BYTES = 20 * 1024 * 1024
const MAX_BACKUP_EMBED_WALLPAPER_BYTES = 28_000_000

function formatSnapshotTime(ts: number): string {
  if (!Number.isFinite(ts)) return '--'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '--'
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${mm}-${dd} ${formatTime(ts)}`
}

function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** 将任意 dataURL 图标重新渲染为严格 512×512 PNG（兼容 WebP/JPEG 内置存储） */
function renderIconTo512Png(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 512
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('无法创建画布'))
        return
      }
      ctx.drawImage(img, 0, 0, 512, 512)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('图标读取失败'))
    img.src = src
  })
}

async function scheduleReminder(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  await cancelReminder()
  await LocalNotifications.schedule({
    notifications: [
      {
        id: REMINDER_ID,
        title: '小成就',
        body: '今天的小事都完成了吗？去记一笔，给自己一点正反馈。',
        schedule: { on: { hour, minute }, allowWhileIdle: true },
      },
    ],
  })
}

async function cancelReminder() {
  await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }] })
}

async function requestExactAlarmPermission() {
  if (!Capacitor.isNativePlatform()) return false
  try {
    const status = await LocalNotifications.checkExactNotificationSetting()
    if (status.exact_alarm === 'granted') return true
    const changed = await LocalNotifications.changeExactNotificationSetting()
    return changed.exact_alarm === 'granted'
  } catch {
    return false
  }
}

/**
 * 我的空间（iOS Inset-Grouped 精致重构）：
 * - 修复 P2 #20：照片不透明度实时预览（同步 --wallpaper-opacity），双滑杆完整处理 onPointerCancel + 直观标签「卡片不透明度」
 * - 修复 P2 #21：扩展 Lv.7/Lv.8 与满级优雅状态，杜绝 Lv.6 显示「还需 0 ⚡」
 * - 修复 P2 #22：全矢量图标零破字、Web & APK 双端支持 512px PNG 图标导出
 * - 新增：Markdown (.md) 个人手账完整归档导出
 */
export function MePage({ onGoToday, resolvedDark }: { onGoToday?: () => void; resolvedDark?: boolean }) {
  const ctx = useData()
  if (!ctx) return null
  return <MePageInner onGoToday={onGoToday} resolvedDark={resolvedDark} />
}

function MePageInner({ onGoToday, resolvedDark = false }: { onGoToday?: () => void; resolvedDark?: boolean }) {
  const ctx = useData()
  const [confirmAction, setConfirmAction] = useState<'seed' | 'empty' | 'rollback' | null>(null)
  const [confirmTaskDeleteId, setConfirmTaskDeleteId] = useState<string | null>(null)
  const [shareFallbackText, setShareFallbackText] = useState<string | null>(null)
  useEffect(() => {
    const cancelStale = () => {
      setPendingImport(null)
      setPendingImportWallpaper(null)
      setConfirmAction(null)
    }
    window.addEventListener('xcj:external-change', cancelStale)
    return () => window.removeEventListener('xcj:external-change', cancelStale)
  }, [])
  const [pendingImport, setPendingImport] = useState<AppData | null>(null)
  const [pendingImportWallpaper, setPendingImportWallpaper] = useState<{ dataUrl: string; opacity: number } | null>(null)
  const [importing, setImporting] = useState(false)
  const [switchingIcon, setSwitchingIcon] = useState<AppIconPreset | null>(null)
  const [pinningShortcut, setPinningShortcut] = useState(false)
  const [restoringSnapshot, setRestoringSnapshot] = useState(false)
  const [badgesExpanded, setBadgesExpanded] = useState(true)
  const [crop, setCrop] = useState<{ src: string; kind: 'wallpaper' | 'icon'; file?: File; isObjectUrl?: boolean } | null>(null)
  const [opacityDraft, setOpacityDraft] = useState(100)
  const [cardAlphaDraft, setCardAlphaDraft] = useState(100)
  const [posterOpen, setPosterOpen] = useState(false)
  const isNative = Capacitor.isNativePlatform()

  const theme = ctx?.data.settings.theme ?? 'auto'
  const reminder = ctx?.data.settings.reminder ?? { enabled: false, time: '21:00' }

  useEffect(() => {
    if (!isNative && reminder.enabled) {
      void ctx?.updateSettings({ reminder: { ...reminder, enabled: false } })
    }
  }, [isNative, reminder, ctx?.updateSettings])

  useEffect(() => {
    const w = ctx?.data.settings.wallpaper
    setOpacityDraft(Math.round(((w && w.type === 'image' ? w.opacity : undefined) ?? 1) * 100))
  }, [ctx?.data.settings.wallpaper])

  useEffect(() => {
    setCardAlphaDraft(Math.round((ctx?.data.settings.cardAlpha ?? 1) * 100))
  }, [ctx?.data.settings.cardAlpha])

  const storageUsage = useMemo(() => getStorageUsage(), [ctx?.data, ctx?.preImportSnapshotMeta])

  if (!ctx) return null
  const {
    data,
    today,
    preImportSnapshotMeta,
    restorePreImportSnapshot,
    setWallpaper,
    setWallpaperBlob,
    setAppIconPreset,
    setCustomIcon,
    wallpaperMediaMeta,
    setArchived,
    deleteTask,
    resetData,
    updateSettings,
    importData,
    addTask,
    notify,
  } = ctx

  const toggleReminder = async (enabled: boolean) => {
    if (enabled && !isNative) {
      notify('网页版不支持后台定时提醒，请在安卓 APK 内开启')
      return
    }
    if (enabled) {
      try {
        const perm = await LocalNotifications.checkPermissions()
        if (perm.display !== 'granted') {
          const req = await LocalNotifications.requestPermissions()
          if (req.display !== 'granted') {
            notify('请在系统设置里允许小成就发送通知')
            return
          }
        }
        const exact = await requestExactAlarmPermission()
        await scheduleReminder(reminder.time)
        notify(
          exact
            ? `已开启每日 ${reminder.time} 打卡提醒`
            : '提醒已开启（未授权精确闹钟时可能略有延迟）',
        )
      } catch {
        notify('定时提醒设置失败，请检查系统通知权限')
        return
      }
    } else {
      try {
        await cancelReminder()
      } catch {
        /* ignore */
      }
    }
    const saved = await updateSettings({ reminder: { ...reminder, enabled } })
    if (!saved && enabled) {
      try { await cancelReminder() } catch { /* ignore */ }
    }
  }

  const changeReminderTime = async (time: string) => {
    if (reminder.enabled && isNative) {
      try {
        await scheduleReminder(time)
      } catch {
        notify('提醒时间修改失败，请检查系统通知权限')
        return
      }
    }
    const saved = await updateSettings({ reminder: { ...reminder, time } })
    if (!saved && reminder.enabled && isNative) {
      try { await scheduleReminder(reminder.time) } catch { /* ignore */ }
    }
  }

  const downloadOrShareText = async (content: string, fname: string, mime: string, title: string, okMsg: string) => {
    if (isNative) {
      try {
        const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
        const res = await Filesystem.writeFile({ path: fname, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 })
        const { Share } = await import('@capacitor/share')
        await Share.share({ title: fname, text: title, url: res.uri, dialogTitle: title })
      } catch (error) {
        if (!/cancel/i.test((error as Error).message ?? '')) notify('导出没有完成，请再试一次')
      }
      return
    }
    const a = document.createElement('a')
    const url = URL.createObjectURL(new Blob([content], { type: mime }))
    a.href = url
    a.download = fname
    a.click()
    notify(okMsg)
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  const exportBackup = async () => {
    let exportData = data
    let omittedLargeWallpaper = false
    if (data.settings.wallpaper.type === 'image' && isIdbWallpaperRef(data.settings.wallpaper.value)) {
      const wpDataUrl = await loadWallpaperDataUrl(data.settings.wallpaper.value)
      if (wpDataUrl && wpDataUrl.length <= MAX_BACKUP_EMBED_WALLPAPER_BYTES) {
        exportData = {
          ...data,
          settings: {
            ...data.settings,
            wallpaper: { ...data.settings.wallpaper, value: wpDataUrl },
          },
        }
      } else {
        omittedLargeWallpaper = true
        exportData = {
          ...data,
          settings: {
            ...data.settings,
            wallpaper: { type: 'preset', value: DEFAULT_WALLPAPER_ID },
          },
        }
      }
    }
    if (omittedLargeWallpaper && isNative) {
      notify('高清壁纸超过 20MB 或读取失败，本次备份未内嵌该壁纸')
    }
    const payload = JSON.stringify({ app: 'xiaochengjiu', schema: 1, exportedAt: new Date().toISOString(), data: exportData }, null, 2)
    await downloadOrShareText(
      payload,
      `xiaochengjiu-backup-${todayStr()}.json`,
      'application/json',
      '保存 JSON 备份',
      omittedLargeWallpaper ? '已导出 JSON 备份（高清壁纸超过 20MB 未内嵌）' : '已导出 JSON 完整备份',
    )
  }

  const exportMarkdown = async () => {
    const md = buildMarkdownExport(data, today)
    await downloadOrShareText(md, `xiaochengjiu-journal-${todayStr()}.md`, 'text/markdown;charset=utf-8', '保存 Markdown 手账归档', '已导出 Markdown (.md) 手账归档')
  }

  const exportCsv = async () => {
    const byId = new Map(data.tasks.map((t) => [t.id, t]))
    const rows: string[][] = [['日期', '任务', '状态', '完成时间']]
    const sorted = [...data.checkIns].sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : a.completedAt - b.completedAt,
    )
    for (const c of sorted) {
      const t = byId.get(c.taskId)
      rows.push([
        c.date,
        t?.title ?? '（已删除任务）',
        c.status === 'skipped' ? '今日休整' : '已完成',
        formatTime(c.completedAt),
      ])
    }
    const csv =
      '\ufeff' +
      rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\r\n')
    await downloadOrShareText(csv, `xiaochengjiu-checkins-${todayStr()}.csv`, 'text/csv;charset=utf-8', '保存打卡 CSV', '已导出打卡记录 CSV')
  }

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    let next: AppData
    let wpPatch: { dataUrl: string; opacity: number } | null = null
    try {
      const parsed = JSON.parse(await file.text())
      const extracted = extractBackupWallpaper(parsed?.data ?? parsed)
      next = normalizeBackup(extracted.sanitized)
      if (extracted.wallpaperDataUrl) {
        wpPatch = { dataUrl: extracted.wallpaperDataUrl, opacity: extracted.wallpaperOpacity ?? 1 }
      }
    } catch (error) {
      notify(`导入未完成：${(error as Error).message || '备份文件格式无法识别'}`)
      return
    }
    setPendingImportWallpaper(wpPatch)
    setPendingImport(next)
  }

  const confirmImport = async () => {
    if (!pendingImport || importing) return
    const next = pendingImport
    const wpPatch = pendingImportWallpaper
    setImporting(true)
    try {
      let wallpaperFallback = false
      if (!(await importData(
        next,
        wpPatch
          ? {
              wallpaperDataUrl: wpPatch.dataUrl,
              wallpaperOpacity: wpPatch.opacity,
              onWallpaperFallback: () => { wallpaperFallback = true },
            }
          : undefined,
      ))) return
      setPendingImport(null)
      setPendingImportWallpaper(null)
      if (next.settings.reminder.enabled && isNative) {
        try {
          await scheduleReminder(next.settings.reminder.time)
        } catch {
          await updateSettings({ reminder: { ...next.settings.reminder, enabled: false } })
        }
      } else {
        try { await cancelReminder() } catch { /* ignore */ }
        if (!isNative && next.settings.reminder.enabled) {
          await updateSettings({ reminder: { ...next.settings.reminder, enabled: false } })
        }
      }
      const wpNote = wallpaperFallback ? '（壁纸未能写入本地图库，已暂用晨曦预设）' : ''
      notify(`导入成功：已恢复 ${next.tasks.length} 任务、${next.checkIns.length} 打卡与 ${(next.plans ?? []).length} 计划${wpNote}`)
    } finally {
      setImporting(false)
    }
  }

  const unlocked = new Set(data.badges.map((b) => b.id).filter((id) => BADGE_MAP[id]))
  const currentStats = badgeStats(data)
  const archived = data.tasks.filter((t) => t.archived)
  const finishedOnce = data.tasks
    .filter((t) => !t.archived && t.repeat === 'once' && data.checkIns.some((c) => c.taskId === t.id && isDoneCheckIn(c)))
    .map((task) => ({
      task,
      lastDone: Math.max(0, ...data.checkIns.filter((c) => c.taskId === task.id && isDoneCheckIn(c)).map((c) => c.completedAt)),
    }))
  const wp = data.settings.wallpaper

  const growth = getGrowthLevel(data, today)
  const streak = getStreak(data.checkIns, today)
  const todayStatus = getTodayStatus(data.tasks, data.checkIns, today)
  const focus = focusSummary(data.focusSessions ?? [], today)
  const todayWater = (data.waterLogs ?? {})[today] ?? 0
  const doneCheckInsCount = data.checkIns.filter(isDoneCheckIn).length

  const persistCardAlpha = () => {
    const next = Math.min(100, Math.max(30, cardAlphaDraft)) / 100
    if (next !== (data.settings.cardAlpha ?? 1)) void updateSettings({ cardAlpha: next })
  }

  const persistOpacity = () => {
    if (wp.type !== 'image') return
    const next = Math.min(100, Math.max(30, opacityDraft)) / 100
    if (next !== (wp.opacity ?? 1)) void setWallpaper({ ...wp, opacity: next })
  }

  const closeCrop = () => {
    setCrop((prev) => {
      if (prev?.isObjectUrl && prev.src) {
        URL.revokeObjectURL(prev.src)
      }
      return null
    })
  }

  const onPick = async (e: ChangeEvent<HTMLInputElement>, kind: 'wallpaper' | 'icon') => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      notify('图片超过 20MB，请换一张稍小的图片')
      return
    }
    try {
      const objectUrl = URL.createObjectURL(file)
      setCrop({ src: objectUrl, kind, file, isObjectUrl: true })
    } catch (error) {
      notify((error as Error).message || '图片读取失败，换一张试试？')
    }
  }

  const onCropOk = async (dataUrl: string) => {
    if (crop?.kind === 'icon') {
      if (await setCustomIcon(dataUrl)) {
        closeCrop()
        notify('自定义 512px 图标已更新（已同步头像与网页图标）')
      }
    }
  }

  const onCropWallpaperBlob = async (result: CropBlobResult) => {
    const ok = await setWallpaperBlob(result.blob, {
      width: result.width,
      height: result.height,
      original: result.original,
    }, 1)
    if (ok) {
      closeCrop()
      const modeText = result.original ? '原图无损' : '高清裁切'
      notify(`自定义壁纸已应用（${modeText} · ${result.width}×${result.height}）`)
    }
  }

  const handleSelectIconPreset = async (presetId: AppIconPreset) => {
    const current = data.settings.appIconPreset ?? 'default'
    if (current === presetId || switchingIcon) return
    setSwitchingIcon(presetId)
    try {
      const meta = APP_ICON_PRESETS.find((p) => p.id === presetId)
      const res = await setAppIconPreset(presetId)
      if (res.ok) {
        notify(
          isNative
            ? `已切换桌面图标为「${meta?.name ?? presetId}」，返回桌面 1-3 秒生效${data.settings.customIcon ? '（应用内头像仍优先展示相册图）' : ''}`
            : data.settings.customIcon
              ? `已选择「${meta?.name ?? presetId}」，重置相册头像后生效`
              : `已切换网页与应用内图标为「${meta?.name ?? presetId}」（桌面图标替换仅限 Android APK）`,
        )
      }
    } finally {
      setSwitchingIcon(null)
    }
  }

  const handlePinCustomShortcut = async () => {
    const icon = data.settings.customIcon
    if (!icon || pinningShortcut) return
    setPinningShortcut(true)
    try {
      const pngUrl = icon.startsWith('data:image/png') ? icon : await renderIconTo512Png(icon)
      const res = await pinCustomIconShortcut(pngUrl, '小成就')
      notify(res.message)
    } catch {
      notify('创建自定义桌面快捷方式失败，请重试')
    } finally {
      setPinningShortcut(false)
    }
  }

  /** Web & Android APK 均可导出严格 512×512 PNG（修复 P2 #22 APK 文案与功能不一致） */
  const exportIcon = async () => {
    const icon = data.settings.customIcon
    if (!icon) return
    try {
      const pngUrl = icon.startsWith('data:image/png') ? icon : await renderIconTo512Png(icon)
      const fname = 'xiaochengjiu-icon-512.png'
      if (isNative) {
        const base64 = pngUrl.split(',')[1] ?? ''
        const { Filesystem, Directory } = await import('@capacitor/filesystem')
        const res = await Filesystem.writeFile({ path: fname, data: base64, directory: Directory.Cache })
        const { Share } = await import('@capacitor/share')
        await Share.share({ title: fname, text: '小成就 512px 图标', url: res.uri, dialogTitle: '导出 512px PNG 图标' })
        return
      }
      const a = document.createElement('a')
      a.href = pngUrl
      a.download = fname
      a.click()
      notify('已导出 512×512 PNG 图标')
    } catch (error) {
      if (!/cancel/i.test((error as Error).message ?? '')) notify('图标导出失败，请重试')
    }
  }

  const handleCopyOrSharePoster = async () => {
    const summary = `【小成就日签 · ${formatDateCN(today)} 星期${weekdayCN(today)}】\nLv.${growth.level} ${growth.title} · 成就能量 ${growth.totalXP}\n连续打卡 ${streak} 天 · 今日达成 ${todayStatus.completed}/${todayStatus.total}\n专注 ${focus.todayMinutes} 分钟 · 饮水 ${todayWater}/8 杯\n“${quoteOfTheDay(today)}”\n—— 致认真生活的自己 · 小成就`

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary)
        setShareFallbackText(null)
        notify('已复制今日成就日签文案')
        setPosterOpen(false)
        return
      }
    } catch {
      /* fallback */
    }

    try {
      const ta = document.createElement('textarea')
      ta.value = summary
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.focus()
      ta.select()
      const copied = document.execCommand('copy')
      document.body.removeChild(ta)
      if (copied) {
        setShareFallbackText(null)
        notify('已复制今日成就日签文案')
        setPosterOpen(false)
        return
      }
    } catch {
      /* fallback */
    }

    setShareFallbackText(summary)
    notify('当前环境限制自动复制，已展开日签文字供长按复制')
  }

  const handleDownloadPosterImage = () => {
    const png = renderWeeklyPosterPng(data, today, resolvedDark)
    if (!png) return
    const a = document.createElement('a')
    a.href = png
    a.download = `xiaochengjiu-card-${today}.png`
    a.click()
    notify('已保存高清成就海报 PNG')
  }

  return (
    <div className="stagger-list space-y-5">
      <header className="flex items-end justify-between gap-2 pt-0.5">
        <div>
          <p className="page-header-sub text-xs font-medium">徽章、外观与本地数据自主</p>
          <h1 className="page-header-title mt-0.5 text-[28px] font-bold leading-tight">我的</h1>
        </div>
        <button
          type="button"
          onClick={() => {
            setShareFallbackText(null)
            setPosterOpen(true)
          }}
          className="btn-primary min-h-[40px]! rounded-full! px-4! py-2! text-xs!"
        >
          <SparklesIcon size={14} />
          <span>今日日签</span>
        </button>
      </header>

      {/* 个人成长等级名片卡（修复 P2 #21 满级文案） */}
      <section className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#FF7A3D] via-[#F96B2B] to-[#E65522] p-5 text-white shadow-lg">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/16 blur-2xl"
        />
        <div className="relative flex items-center gap-4">
          {data.settings.customIcon ? (
            <img
              src={data.settings.customIcon}
              alt="头像"
              className="h-14 w-14 rounded-2xl border-2 border-white/50 object-cover shadow-md"
            />
          ) : (
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/20 text-3xl backdrop-blur-xs">
              {growth.icon}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-white/22 px-2 py-0.5 text-xs font-bold tabular-nums backdrop-blur-xs">
                Lv.{growth.level}
              </span>
              <h2 className="truncate text-[18px] font-bold">{growth.title}</h2>
            </div>
            <p className="mt-1 text-xs text-white/90 tabular-nums">
              {growth.isMaxLevel
                ? `成就能量 ${growth.totalXP} · 已达最高境界，持续发光`
                : `成就能量 ${growth.totalXP} · 距下一级还需 ${Math.max(0, growth.nextTarget - growth.totalXP)}`}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/15">
              <div
                className="h-full rounded-full bg-white transition-all duration-300"
                style={{ width: `${growth.progressPct}%` }}
              />
            </div>
          </div>
        </div>
        <div className="relative mt-4 grid grid-cols-4 gap-2 border-t border-white/20 pt-3.5 text-center text-xs tabular-nums">
          <div>
            <p className="text-[15px] font-bold">{streak} 天</p>
            <p className="mt-0.5 text-[11px] text-white/80">当前连胜</p>
          </div>
          <div>
            <p className="text-[15px] font-bold">{doneCheckInsCount}</p>
            <p className="mt-0.5 text-[11px] text-white/80">累计打卡</p>
          </div>
          <div>
            <p className="text-[15px] font-bold">{focus.totalMinutes}m</p>
            <p className="mt-0.5 text-[11px] text-white/80">专注时长</p>
          </div>
          <div>
            <p className="text-[15px] font-bold">{unlocked.size}/{BADGES.length}</p>
            <p className="mt-0.5 text-[11px] text-white/80">荣誉徽章</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* 左栏：徽章 + 归档管理 */}
        <div className="space-y-5 lg:col-span-7">
          {/* 1. 成就徽章墙（iOS Inset Grouped） */}
          <div>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                成就徽章 · {unlocked.size}/{BADGES.length}
              </h2>
              <button
                type="button"
                onClick={() => setBadgesExpanded((v) => !v)}
                className="text-xs font-medium text-[var(--accent-primary)]"
              >
                {badgesExpanded ? '收起' : '展开全部'}
              </button>
            </div>
            <section className="ios-group p-4">
              {unlocked.size === 0 && (
                <div className="mb-3 rounded-2xl bg-[var(--surface-control)] px-4 py-5 text-center">
                  <AwardIcon size={28} className="mx-auto text-[var(--accent-primary)]" />
                  <p className="mt-2 text-sm font-semibold text-[var(--text-primary)]">第一枚徽章正在等你点亮</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    完成第一次打卡、记一笔心情或开启一次专注即可解锁
                  </p>
                  {onGoToday && (
                    <button type="button" onClick={onGoToday} className="btn-primary mt-3 text-xs">
                      去今日页打个卡
                    </button>
                  )}
                </div>
              )}

              {badgesExpanded ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {BADGES.map((b) => {
                    const on = unlocked.has(b.id)
                    const prog = b.progress(currentStats)
                    const pct = Math.min(100, Math.round((prog.current / prog.target) * 100))
                    return (
                      <div
                        key={b.id}
                        className={`rounded-2xl border p-3 text-center transition ${
                          on
                            ? 'border-orange-500/20 bg-orange-500/7'
                            : 'border-[var(--hairline)] bg-[var(--surface-control)] opacity-75'
                        }`}
                      >
                        <div className={`text-2xl ${on ? '' : 'grayscale opacity-50'}`}>{b.emoji}</div>
                        <p className="mt-1.5 text-[13px] font-semibold text-[var(--text-primary)]">{b.name}</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">{b.desc}</p>
                        {!on ? (
                          <div className="mt-2">
                            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-track)]">
                              <div
                                className="h-full rounded-full bg-[var(--accent-primary)]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <p className="mt-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                              {prog.current}/{prog.target}
                            </p>
                          </div>
                        ) : (
                          <p className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                            <CheckIcon size={12} strokeWidth={2.6} />
                            <span>已点亮</span>
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <div className="flex flex-wrap gap-1.5">
                    {BADGES.filter((b) => unlocked.has(b.id)).map((b) => (
                      <span key={b.id} title={b.name} className="text-xl">{b.emoji}</span>
                    ))}
                    {unlocked.size === 0 && <span>尚未解锁徽章</span>}
                  </div>
                  <ChevronRightIcon size={16} className="text-[var(--text-subtle)]" />
                </div>
              )}
            </section>
          </div>

          {/* 2. 习惯归档与一次性已完成（iOS Inset Grouped） */}
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              习惯管理 · 归档 {archived.length}
            </h2>
            <section className="ios-group ios-divider">
              {archived.length === 0 ? (
                <div className="flex items-center gap-3 px-4 py-4 text-xs text-[var(--text-muted)]">
                  <ArchiveIcon size={17} className="shrink-0 text-[var(--text-subtle)]" />
                  <span>暂时没有归档习惯。在今日清单点「⋯」可归档，历史统计将完整保留。</span>
                </div>
              ) : (
                archived.map((t) => (
                  <div key={t.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-[var(--text-primary)]">
                        {t.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => void setArchived(t.id, false)}
                        className="ios-control min-h-[36px] rounded-xl px-3 text-xs font-semibold text-[var(--accent-primary)]!"
                      >
                        恢复
                      </button>
                      {confirmTaskDeleteId !== t.id ? (
                        <button
                          type="button"
                          onClick={() => setConfirmTaskDeleteId(t.id)}
                          className="min-h-[36px] rounded-xl px-2.5 text-xs text-red-500 transition hover:bg-red-500/10"
                        >
                          删除
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmTaskDeleteId(null)}
                            className="ios-control min-h-[36px] rounded-xl px-2.5 text-xs"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await deleteTask(t.id)) {
                                setConfirmTaskDeleteId(null)
                                notify(`已删除归档任务「${t.title}」`)
                              }
                            }}
                            className="min-h-[36px] rounded-xl bg-red-500 px-3 text-xs font-semibold text-white"
                          >
                            确认删除
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}

              {finishedOnce.length > 0 && (
                <div className="px-4 py-3">
                  <p className="mb-2 text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                    已完成的一次性小事 · {finishedOnce.length}
                  </p>
                  <div className="space-y-1.5">
                    {finishedOnce.map(({ task, lastDone }) => (
                      <div key={task.id} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-control)] px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">{task.title}</p>
                          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {lastDone ? formatDateCN(dateStr(new Date(lastDone))) : '已完成'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await addTask(task.title, 'once', task.category)) {
                              notify(`已将「${task.title}」重新加入今日待办`)
                            }
                          }}
                          className="min-h-[34px] shrink-0 rounded-xl bg-orange-500/12 px-2.5 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-orange-500/20"
                        >
                          再来一次
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>

        {/* 右栏：iOS Inset-Grouped 外观、提醒、数据安全 */}
        <div className="space-y-5 lg:col-span-5">
          {/* 3. 外观与壁纸 */}
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              外观与个性化
            </h2>
            <section className="ios-group ios-divider">
              {/* 三态主题分段控制 */}
              <div className="p-4">
                <div className="mb-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">显示外观</span>
                  <span className="text-[var(--text-muted)]">
                    当前：{resolvedDark ? '深色' : '浅色'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--surface-control)] p-1 text-xs">
                  {(
                    [
                      { id: 'auto', Icon: ContrastIcon, label: '跟随系统' },
                      { id: 'light', Icon: SunIcon, label: '浅色' },
                      { id: 'dark', Icon: MoonIcon, label: '深色' },
                    ] as const
                  ).map(({ id, Icon, label }) => {
                    const active = theme === id
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => void updateSettings({ theme: id as ThemeMode })}
                        aria-pressed={active}
                        className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl font-semibold transition ${
                          active
                            ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon size={14} />
                        <span>{label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 壁纸画廊 */}
              <div className="p-4">
                <div className="mb-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">背景壁纸</span>
                  {!(wp.type === 'preset' && wp.value === DEFAULT_WALLPAPER_ID) && (
                    <button
                      type="button"
                      onClick={() => void setWallpaper({ type: 'preset', value: DEFAULT_WALLPAPER_ID })}
                      className="font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      恢复默认
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {WALLPAPERS.map((w) => {
                    const active = wp.type === 'preset' && wp.value === w.id
                    const previewCss = resolvedDark ? (w.darkCss ?? w.css) : w.css
                    const isPhoto = w.kind === 'photo' && w.thumb
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => void setWallpaper({ type: 'preset', value: w.id })}
                        aria-label={`壁纸 ${w.name}`}
                        aria-pressed={active}
                        className="flex flex-col items-center rounded-2xl py-1 transition active:scale-95"
                      >
                        <span
                          className={`block h-11 w-11 rounded-full border-2 shadow-xs transition ${
                            active
                              ? 'scale-105 border-[var(--accent-primary)] ring-2 ring-orange-400/40'
                              : 'border-white/80 dark:border-white/20'
                          }`}
                          style={
                            isPhoto
                              ? { backgroundImage: `url('${w.thumb}')`, backgroundSize: 'cover', backgroundPosition: 'center' }
                              : { background: previewCss }
                          }
                        />
                        <span
                          className={`mt-1 text-[11px] ${
                            active ? 'font-semibold text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {w.name}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <label className="ios-control mt-3 flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--hairline-strong)] text-xs font-semibold text-[var(--accent-primary)]!">
                  <ImageIcon size={15} />
                  <span>上传自定义照片壁纸</span>
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => onPick(e, 'wallpaper')} />
                </label>

                {/* 照片不透明度（修复 P2 #20：实时驱动 --wallpaper-opacity + 完整处理 onPointerCancel） */}
                {wp.type === 'image' && (
                  <div className="mt-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-[var(--text-secondary)]">照片不透明度</span>
                      <span className="font-semibold text-[var(--text-primary)]">{opacityDraft}%</span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={100}
                      step={5}
                      value={opacityDraft}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        setOpacityDraft(v)
                        document.documentElement.style.setProperty('--wallpaper-opacity', String(v / 100))
                      }}
                      onPointerUp={persistOpacity}
                      onPointerCancel={persistOpacity}
                      onTouchEnd={persistOpacity}
                      onKeyUp={persistOpacity}
                      onBlur={persistOpacity}
                      className="ios-slider"
                      aria-label="照片不透明度"
                    />
                  </div>
                )}
              </div>

              {/* 卡片不透明度（直观命名 + iOS 滑块 + 处理 onPointerCancel） */}
              <div className="p-4">
                <div className="mb-1.5 flex items-center justify-between text-xs tabular-nums">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <SlidersIcon size={14} className="text-[var(--accent-primary)]" />
                    <span>卡片不透明度</span>
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">{cardAlphaDraft}%</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={100}
                  step={5}
                  value={cardAlphaDraft}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    setCardAlphaDraft(v)
                    const alpha = v / 100
                    const root = document.documentElement
                    root.style.setProperty('--card-alpha', String(alpha))
                    root.style.setProperty('--hero-alpha', String(0.62 + 0.38 * alpha))
                    root.dataset.cardTranslucent = alpha < 1 ? 'true' : 'false'
                  }}
                  onPointerUp={persistCardAlpha}
                  onPointerCancel={persistCardAlpha}
                  onTouchEnd={persistCardAlpha}
                  onKeyUp={persistCardAlpha}
                  onBlur={persistCardAlpha}
                  className="ios-slider"
                  aria-label="卡片不透明度"
                />
                <div className="mt-1 flex justify-between text-[10px] text-[var(--text-subtle)]">
                  <span>30% 透亮毛玻璃</span>
                  <span>100% 实色卡片</span>
                </div>
              </div>

              {/* 桌面图标切换 + 相册自定义图快捷方式 */}
              <div className="space-y-4 p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">桌面图标</p>
                    <span className="text-[10px] font-medium text-[var(--text-subtle)]">
                      {isNative ? '点击直接替换桌面图标' : '网页端联动标签页图标'}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-4 gap-2">
                    {APP_ICON_PRESETS.map((preset) => {
                      const active = (data.settings.appIconPreset ?? 'default') === preset.id
                      const busy = switchingIcon === preset.id
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={switchingIcon !== null}
                          onClick={() => void handleSelectIconPreset(preset.id)}
                          aria-label={`切换桌面图标为${preset.name}`}
                          aria-pressed={active}
                          className="relative flex flex-col items-center rounded-2xl py-1 transition active:scale-95 disabled:opacity-60"
                        >
                          <div className="relative">
                            <img
                              src={preset.preview}
                              alt={preset.name}
                              className={`h-13 w-13 rounded-[14px] object-cover shadow-sm transition ${
                                active
                                  ? 'ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-[var(--surface-card)]'
                                  : 'opacity-90'
                              }`}
                            />
                            {active && (
                              <span className="absolute -right-1 -top-1 grid h-4.5 w-4.5 place-items-center rounded-full bg-[var(--accent-primary)] text-white shadow-xs">
                                <CheckIcon size={10} />
                              </span>
                            )}
                          </div>
                          <span
                            className={`mt-1.5 text-[11px] ${
                              active ? 'font-semibold text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {busy ? '切换中' : preset.name}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="border-t border-[var(--hairline)] pt-3.5">
                  <div className="flex items-center gap-3.5">
                    <img
                      src={data.settings.customIcon || getPresetIconPreview(data.settings.appIconPreset ?? 'default')}
                      alt="自定义头像"
                      className="h-12 w-12 rounded-2xl object-cover shadow-sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">相册自定义图标与头像</p>
                      <p className="text-[11px] text-[var(--text-muted)]">同步应用内头像、网页图标与 512×512 PNG</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <label className="ios-control flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[var(--accent-primary)]!">
                      <ImageIcon size={14} />
                      <span>裁切上传</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => onPick(e, 'icon')} />
                    </label>
                    {data.settings.customIcon && (
                      <>
                        <button
                          type="button"
                          onClick={() => void exportIcon()}
                          className="ios-control inline-flex min-h-[38px] items-center gap-1 rounded-xl px-3 text-xs font-semibold"
                        >
                          <DownloadIcon size={13} />
                          <span>导出 PNG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void setCustomIcon(null)}
                          className="ios-control min-h-[38px] rounded-xl px-3 text-xs text-[var(--text-muted)]!"
                        >
                          重置
                        </button>
                      </>
                    )}
                  </div>
                  {data.settings.customIcon && isNative && (
                    <button
                      type="button"
                      disabled={pinningShortcut}
                      onClick={() => void handlePinCustomShortcut()}
                      className="btn-primary mt-2.5 min-h-[40px]! w-full rounded-xl! text-xs! disabled:opacity-50"
                    >
                      <SparklesIcon size={14} />
                      <span>{pinningShortcut ? '正在发起请求…' : '添加到桌面自定义图标快捷方式'}</span>
                    </button>
                  )}
                  <p className="mt-2 text-[10px] leading-relaxed text-[var(--text-subtle)]">
                    {isNative
                      ? '预设图标会直接替换桌面原图标；相册自定义图受安卓系统限制，上传后可一键添加到桌面作为独立自定义图标入口（部分系统如 ColorOS 需在应用权限中开启「创建桌面快捷方式」）。'
                      : '网页端优先展示已上传的相册自定义图作为标签页图标与头像；重置后随预设图标联动（桌面图标替换与快捷方式仅限 Android APK）。'}
                  </p>
                </div>
              </div>
            </section>
          </div>

          {/* 4. 每日提醒 */}
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              提醒
            </h2>
            <section className="ios-group p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-orange-500/12 text-[var(--accent-primary)]">
                    <BellIcon size={16} />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">每日打卡提醒</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {isNative ? '到点轻轻提醒你来打卡' : '请在安卓客户端内启用后台定时提醒'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleReminder(!reminder.enabled)}
                  aria-label="开关每日提醒"
                  aria-pressed={reminder.enabled}
                  className="flex min-h-[44px] min-w-[52px] items-center justify-end"
                >
                  <span
                    className={`relative block h-7 w-12 rounded-full transition-colors duration-150 ${
                      reminder.enabled ? 'bg-emerald-500' : 'bg-[var(--surface-track)]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all duration-150 ${
                        reminder.enabled ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </span>
                </button>
              </div>
              {reminder.enabled && (
                <label className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--hairline)] pt-3 text-xs text-[var(--text-secondary)]">
                  <span>提醒时间</span>
                  <input
                    type="time"
                    value={reminder.time}
                    onChange={(e) => e.target.value && void changeReminderTime(e.target.value)}
                    className="input py-1.5 text-sm"
                  />
                </label>
              )}
            </section>
          </div>

          {/* 5. 数据安全与导出（含 Markdown .md 导出） */}
          <div>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              数据自主与备份
            </h2>
            <section className="ios-group ios-divider">
              {/* 存储用量 */}
              <div className="p-4">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-semibold text-[var(--text-primary)]">本机离线存储</span>
                  <span className="text-[var(--text-muted)]">
                    {(storageUsage.usedBytes / (1024 * 1024)).toFixed(2)} / 5.00 MB ({storageUsage.percent}%)
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-track)]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      storageUsage.percent > 70 ? 'bg-amber-500' : 'bg-[var(--accent-primary)]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, storageUsage.percent))}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                  <span className="rounded-md bg-[var(--surface-control)] px-2 py-0.5">
                    记录 {formatStorageBytes(storageUsage.recordsBytes)}
                  </span>
                  <span className="rounded-md bg-[var(--surface-control)] px-2 py-0.5">
                    壁纸（核心库）{formatStorageBytes(storageUsage.wallpaperBytes)}
                  </span>
                  <span className="rounded-md bg-[var(--surface-control)] px-2 py-0.5">
                    图标 {formatStorageBytes(storageUsage.iconBytes)}
                  </span>
                  {storageUsage.snapshotBytes > 0 && (
                    <span className="rounded-md bg-[var(--surface-control)] px-2 py-0.5">
                      快照 {formatStorageBytes(storageUsage.snapshotBytes)}
                    </span>
                  )}
                </div>
                {wallpaperMediaMeta && (
                  <div className="mt-2 flex items-center justify-between rounded-xl bg-[var(--surface-control)] px-2.5 py-1.5 text-[10px] text-[var(--text-secondary)] tabular-nums">
                    <span>
                      高清壁纸库（IndexedDB）
                      {wallpaperMediaMeta.width && wallpaperMediaMeta.height
                        ? ` · ${wallpaperMediaMeta.width}×${wallpaperMediaMeta.height}`
                        : ''}
                      {wallpaperMediaMeta.original ? ' · 原图无损' : ''}
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {formatStorageBytes(wallpaperMediaMeta.size)}
                    </span>
                  </div>
                )}
              </div>

              {/* 导出操作行 */}
              <div className="divide-y divide-[var(--hairline)]">
                <button
                  type="button"
                  onClick={() => void exportBackup()}
                  className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-control)]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <DownloadIcon size={16} className="text-[var(--accent-primary)]" />
                    <span>导出完整备份（JSON）</span>
                  </span>
                  <ChevronRightIcon size={16} className="text-[var(--text-subtle)]" />
                </button>

                <button
                  type="button"
                  onClick={() => void exportMarkdown()}
                  className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-control)]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <FileTextIcon size={16} className="text-indigo-500 dark:text-indigo-400" />
                    <span>导出手账归档（Markdown .md）</span>
                  </span>
                  <ChevronRightIcon size={16} className="text-[var(--text-subtle)]" />
                </button>

                <button
                  type="button"
                  onClick={() => void exportCsv()}
                  className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-control)]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <DownloadIcon size={16} className="text-emerald-500" />
                    <span>导出打卡明细（CSV 表格）</span>
                  </span>
                  <ChevronRightIcon size={16} className="text-[var(--text-subtle)]" />
                </button>

                <label className="flex min-h-[48px] w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-control)]">
                  <span className="inline-flex items-center gap-2.5">
                    <UploadIcon size={16} className="text-sky-500" />
                    <span>从 JSON 备份恢复</span>
                  </span>
                  <ChevronRightIcon size={16} className="text-[var(--text-subtle)]" />
                  <input type="file" accept="application/json,.json" className="hidden" onChange={onImportFile} />
                </label>
              </div>

              {/* 快照回退 + 重置安全操作 */}
              <div className="space-y-2 p-4">
                {preImportSnapshotMeta &&
                  (confirmAction !== 'rollback' ? (
                    <button
                      type="button"
                      onClick={() => setConfirmAction('rollback')}
                      className="sheet-btn flex-col! gap-0.5! py-2.5! text-center"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)]">
                        <RotateCcwIcon size={14} />
                        <span>回退到上一次导入前</span>
                      </span>
                      <span className="text-[10px] font-normal text-[var(--text-muted)] tabular-nums">
                        {formatSnapshotTime(preImportSnapshotMeta.savedAt)} · {preImportSnapshotMeta.tasksCount} 任务 / {preImportSnapshotMeta.checkInsCount} 打卡 / {preImportSnapshotMeta.plansCount ?? 0} 计划 / {preImportSnapshotMeta.longGoalsCount ?? 0} 目标
                      </span>
                    </button>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={restoringSnapshot}
                        onClick={async () => {
                          setRestoringSnapshot(true)
                          try {
                            if (await restorePreImportSnapshot()) setConfirmAction(null)
                          } finally {
                            setRestoringSnapshot(false)
                          }
                        }}
                        className="btn-primary flex-1 text-xs disabled:opacity-50"
                      >
                        {restoringSnapshot ? '恢复中…' : '确认回退'}
                      </button>
                      <button
                        type="button"
                        disabled={restoringSnapshot}
                        onClick={() => setConfirmAction(null)}
                        className="btn-secondary px-4 text-xs"
                      >
                        取消
                      </button>
                    </div>
                  ))}

                {confirmAction !== 'seed' ? (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('seed')}
                    className="sheet-btn text-xs!"
                  >
                    <RefreshCwIcon size={14} />
                    <span>恢复示例数据</span>
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (await resetData('seed')) {
                          setConfirmAction(null)
                          notify('已恢复示例数据')
                        }
                      }}
                      className="btn-primary flex-1 text-xs"
                    >
                      确认覆盖为示例数据
                    </button>
                    <button type="button" onClick={() => setConfirmAction(null)} className="btn-secondary px-4 text-xs">
                      取消
                    </button>
                  </div>
                )}

                {confirmAction !== 'empty' ? (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('empty')}
                    className="sheet-btn text-xs! text-red-500! dark:text-red-400!"
                  >
                    <TrashIcon size={14} />
                    <span>清空全部记录（保留外观）</span>
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (await resetData('empty')) {
                          setConfirmAction(null)
                          notify('已清空全部记录')
                        }
                      }}
                      className="min-h-[44px] flex-1 rounded-2xl bg-red-500 text-xs font-semibold text-white"
                    >
                      确认清空（不可恢复）
                    </button>
                    <button type="button" onClick={() => setConfirmAction(null)} className="btn-secondary px-4 text-xs">
                      取消
                    </button>
                  </div>
                )}

                <p className="pt-1 text-center text-[11px] text-[var(--text-subtle)]">
                  所有数据 100% 离线保存在本机，永不上传云端
                </p>
              </div>
            </section>
          </div>
        </div>
      </div>

      <p className="pb-2 text-center text-xs text-[var(--text-subtle)]">
        小成就 v{__APP_VERSION__} · 记录每一件小事，攒下看得见的成就感
      </p>

      {/* 今日成就日签弹窗 */}
      <Modal label="分享海报" open={posterOpen} onClose={() => setPosterOpen(false)}>
        <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-[#FF7A3D] via-[#F96B2B] to-[#E24E2A] p-5 text-white shadow-xl">
          <div className="flex items-start justify-between border-b border-white/22 pb-3.5">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-white/85">小成就 · 每日成长日签</p>
              <h3 className="mt-1 text-[18px] font-bold tabular-nums">
                {formatDateCN(today)} · 星期{weekdayCN(today)}
              </h3>
            </div>
            <div className="rounded-xl bg-white/18 px-2.5 py-1.5 text-right text-xs backdrop-blur-xs tabular-nums">
              <p className="font-bold">Lv.{growth.level} {growth.title}</p>
              <p className="text-[10px] text-white/85">能量 {growth.totalXP}</p>
            </div>
          </div>

          <div className="my-4 grid grid-cols-2 gap-2 text-center tabular-nums">
            <div className="rounded-2xl bg-white/16 p-3 backdrop-blur-xs">
              <p className="text-lg font-bold">{streak} 天</p>
              <p className="text-[11px] text-white/85">当前连胜</p>
            </div>
            <div className="rounded-2xl bg-white/16 p-3 backdrop-blur-xs">
              <p className="text-lg font-bold">{todayStatus.completed}/{todayStatus.total}</p>
              <p className="text-[11px] text-white/85">今日达成</p>
            </div>
            <div className="rounded-2xl bg-white/16 p-3 backdrop-blur-xs">
              <p className="text-lg font-bold">{focus.todayMinutes} 分</p>
              <p className="text-[11px] text-white/85">今日专注</p>
            </div>
            <div className="rounded-2xl bg-white/16 p-3 backdrop-blur-xs">
              <p className="text-lg font-bold">{todayWater}/8 杯</p>
              <p className="text-[11px] text-white/85">今日饮水</p>
            </div>
          </div>

          <blockquote className="rounded-2xl bg-black/14 p-3.5 font-serif text-[14px] leading-relaxed text-white/95">
            “{quoteOfTheDay(today)}”
          </blockquote>
        </div>

        {shareFallbackText && (
          <textarea
            readOnly
            rows={4}
            value={shareFallbackText}
            onFocus={(e) => e.currentTarget.select()}
            className="input mt-3 w-full text-xs leading-relaxed"
          />
        )}

        <div className="mt-4 flex gap-2">
          <button type="button" onClick={() => setPosterOpen(false)} className="btn-secondary shrink-0 px-4 text-sm">
            关闭
          </button>
          <button type="button" onClick={handleDownloadPosterImage} className="btn-secondary shrink-0 px-3.5 text-xs">
            <DownloadIcon size={14} />
            <span>存图</span>
          </button>
          <button type="button" onClick={() => void handleCopyOrSharePoster()} className="btn-primary flex-1 text-xs">
            <ShareIcon size={14} />
            <span>复制文案</span>
          </button>
        </div>
      </Modal>

      {/* 导入备份前对比确认弹窗 */}
      <Modal
        label="确认导入备份数据"
        open={pendingImport !== null}
        onClose={() => {
          if (!importing) {
            setPendingImport(null)
            setPendingImportWallpaper(null)
          }
        }}
        closeOnBackdrop={!importing}
      >
        {pendingImport && (
          <div>
            <h3 className="text-center text-[17px] font-bold text-[var(--text-primary)]">确认导入备份数据？</h3>
            <p className="mt-1.5 text-center text-xs text-[var(--text-muted)]">
              导入后将替换为备份内容，请核对两边数据：
            </p>
            <div className="mt-3 space-y-2">
              <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-3 text-xs">
                <p className="font-semibold text-[var(--text-primary)]">当前本机</p>
                <p className="mt-1 text-[var(--text-muted)] tabular-nums">
                  {data.tasks.length} 任务 · {data.checkIns.length} 打卡 · {(data.plans ?? []).length} 计划 · {(data.longGoals ?? []).length} 目标 · {data.diaries.length} 日记 · {data.moodLogs.length} 心情 · {data.notes.length} 便签
                </p>
              </div>
              <div className="rounded-2xl border border-orange-500/30 bg-orange-500/8 p-3 text-xs">
                <p className="font-semibold text-[var(--accent-primary)]">待导入备份</p>
                <p className="mt-1 text-[var(--text-primary)] tabular-nums">
                  {pendingImport.tasks.length} 任务 · {pendingImport.checkIns.length} 打卡 · {(pendingImport.plans ?? []).length} 计划 · {(pendingImport.longGoals ?? []).length} 目标 · {pendingImport.diaries.length} 日记 · {pendingImport.moodLogs.length} 心情 · {pendingImport.notes.length} 便签
                </p>
              </div>
            </div>
            <p className="mt-3 flex items-center gap-2 rounded-2xl bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              <ShieldCheckIcon size={16} className="shrink-0" />
              <span>导入时同步保存回退快照。空间不足时快照可能省略自定义图片，记录无法完整保存则取消导入。</span>
            </p>
            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                disabled={importing}
                onClick={() => {
                  setPendingImport(null)
                  setPendingImportWallpaper(null)
                }}
                className="btn-secondary shrink-0 px-5"
              >
                取消
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => void confirmImport()}
                className="btn-primary flex-1 disabled:opacity-50"
              >
                {importing ? '导入中…' : '确认覆盖导入'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 高清裁切弹窗（壁纸走 IndexedDB 无损/4K 高清 Blob，图标严格 512×512） */}
      <CropModal
        open={!!crop}
        src={crop?.src ?? null}
        originalBlob={crop?.kind === 'wallpaper' ? (crop.file ?? null) : null}
        allowOriginal={crop?.kind === 'wallpaper'}
        aspect={crop?.kind === 'icon' ? 1 : window.innerWidth / window.innerHeight}
        title={crop?.kind === 'icon' ? '裁切 512px 图标' : '自定义高清壁纸'}
        outMime={crop?.kind === 'icon' ? 'image/png' : 'image/jpeg'}
        quality={0.95}
        maxOut={
          crop?.kind === 'icon'
            ? undefined
            : Math.min(4096, Math.max(3200, Math.round(Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 2) * 1.25)))
        }
        outSize={crop?.kind === 'icon' ? 512 : undefined}
        onConfirm={crop?.kind === 'icon' ? onCropOk : undefined}
        onConfirmBlob={crop?.kind === 'wallpaper' ? onCropWallpaperBlob : undefined}
        onCancel={closeCrop}
      />
    </div>
  )
}
