import { useEffect, useMemo, useRef, useState } from 'react'
import { useData } from '../store/DataContext'
import { formatDateCN, lastNDays, weekToDateDays } from '../lib/date'
import { getWeeklyOverview } from '../lib/stats'
import { hapticTap } from '../lib/haptics'
import { CalendarIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, RotateCcwIcon } from './Icons'

type RangeMode = '7d' | 'week' | '14d'

/**
 * 精致 iOS 横滑周视图：
 * - 修复深色悬停闪白，采用语义表面与细发丝边框
 * - 精简冗余重复按钮，聚焦日期回溯、进度条与补打卡直达
 */
export function WeeklyOverview({
  onJumpToTasks,
}: {
  onJumpToTasks?: () => void
}) {
  const ctx = useData()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [rangeMode, setRangeMode] = useState<RangeMode>('7d')

  const data = ctx?.data
  const today = ctx?.today ?? ''
  const activeDate = ctx?.selectedDate || today

  const dayDates = useMemo(() => {
    if (!today) return []
    if (rangeMode === 'week') {
      const wk = weekToDateDays(today)
      return wk.length >= 4 ? wk : lastNDays(7, today)
    }
    if (rangeMode === '14d') return lastNDays(14, today)
    return lastNDays(7, today)
  }, [rangeMode, today])

  const overview = useMemo(
    () => (data && today ? getWeeklyOverview(data, today, dayDates) : null),
    [data, today, dayDates],
  )

  useEffect(() => {
    const el = scrollRef.current
    if (!el || !activeDate) return
    const activeBtn = el.querySelector<HTMLElement>(`[data-date="${activeDate}"]`)
    if (activeBtn) {
      const targetLeft = activeBtn.offsetLeft - el.clientWidth / 2 + activeBtn.clientWidth / 2
      el.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' })
    } else {
      el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
    }
  }, [rangeMode, activeDate])

  if (!ctx || !overview) return null
  const { setSelectedDate } = ctx
  const selectedDayItem =
    overview.days.find((d) => d.date === activeDate) ?? overview.days[overview.days.length - 1]

  const scrollByOffset = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  return (
    <section className="card" aria-label="周视图与补打卡">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-orange-500/12 text-[var(--accent-primary)]">
            <CalendarIcon size={17} />
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">周视图与补卡</h2>
              <span className="text-xs font-medium text-[var(--accent-primary)] tabular-nums">
                {overview.activeDaysCount}/{overview.totalDaysCount} 天
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              累计完成 {overview.totalCompletedTasks} 项 · 日均 {overview.averageRate}%
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex rounded-xl bg-[var(--surface-control)] p-0.5 text-xs font-medium">
            {(
              [
                { id: '7d', label: '近7天' },
                { id: 'week', label: '本周' },
                { id: '14d', label: '14天' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticTap()
                  setRangeMode(tab.id)
                }}
                className={`min-h-[34px] rounded-[10px] px-2.5 py-1 transition duration-150 ${
                  rangeMode === tab.id
                    ? 'bg-white font-semibold text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => scrollByOffset(-240)}
              aria-label="向左滚动日期"
              className="ios-control grid h-9 w-9 place-items-center rounded-xl"
            >
              <ChevronLeftIcon size={16} />
            </button>
            <button
              type="button"
              onClick={() => scrollByOffset(240)}
              aria-label="向右滚动日期"
              className="ios-control grid h-9 w-9 place-items-center rounded-xl"
            >
              <ChevronRightIcon size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* 横滑日期胶囊 */}
      <div
        ref={scrollRef}
        className="no-scrollbar mt-3.5 flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 scroll-smooth"
      >
        {overview.days.map((d) => {
          const isSelected = d.date === activeDate
          const isFull = d.total > 0 && d.completed >= d.total
          const hasCheck = d.completed > 0

          return (
            <button
              key={d.date}
              type="button"
              data-date={d.date}
              onClick={() => {
                hapticTap()
                setSelectedDate(d.date)
              }}
              aria-label={`选择日期 ${d.date}，完成 ${d.completed}/${d.total}`}
              aria-pressed={isSelected}
              className={`flex w-[92px] shrink-0 snap-start flex-col justify-between rounded-2xl border p-2.5 text-left transition duration-150 active:scale-[0.97] ${
                isSelected
                  ? 'border-transparent bg-gradient-to-br from-[#FF7A3D] to-[#FF5E2B] text-white shadow-sm'
                  : hasCheck
                    ? 'border-[var(--hairline)] bg-[var(--surface-subcard)] text-[var(--text-primary)] hover:border-orange-400/50'
                    : 'border-[var(--hairline)] bg-[var(--surface-control)] text-[var(--text-muted)] hover:border-[var(--hairline-strong)]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold">{d.weekday}</span>
                <span className={`tabular-nums ${isSelected ? 'text-white/85' : 'text-[var(--text-subtle)]'}`}>
                  {d.shortDate}
                </span>
              </div>

              <div className="mt-2 flex items-baseline justify-between tabular-nums">
                <span className="text-[17px] font-bold leading-none">
                  {d.completed}
                  <span className={`text-[11px] font-normal ${isSelected ? 'text-white/75' : 'text-[var(--text-subtle)]'}`}>
                    /{d.total}
                  </span>
                </span>
                {isFull ? (
                  <span
                    className={`grid h-4 w-4 place-items-center rounded-full ${
                      isSelected ? 'bg-white/25 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    <CheckIcon size={10} strokeWidth={2.8} />
                  </span>
                ) : (
                  <span className={`text-[10px] font-medium ${isSelected ? 'text-white/90' : 'text-[var(--text-muted)]'}`}>
                    {d.rate}%
                  </span>
                )}
              </div>

              <div
                className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${
                  isSelected ? 'bg-white/25' : 'bg-[var(--surface-track)]'
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    isSelected ? 'bg-white' : isFull ? 'bg-emerald-500' : 'bg-[var(--accent-primary)]'
                  }`}
                  style={{ width: `${Math.min(100, d.rate)}%` }}
                />
              </div>
            </button>
          )
        })}
      </div>

      {/* 选中日精简摘要 */}
      {selectedDayItem && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] px-3.5 py-2.5 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-[var(--text-primary)] tabular-nums">
              <span className="text-[var(--accent-primary)]">
                {selectedDayItem.isToday ? '今天' : `${formatDateCN(selectedDayItem.date)} (${selectedDayItem.weekday})`}
              </span>
              <span className="mx-1.5 text-[var(--text-subtle)]">·</span>
              <span>完成 {selectedDayItem.completed}/{selectedDayItem.total}</span>
              {selectedDayItem.focusMinutes > 0 && (
                <>
                  <span className="mx-1.5 text-[var(--text-subtle)]">·</span>
                  <span>专注 {selectedDayItem.focusMinutes}m</span>
                </>
              )}
              {selectedDayItem.moodEmoji && <span className="ml-1.5">{selectedDayItem.moodEmoji}</span>}
            </p>
            {selectedDayItem.completedTitles.length > 0 && (
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                已完成：{selectedDayItem.completedTitles.join(' · ')}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {activeDate !== today && (
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  setSelectedDate(today)
                }}
                className="ios-control inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium"
              >
                <RotateCcwIcon size={13} />
                <span>回今天</span>
              </button>
            )}
            {onJumpToTasks && (
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  onJumpToTasks()
                }}
                className="inline-flex min-h-[36px] items-center rounded-xl bg-orange-500/12 px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-orange-500/20 active:scale-95"
              >
                {selectedDayItem.isToday ? '去清单' : '去补卡'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
