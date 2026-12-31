import { formatDateCN, weekdayCN } from '../../lib/date'
import { hapticTap } from '../../lib/haptics'
import { ChevronLeftIcon, ChevronRightIcon } from '../../components/Icons'
import {
  getDayNumber,
  getDayPlanSummary,
  getFutureDaysOverview,
  getMonthCalendarGrid,
  getMonthTitleCN,
  getWeekDays,
  shiftMonth,
} from './planLogic'
import { GOAL_COLOR_THEMES, type LongTermGoal, type PlanItem } from './types'

export type PlanCalendarView = 'week' | 'month' | 'overview'

interface CalendarStripProps {
  view: PlanCalendarView
  onViewChange: (v: PlanCalendarView) => void
  selectedDate: string
  onSelectDate: (ds: string) => void
  monthAnchor: string
  onMonthAnchorChange: (ds: string) => void
  today: string
  plans: PlanItem[]
  goals: LongTermGoal[]
  activeGoalFilter: string | null
}

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

function resolveDotColor(goalId: string | undefined, goals: LongTermGoal[]): string {
  if (!goalId) return 'bg-[#ff7a3d]'
  const goal = goals.find((g) => g.id === goalId)
  return goal ? GOAL_COLOR_THEMES[goal.color].dot : 'bg-[#ff7a3d]'
}

function DayDots({
  goalIds,
  total,
  allDone,
  selected,
  goals,
}: {
  goalIds: string[]
  total: number
  allDone: boolean
  selected: boolean
  goals: LongTermGoal[]
}) {
  if (total === 0) return <span className="mt-1 h-1.5 w-1.5 rounded-full bg-transparent" aria-hidden="true" />
  const dotSources = goalIds.length > 0 ? goalIds.slice(0, 3) : [undefined]
  return (
    <span className="mt-1 inline-flex items-center gap-[3px]">
      {dotSources.map((gid, i) => (
        <span
          key={`${gid ?? 'plain'}-${i}`}
          className={`h-1.5 w-1.5 rounded-full ${
            selected
              ? 'bg-white/90'
              : allDone
                ? 'bg-emerald-500/80'
                : resolveDotColor(gid, goals)
          }`}
        />
      ))}
    </span>
  )
}

export function CalendarStrip({
  view,
  onViewChange,
  selectedDate,
  onSelectDate,
  monthAnchor,
  onMonthAnchorChange,
  today,
  plans,
  goals,
  activeGoalFilter,
}: CalendarStripProps) {
  const weekDays = getWeekDays(selectedDate, true)
  const [y, m] = monthAnchor.split('-').map(Number)
  const monthCells = getMonthCalendarGrid(y, m - 1)
  const overviewDays = getFutureDaysOverview(plans, today, 7, activeGoalFilter)

  const handleShiftWeek = (deltaDays: number) => {
    hapticTap()
    const [sy, sm, sd] = selectedDate.split('-').map(Number)
    const next = new Date(sy, sm - 1, sd + deltaDays)
    const ds = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
    onSelectDate(ds)
    onMonthAnchorChange(ds)
  }

  const handleShiftMonth = (delta: number) => {
    hapticTap()
    onMonthAnchorChange(shiftMonth(monthAnchor, delta))
  }

  return (
    <section className="card p-4 sm:p-5" aria-label="计划日历">
      {/* 顶栏：月份标题与视图切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {view !== 'overview' && (
            <button
              type="button"
              onClick={() => (view === 'week' ? handleShiftWeek(-7) : handleShiftMonth(-1))}
              aria-label={view === 'week' ? '上一周' : '上一月'}
              className="ios-control grid h-9 w-9 place-items-center rounded-full active:scale-90"
            >
              <ChevronLeftIcon size={16} />
            </button>
          )}
          <span className="min-w-[82px] text-center text-[15px] font-bold text-[var(--text-primary)] tabular-nums">
            {view === 'overview'
              ? '未来 7 天'
              : getMonthTitleCN(view === 'week' ? selectedDate : monthAnchor)}
          </span>
          {view !== 'overview' && (
            <button
              type="button"
              onClick={() => (view === 'week' ? handleShiftWeek(7) : handleShiftMonth(1))}
              aria-label={view === 'week' ? '下一周' : '下一月'}
              className="ios-control grid h-9 w-9 place-items-center rounded-full active:scale-90"
            >
              <ChevronRightIcon size={16} />
            </button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="日历视图切换"
          className="inline-flex rounded-full bg-[var(--surface-control)] p-1"
        >
          {(
            [
              { id: 'week', label: '周条' },
              { id: 'month', label: '月历' },
              { id: 'overview', label: '未来7天' },
            ] as { id: PlanCalendarView; label: string }[]
          ).map((item) => {
            const active = view === item.id
            return (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  if (!active) hapticTap()
                  onViewChange(item.id)
                  if (item.id === 'month') onMonthAnchorChange(selectedDate)
                }}
                className={`min-h-[32px] rounded-full px-3 text-xs font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-white font-semibold text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* 周条视图 */}
      {view === 'week' && (
        <div className="mt-3.5 grid grid-cols-7 gap-1.5">
          {weekDays.map((ds) => {
            const summary = getDayPlanSummary(plans, ds, activeGoalFilter)
            const isSelected = ds === selectedDate
            const isToday = ds === today
            return (
              <button
                key={ds}
                type="button"
                onClick={() => {
                  hapticTap()
                  onSelectDate(ds)
                }}
                aria-label={`${formatDateCN(ds)} 星期${weekdayCN(ds)}${summary.total > 0 ? `，已安排 ${summary.total} 项` : '，暂无安排'}`}
                aria-pressed={isSelected}
                className={`relative flex min-h-[72px] flex-col items-center justify-center rounded-2xl border px-1 py-2 transition active:scale-95 ${
                  isSelected
                    ? 'border-transparent [background:var(--accent-gradient)] text-white shadow-sm'
                    : isToday
                      ? 'border-orange-400/45 bg-orange-500/8 text-[var(--text-primary)] dark:bg-orange-400/12'
                      : 'border-[var(--hairline)] bg-[var(--surface-subcard)] text-[var(--text-primary)] hover:border-orange-400/40'
                }`}
              >
                <span
                  className={`text-[10px] font-medium ${
                    isSelected ? 'text-white/85' : isToday ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {isToday ? '今天' : weekdayCN(ds)}
                </span>
                <span className="mt-1 text-[16px] font-bold leading-none tabular-nums">
                  {getDayNumber(ds)}
                </span>
                <DayDots
                  goalIds={summary.goalIds}
                  total={summary.total}
                  allDone={summary.allDone}
                  selected={isSelected}
                  goals={goals}
                />
                {summary.total > 0 && (
                  <span
                    className={`mt-0.5 text-[9px] font-semibold leading-none tabular-nums ${
                      isSelected ? 'text-white/90' : summary.allDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {summary.allDone ? '完成' : `${summary.total}项`}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* 整月日历视图 */}
      {view === 'month' && (
        <div className="mt-3.5">
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEK_LABELS.map((w) => (
              <span key={w} className="pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                {w}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {monthCells.map((cell) => {
              const summary = getDayPlanSummary(plans, cell.date, activeGoalFilter)
              const isSelected = cell.date === selectedDate
              const isToday = cell.date === today
              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    onSelectDate(cell.date)
                    if (!cell.inMonth) onMonthAnchorChange(cell.date)
                  }}
                  aria-label={`${formatDateCN(cell.date)}${summary.total > 0 ? `，已安排 ${summary.total} 项` : ''}`}
                  aria-pressed={isSelected}
                  className={`flex min-h-[52px] flex-col items-center justify-center rounded-2xl border py-1.5 transition active:scale-95 ${
                    isSelected
                      ? 'border-transparent [background:var(--accent-gradient)] text-white shadow-xs'
                      : isToday
                        ? 'border-orange-400/50 bg-orange-500/8 text-[var(--text-primary)] dark:bg-orange-400/12'
                        : summary.hasPlans
                          ? 'border-[var(--hairline)] bg-[var(--surface-subcard)] text-[var(--text-primary)] hover:border-orange-400/40'
                          : 'border-transparent text-[var(--text-primary)] hover:bg-[var(--surface-control)]'
                  } ${!cell.inMonth && !isSelected ? 'opacity-40' : ''}`}
                >
                  <span className={`text-[13px] font-semibold leading-none tabular-nums ${isToday && !isSelected ? 'text-[var(--accent-primary)]' : ''}`}>
                    {cell.day}
                  </span>
                  <DayDots
                    goalIds={summary.goalIds}
                    total={summary.total}
                    allDone={summary.allDone}
                    selected={isSelected}
                    goals={goals}
                  />
                  {summary.total > 0 && (
                    <span
                      className={`mt-0.5 text-[9px] font-semibold leading-none tabular-nums ${
                        isSelected ? 'text-white/90' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {summary.total}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <p className="mt-2.5 text-center text-[11px] text-[var(--text-muted)]">
            彩色圆点代表当日已安排事项 · 轻点任意日期展开当天排程
          </p>
        </div>
      )}

      {/* 未来 7 天安心总览 */}
      {view === 'overview' && (
        <div className="mt-3.5 space-y-2">
          {overviewDays.map((day) => {
            const isSelected = day.date === selectedDate
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => {
                  hapticTap()
                  onSelectDate(day.date)
                  onMonthAnchorChange(day.date)
                }}
                className={`flex min-h-[58px] w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                  isSelected
                    ? 'border-orange-400/55 bg-orange-500/8 dark:bg-orange-400/12'
                    : 'border-[var(--hairline)] bg-[var(--surface-subcard)] hover:border-orange-400/35'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[13px] font-bold ${day.date === today ? 'text-[var(--accent-primary)]' : 'text-[var(--text-primary)]'}`}>
                      {day.relativeLabel}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {formatDateCN(day.date)} · {day.weekday}
                    </span>
                  </div>
                  {day.previewItems.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {day.previewItems.slice(0, 3).map((item) => {
                        const dot = resolveDotColor(item.goalId, goals)
                        return (
                          <span
                            key={item.id}
                            className={`inline-flex max-w-[140px] items-center gap-1 rounded-full bg-[var(--surface-control)] px-2 py-0.5 text-[10px] ${
                              item.completed ? 'text-[var(--text-subtle)] line-through' : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
                            <span className="truncate">
                              {item.precision === 'exact' && item.startTime ? `${item.startTime} ` : ''}
                              {item.title}
                            </span>
                          </span>
                        )
                      })}
                      {day.summary.total > 3 && (
                        <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                          +{day.summary.total - 3}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px] text-[var(--text-subtle)]">这一天暂时留白，随时轻松安排</p>
                  )}
                </div>

                <div className="shrink-0 text-right">
                  {day.summary.hasPlans ? (
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                        day.summary.allDone
                          ? 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300'
                          : 'bg-orange-500/12 text-[var(--accent-primary)]'
                      }`}
                    >
                      {day.summary.allDone ? '已全部完成' : `${day.summary.total} 项`}
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-[var(--surface-control)] px-2.5 py-1 text-[11px] text-[var(--text-muted)]">
                      留白
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
