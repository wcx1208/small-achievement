import { useState } from 'react'
import type { MouseEvent } from 'react'
import type { Task, ThemeMode } from '../data/types'
import { MOOD_OPTIONS } from '../data/presets'
import { useData } from '../store/DataContext'
import { focusSummary, getGrowthLevel, getStreak, getTodayStatus, MAX_WATER_CUPS } from '../lib/stats'
import { formatDateCN, greeting, weekdayCN } from '../lib/date'
import { hapticTap } from '../lib/haptics'
import { ProgressRing } from '../components/ProgressRing'
import { WeeklyOverview } from '../components/WeeklyOverview'
import { Modal } from '../components/Modal'
import { QuickAdd, TaskList } from '../features/tasks/TaskList'
import { MoodModal } from '../features/mood/MoodModal'
import { DailyQuote } from '../features/rewards/DailyQuote'
import { useFocus } from '../store/FocusContext'
import { burstAt } from '../features/rewards/celebrate'
import {
  BookOpenIcon,
  CalendarIcon,
  ChevronRightIcon,
  ContrastIcon,
  DropletIcon,
  FlameIcon,
  MoonIcon,
  PauseIcon,
  SparklesIcon,
  StickyNoteIcon,
  SunIcon,
  SunriseIcon,
  TimerIcon,
} from '../components/Icons'
import { groupDayPlans } from '../features/plan/planLogic'
import { GOAL_COLOR_THEMES, PLAN_SLOT_META } from '../features/plan/types'

function ThemeIcon({ mode }: { mode: ThemeMode }) {
  if (mode === 'light') return <SunIcon size={17} />
  if (mode === 'dark') return <MoonIcon size={17} />
  return <ContrastIcon size={17} />
}

const THEME_LABEL: Record<ThemeMode, string> = {
  auto: '跟随系统',
  light: '浅色',
  dark: '深色',
}

/**
 * 今日页（Apple HIG 精简高质感重构）：
 * - 修复 P0 #1：全局运行中/已暂停专注胶囊横幅，暂停状态永不隐身
 * - 修复 P0 #3：头部大标题自适应深色壁纸对比度，彻底消除深色悬停闪白
 * - 修复 P1 #10：显式传入 defaultDate={activeDate} 给 MoodModal
 * - 修复 P2 #22：回溯过去日期时准确显示该日文案、饮水上限统一 12 杯、全矢量图标零破字
 * - 新增：温和「今日收官 (Evening Wrap)」晚间总结仪式弹窗
 */
export function TodayPage({
  showQuote,
  onOpenPlan,
  onOpenDiary,
  onOpenNotes,
  onGoJournal,
  onCycleTheme,
  themeMode = 'auto',
}: {
  showQuote: (kind: 'task' | 'mood') => void
  onOpenPlan?: (targetDate?: string) => void
  onOpenDiary: () => void
  onOpenNotes: () => void
  onGoJournal?: () => void
  onCycleTheme?: () => void
  themeMode?: ThemeMode
}) {
  const ctx = useData()
  const { focus: focusSnapshot, openModal } = useFocus()
  const [checkin, setCheckin] = useState<Task | null>(null)
  const [moodOpen, setMoodOpen] = useState(false)
  const [preselectedMoodIdx, setPreselectedMoodIdx] = useState<number | null>(null)
  const [waterBounceKey, setWaterBounceKey] = useState(0)
  const [lastTappedCup, setLastTappedCup] = useState<number | null>(null)
  const [wrapOpen, setWrapOpen] = useState(false)
  const [wrapMoodIdx, setWrapMoodIdx] = useState<number | null>(0)
  const [wrapNote, setWrapNote] = useState('')
  const [savingWrap, setSavingWrap] = useState(false)

  if (!ctx) return null
  const { data, addMoodLog, saveDiary, setWaterCups, today, selectedDate, notify } = ctx

  const activeDate = selectedDate || today
  const isViewingPast = activeDate !== today
  const dateTag = isViewingPast ? formatDateCN(activeDate) : '今日'
  const status = getTodayStatus(data.tasks, data.checkIns, activeDate)
  const streak = getStreak(data.checkIns, today)
  const focus = focusSummary(data.focusSessions ?? [], activeDate)
  const growth = getGrowthLevel(data, today)
  const waterCups = (data.waterLogs ?? {})[activeDate] ?? 0
  const waterPct = Math.min(100, Math.round((waterCups / 8) * 100))
  const dayMood = data.moodLogs.find((m) => m.date === activeDate)
  const dayPlanGroups = groupDayPlans(data.plans ?? [], activeDate)
  const dayPlansAll = [...dayPlanGroups.exact, ...dayPlanGroups.flexible]
  const dayPlansDone = dayPlansAll.filter((p) => p.completed).length
  const hasHistory = data.checkIns.length > 0
  const isEvening = new Date().getHours() >= 19

  const heroText =
    status.total === 0
      ? `${dateTag}还没有安排小事，从最轻松的一件开始吧`
      : status.completed === status.total
        ? `${dateTag}的小事已全部完成，给自己一个温柔的肯定`
        : streak === 0 && hasHistory
          ? '偶尔休整也没关系，今天重新出发就很棒'
          : streak > 0
            ? `再完成 ${status.total - status.completed} 项，${isViewingPast ? '这一天' : '今天'}就圆满啦`
            : '从眼前一件微小的事开始，攒下第一个连胜'

  const handleDrinkWater = async (nextCups: number, cupIdx?: number, e?: MouseEvent<HTMLButtonElement>) => {
    const clamped = Math.max(0, Math.min(MAX_WATER_CUPS, nextCups))
    if (clamped === waterCups) return
    const ok = await setWaterCups(clamped, activeDate)
    if (ok) {
      hapticTap()
      setWaterBounceKey((k) => k + 1)
      if (cupIdx !== undefined) {
        setLastTappedCup(cupIdx)
        window.setTimeout(() => setLastTappedCup((c) => (c === cupIdx ? null : c)), 300)
      }
      if (clamped === 8 && waterCups < 8) {
        const rect = e?.currentTarget.getBoundingClientRect()
        const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
        const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
        burstAt(x, y)
        notify(`${dateTag} 8 杯温水目标达成！`)
      }
    }
  }

  const handleSubmitWrap = async () => {
    if (savingWrap) return
    setSavingWrap(true)
    try {
      const moodOpt = wrapMoodIdx !== null ? MOOD_OPTIONS[wrapMoodIdx] : null
      const noteText = wrapNote.trim()
      if (moodOpt) {
        await addMoodLog({
          date: today,
          emoji: moodOpt.emoji,
          score: moodOpt.score,
          tags: ['收官'],
          text: noteText || `今日完成 ${status.completed}/${status.total} 项小事`,
        })
      }
      if (noteText) {
        await saveDiary({
          date: today,
          text: `${noteText} #今日收官`,
          mood: moodOpt ? `${moodOpt.emoji} ${moodOpt.label}` : undefined,
        })
      }
      setWrapOpen(false)
      setWrapNote('')
      notify('今日收官已温柔归档，祝今晚好梦')
      showQuote('mood')
    } finally {
      setSavingWrap(false)
    }
  }

  const isFocusLive = focusSnapshot.status === 'running' || focusSnapshot.status === 'paused'
  const focusClockSec = focusSnapshot.mode === 'flowtime' ? focusSnapshot.elapsedSeconds : focusSnapshot.secondsLeft
  const focusMm = String(Math.floor(focusClockSec / 60)).padStart(2, '0')
  const focusSs = String(focusClockSec % 60).padStart(2, '0')

  return (
    <div className="stagger-list space-y-4">
      {/* iOS Large Title 头部 */}
      <header className="flex items-end justify-between gap-2 pt-0.5">
        <div className="min-w-0">
          <p className="page-header-sub text-xs font-medium tabular-nums">
            {formatDateCN(today)} · 星期{weekdayCN(today)}
          </p>
          <h1 className="page-header-title mt-0.5 text-[28px] font-bold leading-tight">
            {greeting()}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 pb-0.5">
          {/* 今日收官快捷按钮（晚间柔和强调，全天可用） */}
          <button
            type="button"
            onClick={() => {
              hapticTap()
              setWrapOpen(true)
            }}
            className={`glass-pill inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
              isEvening
                ? 'text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
            title="今日收官总结"
          >
            <SunriseIcon size={14} />
            <span>收官</span>
          </button>

          {/* 等级能量微胶囊 */}
          <div
            aria-label={`当前等级 Lv.${growth.level} ${growth.title}，能量 ${growth.totalXP}`}
            className="glass-pill inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] tabular-nums"
          >
            <span>Lv.{growth.level}</span>
            <span aria-hidden="true" className="text-[var(--text-subtle)]">·</span>
            <span className="text-[var(--accent-primary)]">{growth.totalXP}</span>
          </div>

          {/* 移动端主题三态切换 */}
          {onCycleTheme && (
            <button
              type="button"
              onClick={onCycleTheme}
              aria-label={`切换主题（当前：${THEME_LABEL[themeMode]}）`}
              title={`外观：${THEME_LABEL[themeMode]}`}
              className="glass-pill grid h-[38px] w-[38px] place-items-center rounded-full text-[var(--text-primary)] active:scale-90 lg:hidden"
            >
              <ThemeIcon mode={themeMode} />
            </button>
          )}
        </div>
      </header>

      {/* 全局专注进行中 / 已暂停状态横幅（修复 P0 #1：暂停不再隐身） */}
      {isFocusLive && (
        <button
          type="button"
          onClick={() => openModal(null)}
          className="glass-pill flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition hover:border-orange-400/50 active:scale-[0.99]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                focusSnapshot.status === 'running'
                  ? 'bg-orange-500/15 text-[var(--accent-primary)]'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
              }`}
            >
              {focusSnapshot.status === 'running' ? (
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent-primary)] animate-pulse" />
              ) : (
                <PauseIcon size={14} />
              )}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                {focusSnapshot.status === 'paused' ? '专注已暂停' : focusSnapshot.mode === 'flowtime' ? '心流计时中' : '番茄专注中'}
                {focusSnapshot.taskTitle ? ` · ${focusSnapshot.taskTitle}` : ''}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">轻点回到专注空间</p>
            </div>
          </div>
          <span className="shrink-0 rounded-xl bg-[var(--surface-control)] px-2.5 py-1 text-sm font-bold text-[var(--accent-primary)] tabular-nums">
            {focusMm}:{focusSs}
          </span>
        </button>
      )}

      {/* 核心主看板：进度环 + 连胜 + 3 精简快捷入口 */}
      <section className="glass-hero">
        <div className="relative flex items-center gap-4">
          <ProgressRing
            progress={status.total ? status.completed / status.total : 0}
            size={92}
            stroke={9}
          >
            <span className="text-[20px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
              {status.completed}
              <span className="text-xs font-normal text-[var(--text-subtle)]">/{status.total}</span>
            </span>
            <span className="mt-1 text-[10px] font-medium text-[var(--text-muted)]">
              {isViewingPast ? formatDateCN(activeDate) : '今日进度'}
            </span>
          </ProgressRing>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-baseline gap-1 tabular-nums">
                <FlameIcon size={18} filled className="self-center text-[var(--accent-primary)]" />
                <span className="text-[24px] font-bold leading-none text-[var(--text-primary)]">{streak}</span>
                <span className="text-xs font-medium text-[var(--text-muted)]">天连胜</span>
              </div>
              <span className="rounded-full bg-orange-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                {status.total ? Math.round((status.completed / status.total) * 100) : 0}%
              </span>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">{heroText}</p>
          </div>
        </div>

        {/* 三大快捷胶囊（统一路由到 FocusModal 与手账子栏） */}
        <div className="relative mt-4 grid grid-cols-3 gap-2 border-t border-[var(--hairline)] pt-3.5">
          <button
            type="button"
            onClick={() => openModal(null)}
            className="glass-subcard relative flex min-h-[48px] flex-col items-center justify-center rounded-2xl px-2 py-2 text-center transition hover:border-orange-400/50 active:scale-95"
          >
            {isFocusLive && (
              <span
                aria-label={focusSnapshot.status === 'running' ? '专注进行中' : '专注已暂停'}
                className={`absolute right-2 top-2 h-2 w-2 rounded-full ${
                  focusSnapshot.status === 'running' ? 'bg-[var(--accent-primary)] animate-pulse' : 'bg-amber-500'
                }`}
              />
            )}
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap tabular-nums">
              <TimerIcon size={14} className="text-[var(--accent-primary)]" />
              {isFocusLive ? `${focusMm}:${focusSs}` : '专注'}
            </span>
            <span className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
              {focusSnapshot.status === 'running'
                ? '进行中'
                : focusSnapshot.status === 'paused'
                  ? '已暂停'
                  : `${dateTag} ${focus.todayMinutes}m`}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenDiary}
            className="glass-subcard flex min-h-[48px] flex-col items-center justify-center rounded-2xl px-2 py-2 text-center transition hover:border-orange-400/50 active:scale-95"
          >
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
              <BookOpenIcon size={14} className="text-indigo-500 dark:text-indigo-400" />
              日记
            </span>
            <span className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
              {data.diaries.length} 篇
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenNotes}
            className="glass-subcard flex min-h-[48px] flex-col items-center justify-center rounded-2xl px-2 py-2 text-center transition hover:border-orange-400/50 active:scale-95"
          >
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
              <StickyNoteIcon size={14} className="text-amber-500 dark:text-amber-400" />
              便签
            </span>
            <span className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
              {data.notes.length} 张
            </span>
          </button>
        </div>
      </section>

      {/* 打卡清单 */}
      <div id="today-task-list-section" className="scroll-mt-20">
        <TaskList
          onChecked={(task, isRetroactive) => {
            if (isRetroactive) {
              showQuote('task')
            } else {
              setCheckin(task)
            }
          }}
          onStartFocus={(task) => openModal(task)}
        />
      </div>

      {/* 精简快速添加 */}
      <QuickAdd />

      {/* 轻量「今日计划」预览入口 */}
      {onOpenPlan && (
        <button
          type="button"
          onClick={() => {
            hapticTap()
            onOpenPlan(activeDate)
          }}
          className="card block w-full p-4 text-left transition hover:border-orange-400/45 active:scale-[0.99]"
          aria-label={`查看${dateTag}计划`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-orange-500/12 text-[var(--accent-primary)]">
                <CalendarIcon size={16} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">{dateTag}计划</h2>
                <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {dayPlansAll.length > 0
                    ? `已排 ${dayPlansAll.length} 项（完成 ${dayPlansDone}） · 点开查看未来日历`
                    : '把未来几天轻轻排好，看到就很安心'}
                </p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-[var(--accent-primary)]">
              <span>{dayPlansAll.length > 0 ? '去看看' : '去排程'}</span>
              <ChevronRightIcon size={14} />
            </span>
          </div>
          {dayPlansAll.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {dayPlansAll.slice(0, 3).map((item) => {
                const goal = item.goalId ? (data.longGoals ?? []).find((g) => g.id === item.goalId) : undefined
                const dotClass = goal ? GOAL_COLOR_THEMES[goal.color].dot : 'bg-[#ff7a3d]'
                const timePrefix =
                  item.precision === 'exact' && item.startTime
                    ? `${item.startTime} `
                    : `${PLAN_SLOT_META[item.slot ?? 'anytime'].label.replace('全天随时', '全天')} · `
                return (
                  <span
                    key={item.id}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--surface-control)] px-2.5 py-1 text-[11px] ${
                      item.completed ? 'text-[var(--text-subtle)] line-through' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
                    <span className="truncate">
                      {timePrefix}
                      {item.title}
                    </span>
                  </span>
                )
              })}
              {dayPlansAll.length > 3 && (
                <span className="inline-flex items-center px-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                  +{dayPlansAll.length - 3}
                </span>
              )}
            </div>
          )}
        </button>
      )}

      {/* 精致横滑周视图 */}
      <WeeklyOverview
        onJumpToTasks={() => {
          document
            .getElementById('today-task-list-section')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }}
      />

      {/* 精巧心情速记条 */}
      <section className="card" aria-label="心情速记">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">{dateTag}心情速记</h2>
          <button
            type="button"
            onClick={() => {
              if (dayMood && onGoJournal) onGoJournal()
              else {
                setPreselectedMoodIdx(null)
                setMoodOpen(true)
              }
            }}
            className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{dayMood && onGoJournal ? '情绪流' : '写详细'}</span>
            <ChevronRightIcon size={14} />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-5 gap-2">
          {MOOD_OPTIONS.map((m, i) => (
            <button
              key={m.emoji}
              type="button"
              onClick={() => {
                setPreselectedMoodIdx(i)
                setMoodOpen(true)
              }}
              aria-label={`快速记录心情：${m.label}`}
              className="glass-subcard flex min-h-[54px] flex-col items-center justify-center rounded-2xl py-2 transition duration-150 hover:border-orange-400/50 active:scale-90"
            >
              <span className="text-xl leading-none">{m.emoji}</span>
              <span className="mt-1 text-[11px] font-medium text-[var(--text-secondary)]">{m.label}</span>
            </button>
          ))}
        </div>
        {dayMood && (
          <p className="mt-2.5 truncate rounded-xl bg-[var(--surface-control)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            {dateTag}已记：{dayMood.emoji} {dayMood.text || dayMood.tags.join(' · ') || '已记录'}
          </p>
        )}
      </section>

      {/* 元气饮水站（全语义深浅色、无悬停闪白、统一 12 杯上限） */}
      <section className="glass-water" aria-label="元气饮水站">
        <div className="relative flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-sky-500/15 text-sky-500 dark:text-sky-400">
              <DropletIcon size={17} filled />
            </span>
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">{dateTag}饮水</h2>
              <p className="text-[11px] text-[var(--text-muted)]">目标 8 杯温水（2000ml）</p>
            </div>
          </div>
          <div
            key={waterBounceKey}
            className="anim-water-pop rounded-full bg-sky-500/14 px-3 py-1 text-xs font-bold text-sky-600 tabular-nums dark:text-sky-300"
          >
            {waterCups}/8 杯 · {waterCups * 250}ml
          </div>
        </div>

        <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-sky-500/15">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-400 transition-all duration-300"
            style={{ width: `${waterPct}%` }}
          />
        </div>

        <div className="relative mt-3 grid grid-cols-4 gap-2 sm:grid-cols-8">
          {Array.from({ length: 8 }, (_, i) => {
            const filled = i < waterCups
            const isBouncing = lastTappedCup === i
            return (
              <button
                key={i}
                type="button"
                onClick={(e) => void handleDrinkWater(filled && waterCups === i + 1 ? i : i + 1, i, e)}
                aria-label={`第 ${i + 1} 杯水`}
                className={`flex min-h-[46px] flex-col items-center justify-center rounded-2xl border transition duration-150 active:scale-90 ${
                  isBouncing ? 'anim-water-pop' : ''
                } ${
                  filled
                    ? 'border-transparent bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-xs'
                    : 'border-sky-500/20 bg-[var(--surface-control)] text-sky-600 hover:bg-[var(--surface-control-hover)] dark:border-sky-400/20 dark:text-sky-300'
                }`}
              >
                <DropletIcon size={16} filled={filled} />
                <span className={`mt-0.5 text-[10px] font-semibold tabular-nums ${filled ? 'text-white/95' : 'text-[var(--text-muted)]'}`}>
                  {i + 1}杯
                </span>
              </button>
            )
          })}
        </div>

        <div className="relative mt-3 flex gap-2">
          {waterCups > 0 && (
            <button
              type="button"
              onClick={(e) => void handleDrinkWater(waterCups - 1, waterCups - 1, e)}
              aria-label="减少一杯水"
              className="btn-secondary shrink-0 px-4 text-xs"
            >
              -1 杯
            </button>
          )}
          <button
            type="button"
            disabled={waterCups >= MAX_WATER_CUPS}
            onClick={(e) => void handleDrinkWater(Math.min(MAX_WATER_CUPS, waterCups + 1), waterCups, e)}
            className="min-h-[44px] flex-1 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-500 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-95 active:scale-[0.98] disabled:opacity-45"
          >
            {waterCups >= MAX_WATER_CUPS
              ? `已达 ${MAX_WATER_CUPS} 杯上限`
              : `+ 喝一杯温水（当前 ${waterCups} 杯）`}
          </button>
        </div>
      </section>

      {/* 每日一签 */}
      <DailyQuote />

      {/* 打卡成功后的轻量心情引导 */}
      <MoodModal
        open={!!checkin}
        mode="checkin"
        defaultDate={today}
        taskTitle={checkin?.title}
        onClose={() => setCheckin(null)}
        onSkip={() => {
          setCheckin(null)
          showQuote('task')
        }}
        onSubmit={async (input) => {
          const task = checkin
          const ok = await addMoodLog({ ...input, relatedTaskId: task?.id })
          if (!ok) return false
          setCheckin(null)
          showQuote('mood')
          return true
        }}
      />

      {/* 主动记心情（显式传递 activeDate） */}
      <MoodModal
        open={moodOpen}
        mode="diary"
        defaultDate={activeDate}
        initialIdx={preselectedMoodIdx}
        onClose={() => setMoodOpen(false)}
        onSubmit={async (input) => {
          const ok = await addMoodLog(input)
          if (!ok) return false
          setMoodOpen(false)
          showQuote('mood')
          return true
        }}
      />

      {/* 温和「今日收官 (Evening Wrap)」晚间总结仪式弹窗 */}
      <Modal label="今日收官" open={wrapOpen} onClose={() => setWrapOpen(false)}>
        <div className="text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-orange-500/12 text-[var(--accent-primary)]">
            <SunriseIcon size={22} />
          </span>
          <h3 className="mt-2.5 text-[18px] font-bold text-[var(--text-primary)]">今日收官</h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            不管完成了几件小事，认真度过的这一天都值得轻轻句点
          </p>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center tabular-nums">
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-2.5">
            <p className="text-base font-bold text-[var(--text-primary)]">
              {getTodayStatus(data.tasks, data.checkIns, today).completed}/
              {getTodayStatus(data.tasks, data.checkIns, today).total}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">完成小事</p>
          </div>
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-2.5">
            <p className="text-base font-bold text-[var(--text-primary)]">
              {focusSummary(data.focusSessions ?? [], today).todayMinutes}m
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">今日专注</p>
          </div>
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-2.5">
            <p className="text-base font-bold text-[var(--text-primary)]">
              {(data.waterLogs ?? {})[today] ?? 0} 杯
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">今日饮水</p>
          </div>
        </div>

        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-[var(--text-muted)]">用一颗表情定格今天</p>
          <div className="grid grid-cols-5 gap-1.5">
            {MOOD_OPTIONS.map((m, i) => (
              <button
                key={m.emoji}
                type="button"
                onClick={() => setWrapMoodIdx(i)}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-2xl transition ${
                  wrapMoodIdx === i
                    ? 'bg-orange-500/15 ring-2 ring-[var(--accent-primary)]'
                    : 'ios-control'
                }`}
              >
                <span className="text-xl leading-none">{m.emoji}</span>
                <span className="mt-0.5 text-[10px] text-[var(--text-secondary)]">{m.label}</span>
              </button>
            ))}
          </div>
        </div>

        <textarea
          value={wrapNote}
          onChange={(e) => setWrapNote(e.target.value)}
          placeholder="写一句肯定今天的话，同步存入岁月日记（可留空）…"
          maxLength={300}
          rows={3}
          className="input mt-3.5 w-full resize-none text-sm leading-relaxed"
        />

        <div className="mt-4 flex gap-2.5">
          <button type="button" onClick={() => setWrapOpen(false)} className="btn-secondary shrink-0 px-5">
            稍后
          </button>
          <button
            type="button"
            disabled={savingWrap}
            onClick={() => void handleSubmitWrap()}
            className="btn-primary flex-1 disabled:opacity-40"
          >
            <SparklesIcon size={16} />
            <span>{savingWrap ? '归档中…' : '温柔收官'}</span>
          </button>
        </div>
      </Modal>
    </div>
  )
}
