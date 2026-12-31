import { useState } from 'react'
import { formatDateCN } from '../../lib/date'
import { hapticTap } from '../../lib/haptics'
import {
  ArchiveIcon,
  CheckIcon,
  ChevronRightIcon,
  EditIcon,
  PlusIcon,
  TrashIcon,
} from '../../components/Icons'
import { CalendarRangeIcon, TargetIcon } from './planIcons'
import { formatRelativeDayLabel, getGoalProgress } from './planLogic'
import {
  GOAL_COLOR_THEMES,
  PLAN_SLOT_META,
  type LongTermGoal,
  type PlanItem,
} from './types'

interface GoalSectionProps {
  goals: LongTermGoal[]
  plans: PlanItem[]
  today: string
  activeGoalFilter: string | null
  onToggleFilter: (goalId: string) => void
  onCreateGoal: () => void
  onEditGoal: (goal: LongTermGoal) => void
  onBatchSchedule: (goal: LongTermGoal) => void
  onToggleArchiveGoal: (goal: LongTermGoal) => void
  onDeleteGoal: (goal: LongTermGoal) => void
  onTogglePlanCompleted: (id: string) => void
  onJumpToDate: (date: string) => void
}

export function GoalSection({
  goals,
  plans,
  today,
  activeGoalFilter,
  onToggleFilter,
  onCreateGoal,
  onEditGoal,
  onBatchSchedule,
  onToggleArchiveGoal,
  onDeleteGoal,
  onTogglePlanCompleted,
  onJumpToDate,
}: GoalSectionProps) {
  const [expandedIds, setExpandedIds] = useState<string[]>([])
  const [showArchived, setShowArchived] = useState(false)

  const activeGoals = goals.filter((g) => !g.archived)
  const archivedGoals = goals.filter((g) => g.archived)
  const visibleGoals = showArchived ? goals : activeGoals

  const toggleExpand = (id: string) => {
    hapticTap()
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <section className="card space-y-3.5" aria-label="长期目标">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-orange-500/12 text-[var(--accent-primary)]">
            <TargetIcon size={17} />
          </span>
          <div>
            <h2 className="text-[16px] font-bold text-[var(--text-primary)]">长期目标</h2>
            <p className="text-[11px] text-[var(--text-muted)]">把大任务一键铺进未来日历，每天踏实推进</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {archivedGoals.length > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="btn-secondary min-h-[36px]! rounded-full! px-3! py-1! text-xs!"
            >
              {showArchived ? '隐藏已归档' : `已归档 ${archivedGoals.length}`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              hapticTap()
              onCreateGoal()
            }}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-orange-500/12 px-3 py-1 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-orange-500/18 active:scale-95"
          >
            <PlusIcon size={14} />
            <span>新目标</span>
          </button>
        </div>
      </div>

      {visibleGoals.length === 0 ? (
        <div className="glass-subcard rounded-2xl px-4 py-6 text-center">
          <p className="text-[13px] font-medium text-[var(--text-secondary)]">
            还没有长期目标
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
            比如「备考六级」「完成机械课程设计」「保持每周三跑」，建好后一键铺进未来几天就很安心
          </p>
          <button
            type="button"
            onClick={onCreateGoal}
            className="btn-primary mt-3.5 min-h-[40px]! rounded-full! px-5! text-xs!"
          >
            <PlusIcon size={14} />
            <span>建一个长期目标</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleGoals.map((goal) => {
            const theme = GOAL_COLOR_THEMES[goal.color]
            const progress = getGoalProgress(goal, plans, today)
            const expanded = expandedIds.includes(goal.id)
            const filtering = activeGoalFilter === goal.id

            const countdownText =
              progress.daysRemaining === null
                ? '节奏自由推进'
                : progress.daysRemaining === 0
                  ? '今天截止'
                  : progress.daysRemaining > 0
                    ? `距截止还剩 ${progress.daysRemaining} 天`
                    : `已过目标日 ${Math.abs(progress.daysRemaining)} 天`

            return (
              <article
                key={goal.id}
                className={`relative overflow-hidden rounded-2xl border transition ${
                  filtering
                    ? `${theme.border} ${theme.softBg}`
                    : 'border-[var(--hairline)] bg-[var(--surface-subcard)]'
                } ${goal.archived ? 'opacity-70' : ''}`}
              >
                {/* 左侧柔和主题色条 */}
                <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${theme.bar}`} />

                <div className="p-3.5 pl-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-[15px] font-bold text-[var(--text-primary)]">{goal.title}</h3>
                        {goal.archived && (
                          <span className="rounded-full bg-[var(--surface-control)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                            已归档
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                        <span className={progress.isOverdue ? 'text-amber-600 dark:text-amber-400' : ''}>
                          {countdownText}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          已安排 {progress.total} 步（完成 {progress.completed}）
                        </span>
                      </div>
                      {goal.note && (
                        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {goal.note}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditGoal(goal)}
                        aria-label={`编辑目标：${goal.title}`}
                        className="ios-control grid h-9 w-9 place-items-center rounded-xl"
                      >
                        <EditIcon size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleArchiveGoal(goal)}
                        aria-label={goal.archived ? `恢复目标：${goal.title}` : `归档目标：${goal.title}`}
                        className="ios-control grid h-9 w-9 place-items-center rounded-xl"
                      >
                        <ArchiveIcon size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal)}
                        aria-label={`删除目标：${goal.title}`}
                        className="ios-control grid h-9 w-9 place-items-center rounded-xl hover:text-red-500"
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  </div>

                  {/* 圆润进度条 */}
                  <div className="mt-3 flex items-center gap-2.5">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-track)]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${theme.bar}`}
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                    <span className={`shrink-0 text-[11px] font-bold tabular-nums ${theme.text}`}>
                      {progress.percent}%
                    </span>
                  </div>

                  {/* 快捷操作按钮行 */}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {!goal.archived && (
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap()
                          onBatchSchedule(goal)
                        }}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${theme.border} ${theme.softBg} ${theme.text}`}
                      >
                        <CalendarRangeIcon size={14} />
                        <span>排进未来几天</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        hapticTap()
                        onToggleFilter(goal.id)
                      }}
                      className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium transition active:scale-95 ${
                        filtering
                          ? 'bg-[var(--text-primary)] text-white dark:bg-white dark:text-[#1c1c1e]'
                          : 'ios-control'
                      }`}
                    >
                      <span>{filtering ? '已筛选日历' : '只看此目标'}</span>
                    </button>

                    {progress.total > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(goal.id)}
                        className="ios-control inline-flex min-h-[38px] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium active:scale-95"
                      >
                        <span>{expanded ? '收起清单' : `展开排程 (${progress.total})`}</span>
                        <ChevronRightIcon
                          size={13}
                          className={`transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
                        />
                      </button>
                    )}
                  </div>

                  {/* 展开的未来/全部排程清单 */}
                  {expanded && progress.items.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-[var(--hairline)] pt-3">
                      {progress.items.map((item) => {
                        const rel = formatRelativeDayLabel(item.date, today)
                        const timeLabel =
                          item.precision === 'exact' && item.startTime
                            ? `${item.startTime}-${item.endTime ?? ''}`
                            : PLAN_SLOT_META[item.slot ?? 'anytime'].label
                        return (
                          <div
                            key={item.id}
                            className="flex items-center gap-2 rounded-xl bg-[var(--surface-card)] px-2.5 py-2"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                hapticTap()
                                onTogglePlanCompleted(item.id)
                              }}
                              aria-label={item.completed ? `取消完成：${item.title}` : `完成：${item.title}`}
                              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border transition active:scale-90 ${
                                item.completed
                                  ? 'border-transparent bg-emerald-500 text-white'
                                  : 'border-[var(--hairline-strong)] text-transparent hover:border-orange-400'
                              }`}
                            >
                              <CheckIcon size={13} strokeWidth={2.6} />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                hapticTap()
                                onJumpToDate(item.date)
                              }}
                              className="min-w-0 flex-1 text-left"
                            >
                              <p
                                className={`truncate text-xs font-medium ${
                                  item.completed
                                    ? 'text-[var(--text-subtle)] line-through'
                                    : 'text-[var(--text-primary)]'
                                }`}
                              >
                                {item.title}
                              </p>
                              <p className="mt-0.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                                {rel} · {formatDateCN(item.date)} · {timeLabel}
                              </p>
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
