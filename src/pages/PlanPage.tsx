import { useEffect, useMemo, useState } from 'react'
import { formatDateCN, weekdayCN } from '../lib/date'
import { hapticTap } from '../lib/haptics'
import { Modal } from '../components/Modal'
import { CheckIcon, EditIcon, PlusIcon, TrashIcon, XIcon } from '../components/Icons'
import { CalendarStrip, type PlanCalendarView } from '../features/plan/CalendarStrip'
import { GoalSection } from '../features/plan/GoalSection'
import { BatchScheduleModal, GoalModal, PlanItemModal } from '../features/plan/PlanModals'
import { AlertSoftIcon, ClockIcon, CornerUpRightIcon, LayersIcon } from '../features/plan/planIcons'
import {
  formatDurationLabel,
  formatRelativeDayLabel,
  getDayPlanSummary,
  getFutureDaysOverview,
  groupDayPlans,
} from '../features/plan/planLogic'
import {
  GOAL_COLOR_THEMES,
  PLAN_SLOT_META,
  type GoalDraft,
  type LongTermGoal,
  type PlanItem,
  type PlanItemDraft,
  type PlanPageActions,
  type PlanPrecision,
} from '../features/plan/types'

export interface PlanPageProps {
  plans: PlanItem[]
  longGoals: LongTermGoal[]
  today: string
  focusDateRequest?: { date: string; seq: number } | null
  actions: PlanPageActions
  onNotify?: (msg: string) => void
}

function GoalTag({ goal }: { goal?: LongTermGoal }) {
  if (!goal) return null
  const theme = GOAL_COLOR_THEMES[goal.color]
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${theme.softBg} ${theme.text}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${theme.dot}`} />
      <span className="truncate">{goal.title}</span>
    </span>
  )
}

/**
 * 计划模式主页面：
 * 温润安心的未来日历 + 精确到小时/弹性时段双轨排程 + 长期目标一键铺进未来日历
 */
export function PlanPage({ plans, longGoals, today, focusDateRequest, actions, onNotify }: PlanPageProps) {
  const [calendarView, setCalendarView] = useState<PlanCalendarView>('week')
  const [selectedDate, setSelectedDate] = useState(focusDateRequest?.date || today)
  const [monthAnchor, setMonthAnchor] = useState(focusDateRequest?.date || today)
  const [activeGoalFilter, setActiveGoalFilter] = useState<string | null>(null)

  useEffect(() => {
    if (!focusDateRequest?.date) return
    setSelectedDate(focusDateRequest.date)
    setMonthAnchor(focusDateRequest.date)
  }, [focusDateRequest])

  const [itemModalOpen, setItemModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<PlanItem | null>(null)
  const [newItemPrecision, setNewItemPrecision] = useState<PlanPrecision>('flexible')

  const [goalModalOpen, setGoalModalOpen] = useState(false)
  const [editingGoal, setEditingGoal] = useState<LongTermGoal | null>(null)

  const [batchGoal, setBatchGoal] = useState<LongTermGoal | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<{ type: 'plan' | 'goal'; id: string; title: string } | null>(null)

  const goalMap = useMemo(() => new Map(longGoals.map((g) => [g.id, g])), [longGoals])
  const filteredGoal = activeGoalFilter ? goalMap.get(activeGoalFilter) : undefined

  const dayGroups = useMemo(
    () => groupDayPlans(plans, selectedDate, activeGoalFilter),
    [plans, selectedDate, activeGoalFilter],
  )
  const daySummary = useMemo(
    () => getDayPlanSummary(plans, selectedDate, activeGoalFilter),
    [plans, selectedDate, activeGoalFilter],
  )
  const next7Total = useMemo(() => {
    const overview = getFutureDaysOverview(plans, today, 7, activeGoalFilter)
    return overview.reduce((sum, d) => sum + d.summary.pending, 0)
  }, [plans, today, activeGoalFilter])

  const relativeLabel = formatRelativeDayLabel(selectedDate, today)
  const isToday = selectedDate === today

  const openCreatePlan = (precision: PlanPrecision) => {
    hapticTap()
    setEditingItem(null)
    setNewItemPrecision(precision)
    setItemModalOpen(true)
  }

  const openEditPlan = (item: PlanItem) => {
    hapticTap()
    setEditingItem(item)
    setNewItemPrecision(item.precision)
    setItemModalOpen(true)
  }

  const handleSavePlan = async (draft: PlanItemDraft) => {
    const ok = await actions.savePlan(draft)
    if (ok && onNotify) {
      onNotify(draft.id ? '安排已更新' : `已放进 ${formatDateCN(draft.date)}`)
    }
    return ok
  }

  const handleSaveGoal = async (draft: GoalDraft) => {
    const ok = await actions.saveGoal(draft)
    if (ok && onNotify) {
      onNotify(draft.id ? '长期目标已更新' : '新目标已建好，点「排进未来几天」一键铺开吧')
    }
    return ok
  }

  const handleBatchCommit = async (items: PlanItem[]) => {
    const res = await actions.addPlansBatch(items)
    if (res.ok && onNotify) {
      onNotify(`已为你排好未来 ${res.added} 天安排，看到就很安心`)
    }
    return res
  }

  const handlePostpone = async (item: PlanItem) => {
    hapticTap()
    const ok = await actions.postponePlanToTomorrow(item.id)
    if (ok && onNotify) {
      onNotify(`「${item.title}」已轻柔顺延到次日`)
    }
  }

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return
    const target = confirmDelete
    setConfirmDelete(null)
    if (target.type === 'plan') {
      const ok = await actions.deletePlan(target.id)
      if (ok && onNotify) onNotify('已移除这条安排')
    } else {
      const ok = await actions.deleteGoal(target.id)
      if (ok) {
        if (activeGoalFilter === target.id) setActiveGoalFilter(null)
        onNotify?.('目标已删除（原排程保留为独立安排）')
      }
    }
  }

  const renderPlanRow = (item: PlanItem, opts: { showRail?: boolean; isOverlapping?: boolean }) => {
    const goal = item.goalId ? goalMap.get(item.goalId) : undefined
    const dur = item.precision === 'exact' ? formatDurationLabel(item.startTime, item.endTime) : ''
    const slotMeta = PLAN_SLOT_META[item.slot ?? 'anytime']

    return (
      <div
        key={item.id}
        className={`group flex flex-wrap items-start gap-2.5 rounded-2xl border p-3 transition sm:flex-nowrap ${
          item.completed
            ? 'border-[var(--hairline)] bg-[var(--surface-control)]/60 opacity-75'
            : 'border-[var(--hairline)] bg-[var(--surface-subcard)] hover:border-orange-400/35'
        }`}
      >
        {opts.showRail && (
          <div className="w-[46px] shrink-0 pt-0.5 text-right tabular-nums sm:w-[54px]">
            <p className="text-[13px] font-bold leading-none text-[var(--text-primary)]">
              {item.startTime}
            </p>
            <p className="mt-1 text-[10px] leading-none text-[var(--text-muted)]">
              {item.endTime}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            hapticTap()
            void actions.togglePlanCompleted(item.id)
          }}
          aria-label={item.completed ? `取消完成：${item.title}` : `标记完成：${item.title}`}
          className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border transition active:scale-90 ${
            item.completed
              ? 'border-transparent bg-emerald-500 text-white'
              : 'border-[var(--hairline-strong)] bg-[var(--surface-card)] text-transparent hover:border-orange-400'
          }`}
        >
          <CheckIcon size={14} strokeWidth={2.5} />
        </button>

        <div className="min-w-0 flex-1">
          <p
            className={`text-[14px] font-semibold leading-snug [overflow-wrap:anywhere] ${
              item.completed ? 'text-[var(--text-subtle)] line-through' : 'text-[var(--text-primary)]'
            }`}
          >
            {item.title}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {item.precision === 'flexible' ? (
              <span className="rounded-full bg-[var(--surface-control)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--text-secondary)]">
                {slotMeta.label}
              </span>
            ) : (
              dur && (
                <span className="rounded-full bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--accent-primary)] tabular-nums">
                  {dur}
                </span>
              )
            )}
            <GoalTag goal={goal} />
            {opts.isOverlapping && !item.completed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/14 px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-amber-700 dark:text-amber-300">
                <AlertSoftIcon size={11} />
                <span>时段有重叠</span>
              </span>
            )}
          </div>
          {item.note && (
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)] [overflow-wrap:anywhere]">{item.note}</p>
          )}
        </div>

        <div className="flex w-full shrink-0 items-center justify-end gap-1 pt-0.5 sm:w-auto sm:gap-0.5 sm:pt-0">
          {!item.completed && (
            <button
              type="button"
              onClick={() => void handlePostpone(item)}
              title="顺延到次日"
              aria-label={`将「${item.title}」顺延到次日`}
              className="ios-control grid h-9 w-9 place-items-center rounded-xl active:scale-90"
            >
              <CornerUpRightIcon size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={() => openEditPlan(item)}
            title="编辑"
            aria-label={`编辑「${item.title}」`}
            className="ios-control grid h-9 w-9 place-items-center rounded-xl active:scale-90"
          >
            <EditIcon size={14} />
          </button>
          <button
            type="button"
            onClick={() => {
              hapticTap()
              setConfirmDelete({ type: 'plan', id: item.id, title: item.title })
            }}
            title="删除"
            aria-label={`删除「${item.title}」`}
            className="ios-control grid h-9 w-9 place-items-center rounded-xl hover:text-red-500 active:scale-90"
          >
            <TrashIcon size={14} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="stagger-list space-y-4">
      {/* 头部标题区 */}
      <header className="flex items-end justify-between gap-2 pt-0.5">
        <div className="min-w-0">
          <p className="page-header-sub text-xs font-medium tabular-nums">
            {next7Total > 0 ? `未来 7 天已排好 ${next7Total} 项待办，节奏稳稳的` : '把未来几天轻轻排好，看到就很安心'}
          </p>
          <h1 className="page-header-title mt-0.5 text-[28px] font-bold leading-tight">计划</h1>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 pb-0.5">
          {!isToday && (
            <button
              type="button"
              onClick={() => {
                hapticTap()
                setSelectedDate(today)
                setMonthAnchor(today)
              }}
              className="glass-pill min-h-[38px] rounded-full px-3 text-xs font-semibold text-[var(--text-primary)] active:scale-95"
            >
              回今天
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreatePlan('flexible')}
            className="btn-primary min-h-[38px]! rounded-full! px-3.5! py-1.5! text-xs!"
          >
            <PlusIcon size={14} />
            <span>排程</span>
          </button>
        </div>
      </header>

      {/* 日历条 / 月历 / 未来 7 天总览 */}
      <CalendarStrip
        view={calendarView}
        onViewChange={setCalendarView}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
        monthAnchor={monthAnchor}
        onMonthAnchorChange={setMonthAnchor}
        today={today}
        plans={plans}
        goals={longGoals}
        activeGoalFilter={activeGoalFilter}
      />

      {/* 当前选中日期的排程工作区 */}
      <section className="card space-y-4" aria-label="当日排程">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[18px] font-bold text-[var(--text-primary)]">
                {relativeLabel} · {formatDateCN(selectedDate)}
              </h2>
              <span className="text-xs font-medium text-[var(--text-muted)]">
                周{weekdayCN(selectedDate)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
              {daySummary.hasPlans
                ? daySummary.allDone
                  ? `这一天安排的 ${daySummary.total} 项已全部完成`
                  : `已排 ${daySummary.total} 项（完成 ${daySummary.completed} · 弹性 ${daySummary.flexibleCount} · 定时 ${daySummary.exactCount}）`
                : '这一天留白，需要时随时放进一件轻松的安排'}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openCreatePlan('flexible')}
              className="btn-secondary min-h-[36px]! rounded-full! px-3! py-1! text-xs!"
            >
              + 弹性
            </button>
            <button
              type="button"
              onClick={() => openCreatePlan('exact')}
              className="btn-secondary min-h-[36px]! rounded-full! px-3! py-1! text-xs!"
            >
              + 定时
            </button>
          </div>
        </div>

        {/* 筛选提示条 */}
        {filteredGoal && (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--surface-control)] px-3 py-2 text-xs">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text-secondary)]">
              <span className={`h-2 w-2 shrink-0 rounded-full ${GOAL_COLOR_THEMES[filteredGoal.color].dot}`} />
              <span className="truncate">正在只看目标「{filteredGoal.title}」</span>
            </span>
            <button
              type="button"
              onClick={() => setActiveGoalFilter(null)}
              className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[var(--accent-primary)] hover:underline"
            >
              <XIcon size={12} />
              <span>显示全部</span>
            </button>
          </div>
        )}

        {!daySummary.hasPlans ? (
          <div className="glass-subcard rounded-2xl px-4 py-7 text-center">
            <p className="text-[14px] font-semibold text-[var(--text-primary)]">
              {isToday ? '今天还没有具体排程' : `${relativeLabel}还留着清爽的空白`}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              不必把每一小时都塞满，放进一两件确定要做的事就很踏实
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => openCreatePlan('flexible')}
                className="btn-secondary min-h-[40px]! rounded-full! px-4! text-xs!"
              >
                <LayersIcon size={14} />
                <span>加弹性安排</span>
              </button>
              <button
                type="button"
                onClick={() => openCreatePlan('exact')}
                className="btn-primary min-h-[40px]! rounded-full! px-4! text-xs!"
              >
                <ClockIcon size={14} />
                <span>加精确时段</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* 上区：弹性安排 */}
            {dayGroups.flexible.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-secondary)]">
                    <LayersIcon size={14} className="text-[var(--accent-primary)]" />
                    弹性安排
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {dayGroups.flexible.length} 项 · 不卡分钟
                  </span>
                </div>
                <div className="space-y-2">
                  {dayGroups.flexible.map((item) => renderPlanRow(item, { showRail: false }))}
                </div>
              </div>
            )}

            {/* 下区：精确时间轴 */}
            {dayGroups.exact.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-secondary)]">
                    <ClockIcon size={14} className="text-[var(--accent-primary)]" />
                    时间轴安排
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {dayGroups.exact.length} 项 · 按小时排布
                  </span>
                </div>
                <div className="space-y-2">
                  {dayGroups.exact.map((item) =>
                    renderPlanRow(item, {
                      showRail: true,
                      isOverlapping: dayGroups.overlappingIds.has(item.id),
                    }),
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 长期目标专属区 */}
      <GoalSection
        goals={longGoals}
        plans={plans}
        today={today}
        activeGoalFilter={activeGoalFilter}
        onToggleFilter={(gid) => setActiveGoalFilter((cur) => (cur === gid ? null : gid))}
        onCreateGoal={() => {
          setEditingGoal(null)
          setGoalModalOpen(true)
        }}
        onEditGoal={(goal) => {
          setEditingGoal(goal)
          setGoalModalOpen(true)
        }}
        onBatchSchedule={(goal) => setBatchGoal(goal)}
        onToggleArchiveGoal={(goal) => {
          hapticTap()
          void actions.setGoalArchived(goal.id, !goal.archived)
          onNotify?.(goal.archived ? '目标已恢复' : '目标已温柔归档')
        }}
        onDeleteGoal={(goal) => {
          hapticTap()
          setConfirmDelete({ type: 'goal', id: goal.id, title: goal.title })
        }}
        onTogglePlanCompleted={(id) => void actions.togglePlanCompleted(id)}
        onJumpToDate={(ds) => {
          setSelectedDate(ds)
          setMonthAnchor(ds)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
      />

      {/* 弹窗层 */}
      <PlanItemModal
        open={itemModalOpen}
        initialItem={editingItem}
        defaultDate={selectedDate}
        defaultPrecision={newItemPrecision}
        defaultGoalId={activeGoalFilter ?? undefined}
        goals={longGoals}
        onClose={() => setItemModalOpen(false)}
        onSave={handleSavePlan}
      />

      <GoalModal
        open={goalModalOpen}
        initialGoal={editingGoal}
        today={today}
        onClose={() => setGoalModalOpen(false)}
        onSave={handleSaveGoal}
      />

      <BatchScheduleModal
        open={!!batchGoal}
        goal={batchGoal}
        today={today}
        existingPlans={plans}
        onClose={() => setBatchGoal(null)}
        onCommit={handleBatchCommit}
      />

      <Modal
        label="确认删除"
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
      >
        <h3 className="text-[17px] font-bold text-[var(--text-primary)]">
          确认删除「{confirmDelete?.title}」？
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
          {confirmDelete?.type === 'goal'
            ? '删除目标后，已排入日历的安排会继续保留为独立事项，不会突然消失。'
            : '删除后该项安排将从这一天移除。'}
        </p>
        <div className="mt-4 flex gap-2.5">
          <button type="button" onClick={() => setConfirmDelete(null)} className="btn-secondary flex-1">
            先留着
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmDelete()}
            className="min-h-[44px] flex-1 rounded-2xl bg-red-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-600 active:scale-[0.98]"
          >
            确认删除
          </button>
        </div>
      </Modal>
    </div>
  )
}
