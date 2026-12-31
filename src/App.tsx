import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { DataProvider, useData } from './store/DataContext'
import { FocusProvider, useFocus } from './store/FocusContext'
import { FocusModal } from './features/focus/FocusModal'
import { BottomNav } from './components/BottomNav'
import type { TabId } from './components/BottomNav'
import { TodayPage } from './pages/TodayPage'
import { PlanPage } from './pages/PlanPage'
import { JournalPage } from './pages/JournalPage'
import type { JournalSubTab } from './pages/JournalPage'
import { StatsPage } from './pages/StatsPage'
import { MePage } from './pages/MePage'
import { QuoteToast } from './features/rewards/QuoteToast'
import { BadgeModal } from './features/rewards/BadgeModal'
import { pickQuote } from './data/quotes'
import { WALLPAPERS, findPreset } from './data/presets'
import type { ThemeMode, Wallpaper } from './data/types'
import { getPresetIconPreview, syncDocumentFavicon } from './plugins/appIcon'
import {
  BarChartIcon,
  BookOpenIcon,
  CalendarIcon,
  ContrastIcon,
  MoonIcon,
  PauseIcon,
  SunIcon,
  TimerIcon,
  UserCircleIcon,
} from './components/Icons'

const PAGE_ANGLE: Record<TabId, number> = { today: 0, plan: 9, journal: 18, stats: 36, me: -28 }

const THEME_CYCLE: ThemeMode[] = ['auto', 'light', 'dark']
const THEME_LABEL: Record<ThemeMode, string> = {
  auto: '跟随系统',
  light: '浅色模式',
  dark: '深色模式',
}

function wallpaperStyle(wp: Wallpaper, tab: TabId, isDark: boolean): CSSProperties {
  const preset = wp.type === 'preset' ? (findPreset(wp.value) ?? WALLPAPERS[0]) : WALLPAPERS[0]
  const baseCss = isDark ? preset.darkCss : preset.css
  if (preset.kind === 'photo') {
    return {
      backgroundImage: baseCss,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    }
  }
  const angled = baseCss.replace(/(-?\d+)deg/, (_, d) => `${Number(d) + PAGE_ANGLE[tab]}deg`)
  return { backgroundImage: angled }
}

/** iOS 质感启动骨架屏 */
function AppSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="小成就正在加载"
      className="min-h-dvh bg-[#F5F5F7] px-4 pt-5 pb-28 dark:bg-[#0A0B0F]"
    >
      <div className="mx-auto max-w-md space-y-4">
        <div className="flex items-end justify-between">
          <div className="space-y-2">
            <div className="h-3 w-24 animate-pulse rounded-full bg-black/8 dark:bg-white/10" />
            <div className="h-7 w-28 animate-pulse rounded-full bg-black/12 dark:bg-white/14" />
          </div>
          <div className="h-9 w-24 animate-pulse rounded-full bg-black/8 dark:bg-white/10" />
        </div>
        <div className="card h-44 animate-pulse" />
        <div className="card space-y-3">
          <div className="h-5 w-28 animate-pulse rounded-full bg-black/8 dark:bg-white/10" />
          <div className="h-14 w-full animate-pulse rounded-2xl bg-black/6 dark:bg-white/8" />
          <div className="h-14 w-full animate-pulse rounded-2xl bg-black/6 dark:bg-white/8" />
        </div>
      </div>
    </div>
  )
}

function Shell() {
  const ctx = useData()
  const [tab, setTab] = useState<TabId>('today')
  const [planFocusRequest, setPlanFocusRequest] = useState<{ date: string; seq: number } | null>(null)
  const [journalSubTab, setJournalSubTab] = useState<JournalSubTab>('diary')
  const [quote, setQuote] = useState<{ text: string; key: number } | null>(null)
  const [resolvedDark, setResolvedDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  )
  const timer = useRef<number | undefined>(undefined)
  const lastQuote = useRef<string | undefined>(undefined)

  const { focus: globalFocus, openModal } = useFocus()
  const themeSetting: ThemeMode = ctx?.data.settings.theme ?? 'auto'
  const wp: Wallpaper = ctx?.data.settings.wallpaper ?? { type: 'preset', value: 'sunrise' }

  // 三态主题引擎：同步 html.dark、theme-color 与暗底壁纸对比度标记（修复 P0 #3）
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = themeSetting === 'dark' || (themeSetting === 'auto' && mq.matches)
      setResolvedDark(dark)
      const root = document.documentElement
      root.classList.toggle('dark', dark)
      root.dataset.theme = dark ? 'dark' : 'light'
      root.dataset.themeMode = themeSetting
      const metaTheme = document.querySelector('meta[name="theme-color"]')
      if (metaTheme) {
        metaTheme.setAttribute('content', dark ? '#0A0B0F' : '#F5F5F7')
      }
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [themeSetting])

  // 同步深色壁纸头部对比度标记 + 实时照片不透明度 CSS 变量（修复 P0 #3 & P2 #20）
  useEffect(() => {
    const root = document.documentElement
    const preset = wp.type === 'preset' ? findPreset(wp.value) : undefined
    const darkBackdrop = resolvedDark || Boolean(preset?.isDarkWallpaper)
    root.dataset.darkBackdrop = darkBackdrop ? 'true' : 'false'
    root.dataset.photoWallpaper = wp.type === 'image' ? 'true' : 'false'
    root.style.setProperty('--wallpaper-opacity', String(wp.type === 'image' ? (wp.opacity ?? 1) : 1))
  }, [wp, resolvedDark])

  // 同步网页端 Favicon / apple-touch-icon（支持自定义图片与预设图标联动）
  const activeCustomIcon = ctx?.data.settings.customIcon
  const activeIconPreset = ctx?.data.settings.appIconPreset ?? 'default'
  useEffect(() => {
    syncDocumentFavicon(activeCustomIcon || (activeIconPreset !== 'default' ? getPresetIconPreview(activeIconPreset) : null))
  }, [activeCustomIcon, activeIconPreset])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  useEffect(() => {
    const onRootBack = (event: Event) => {
      if (tab === 'today') return
      event.preventDefault()
      setTab('today')
    }
    window.addEventListener('xcj:root-back', onRootBack)
    return () => window.removeEventListener('xcj:root-back', onRootBack)
  }, [tab])

  // 卡片不透明度实时同步到 CSS 变量
  const cardAlphaSetting = ctx?.data.settings.cardAlpha ?? 1
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--card-alpha', String(cardAlphaSetting))
    root.style.setProperty('--hero-alpha', String(0.62 + 0.38 * cardAlphaSetting))
    root.dataset.cardTranslucent = cardAlphaSetting < 1 ? 'true' : 'false'
  }, [cardAlphaSetting])

  if (!ctx || !ctx.ready) {
    return <AppSkeleton />
  }

  const { data, badgeQueue, ackBadge, notice, updateSettings, setSelectedDate, notify, wallpaperMediaUrl } = ctx

  const cycleTheme = async () => {
    const idx = THEME_CYCLE.indexOf(themeSetting)
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]
    const ok = await updateSettings({ theme: next })
    if (ok) {
      const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      const suffix = next === 'auto' ? `（当前系统为${sysDark ? '深色' : '浅色'}）` : ''
      notify(`已切换外观：${THEME_LABEL[next]}${suffix}`)
    }
  }

  const showQuote = (kind: 'task' | 'mood') => {
    const text = pickQuote(kind, lastQuote.current)
    lastQuote.current = text
    setQuote({ text, key: Date.now() })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setQuote(null), 4500)
  }

  /** 统一跳转手账指定子栏（消除移动端/桌面端分屏覆层割裂，保留自定义壁纸，修复 P1 #5 & #13） */
  const openJournalSubTab = (sub: JournalSubTab) => {
    setJournalSubTab(sub)
    setTab('journal')
  }

  /** 统一跳转计划页：从今日预览传入所选日期，直接点底部/桌面 Tab 则默认今天 */
  const openPlanTab = (targetDate?: string) => {
    setPlanFocusRequest((prev) => ({ date: targetDate || ctx.today, seq: (prev?.seq ?? 0) + 1 }))
    setTab('plan')
  }

  const handleNavChange = (next: TabId) => {
    if (next === 'plan') {
      setPlanFocusRequest((prev) => ({ date: ctx.today, seq: (prev?.seq ?? 0) + 1 }))
    }
    setTab(next)
  }

  const bgStyle = wallpaperStyle(wp, tab, resolvedDark)
  const isFocusLive = globalFocus.status === 'running' || globalFocus.status === 'paused'
  const focusClockSec = globalFocus.mode === 'flowtime' ? globalFocus.elapsedSeconds : globalFocus.secondsLeft
  const focusClockText = `${String(Math.floor(focusClockSec / 60)).padStart(2, '0')}:${String(focusClockSec % 60).padStart(2, '0')}`

  const desktopNavItems: { id: TabId; label: string; Icon: typeof SunIcon }[] = [
    { id: 'today', label: '今日', Icon: SunIcon },
    { id: 'plan', label: '计划', Icon: CalendarIcon },
    { id: 'journal', label: '手账', Icon: BookOpenIcon },
    { id: 'stats', label: '统计', Icon: BarChartIcon },
    { id: 'me', label: '我的', Icon: UserCircleIcon },
  ]

  return (
    <div className="relative min-h-dvh">
      {/* 底层：自适应壁纸层 */}
      <div className="fixed inset-0 -z-10 transition-colors duration-300" style={bgStyle} />

      {/* 自定义照片壁纸层（使用 IndexedDB 高清 ObjectURL + <img> object-cover 渲染，杜绝压缩糊屏） */}
      {wp.type === 'image' && wallpaperMediaUrl && (
        <>
          <img
            src={wallpaperMediaUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover object-center select-none"
            style={{ opacity: 'var(--wallpaper-opacity, 1)' }}
          />
          <div className="wallpaper-veil pointer-events-none fixed inset-0 -z-10" />
        </>
      )}

      {/* 桌面端统一四栏 iOS 顶部导航（修复 P1 #5 桌面端缺失手账/情绪流入口 & P0 #1 暂停态专注指示） */}
      <header className="nav-panel sticky top-0 z-30 hidden border-b lg:block">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-6 py-2.5">
          <button
            type="button"
            onClick={() => setTab('today')}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 text-[17px] font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap"
          >
            <img
              src={activeCustomIcon || getPresetIconPreview(activeIconPreset)}
              alt=""
              className="h-8 w-8 rounded-xl object-cover shadow-xs"
            />
            <span>小成就</span>
          </button>

          <nav aria-label="桌面主导航" className="flex items-center gap-1 rounded-full bg-[var(--surface-control)] p-1">
            {desktopNavItems.map(({ id, label, Icon }) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNavChange(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-white font-semibold text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon size={15} filled={active} className={active ? 'text-[var(--accent-primary)]' : ''} />
                  <span>{label}</span>
                </button>
              )
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void cycleTheme()}
              aria-label={`切换主题（当前：${THEME_LABEL[themeSetting]}）`}
              title={`外观：${THEME_LABEL[themeSetting]}`}
              className="btn-secondary min-h-[38px]! rounded-full! px-3.5! py-1.5! text-xs!"
            >
              {themeSetting === 'light' ? (
                <SunIcon size={15} />
              ) : themeSetting === 'dark' ? (
                <MoonIcon size={15} />
              ) : (
                <ContrastIcon size={15} />
              )}
              <span>{THEME_LABEL[themeSetting]}</span>
            </button>

            <button
              type="button"
              onClick={() => openModal(null)}
              className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap transition active:scale-95 tabular-nums ${
                globalFocus.status === 'paused'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'btn-primary min-h-[38px]! rounded-full! px-4! py-1.5! text-xs!'
              }`}
            >
              {globalFocus.status === 'paused' ? (
                <PauseIcon size={13} />
              ) : (
                <TimerIcon size={14} />
              )}
              <span>
                {globalFocus.status === 'running'
                  ? `专注中 ${focusClockText}`
                  : globalFocus.status === 'paused'
                    ? `已暂停 ${focusClockText}`
                    : '开启专注'}
              </span>
              {isFocusLive && globalFocus.status === 'running' && (
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md px-4 pb-28 pt-5 lg:max-w-5xl lg:px-6 lg:pb-16 lg:pt-6">
        {ctx.storageWarning && (
          <section
            role="alert"
            className="mb-4 rounded-3xl border border-red-500/25 bg-red-500/10 p-4 text-red-700 dark:text-red-200"
          >
            <p className="text-[15px] font-semibold">数据保护提醒</p>
            <p className="mt-1 text-xs leading-relaxed">{ctx.storageWarning}</p>
            <div className="mt-3 flex gap-2">
              {ctx.downloadRaw !== null && (
                <button
                  type="button"
                  className="min-h-[40px] rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white"
                  onClick={() => {
                    const url = URL.createObjectURL(new Blob([ctx.downloadRaw!], { type: 'application/json' }))
                    const a = document.createElement('a')
                    a.href = url
                    a.download = `xiaochengjiu-raw-${Date.now()}.json`
                    a.click()
                    setTimeout(() => URL.revokeObjectURL(url), 5000)
                  }}
                >
                  下载原始数据
                </button>
              )}
              {!ctx.readOnly && <button
                type="button"
                className="btn-secondary min-h-[40px]! rounded-xl! px-3.5! text-xs!"
                onClick={ctx.dismissStorageWarning}
              >
                知道了
              </button>}
            </div>
          </section>
        )}

        {/* TodayPage 保持挂载以维持平滑状态切换 */}
        <div className={tab === 'today' ? 'anim-tab-fade block' : 'hidden'}>
          <TodayPage
            showQuote={showQuote}
            onOpenPlan={(ds) => openPlanTab(ds)}
            onOpenDiary={() => openJournalSubTab('diary')}
            onOpenNotes={() => openJournalSubTab('notes')}
            onGoJournal={() => openJournalSubTab('mood')}
            onCycleTheme={() => void cycleTheme()}
            themeMode={themeSetting}
          />
        </div>

        {tab === 'plan' && (
          <div key="tab-plan" className="anim-tab-fade">
            <PlanPage
              plans={data.plans ?? []}
              longGoals={data.longGoals ?? []}
              today={ctx.today}
              focusDateRequest={planFocusRequest}
              onNotify={notify}
              actions={{
                savePlan: ctx.savePlan,
                addPlansBatch: ctx.addPlansBatch,
                togglePlanCompleted: ctx.togglePlanCompleted,
                postponePlanToTomorrow: ctx.postponePlanToTomorrow,
                deletePlan: ctx.deletePlan,
                saveGoal: ctx.saveGoal,
                setGoalArchived: ctx.setGoalArchived,
                deleteGoal: ctx.deleteGoal,
              }}
            />
          </div>
        )}

        {tab === 'journal' && (
          <div key="tab-journal" className="anim-tab-fade">
            <JournalPage
              showQuote={showQuote}
              subTab={journalSubTab}
              onSubTabChange={setJournalSubTab}
            />
          </div>
        )}
        {tab === 'stats' && (
          <div key="tab-stats" className="anim-tab-fade">
            <StatsPage
              resolvedDark={resolvedDark}
              onJumpToDate={(ds) => {
                setSelectedDate(ds)
                setTab('today')
              }}
            />
          </div>
        )}
        {tab === 'me' && (
          <div key="tab-me" className="anim-tab-fade">
            <MePage onGoToday={() => setTab('today')} resolvedDark={resolvedDark} />
          </div>
        )}
      </main>

      <BottomNav tab={tab} onChange={handleNavChange} />

      {/* 全局弹窗层 */}
      <FocusModal />
      <QuoteToast text={quote?.text ?? null} onDismiss={() => setQuote(null)} />
      {badgeQueue.length > 0 && <BadgeModal def={badgeQueue[0]} onClose={ackBadge} />}

      {/* 全局 Toast 置于全部 Modal 之后且 z-[70]，确保在 FocusModal / BadgeModal 打开时仍清晰可见（修复 P2 #18） */}
      {notice && (
        <div
          role="status"
          className="anim-fade-in pointer-events-none fixed inset-x-0 top-4 z-[70] flex justify-center px-4"
        >
          <div className="rounded-full border border-white/15 bg-[#1c1c1e]/92 px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-md">
            {notice}
          </div>
        </div>
      )}
    </div>
  )
}

export default function App() {
  return (
    <DataProvider>
      <FocusProvider>
        <Shell />
      </FocusProvider>
    </DataProvider>
  )
}
