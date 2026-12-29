import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Repeat, Task, TaskCategory } from '../../data/types'
import {
  HABIT_TEMPLATES,
  REPEAT_LABELS,
  TASK_CATEGORIES,
  WEEKDAY_SHORT,
  getCategoryMeta,
} from '../../data/presets'
import { formatDateCN, formatTime, lastNDays } from '../../lib/date'
import {
  getHabitStrength,
  getTaskStreak,
  getTaskTotalCount,
  getTaskWeeklyDoneCount,
  getTodayStatus,
  isDoneCheckIn,
  isSkippedCheckIn,
} from '../../lib/stats'
import { Modal } from '../../components/Modal'
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  CategoryIcon,
  CheckIcon,
  CoffeeIcon,
  EditIcon,
  FlameIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SparklesIcon,
  TimerIcon,
  TrashIcon,
} from '../../components/Icons'
import { useData } from '../../store/DataContext'
import { burstAt } from '../rewards/celebrate'
import { hapticTap } from '../../lib/haptics'

function repeatBadgeText(task: Task, checkIns: { taskId: string; date: string; status?: string }[], activeDate: string): string {
  if (task.repeat === 'daily') return '每日'
  if (task.repeat === 'once') return '单次'
  if (task.repeat === 'weekdays') {
    const days = task.weekdays ?? [1, 2, 3, 4, 5]
    if (days.length === 5 && days.join(',') === '1,2,3,4,5') return '工作日'
    if (days.length === 2 && days.join(',') === '0,6') return '周末'
    return `周${days.map((d) => WEEKDAY_SHORT[d]).join('')}`
  }
  const target = task.weeklyTarget ?? 3
  const doneCount = getTaskWeeklyDoneCount(task.id, checkIns as never, activeDate)
  return `本周 ${doneCount}/${target} 次`
}

/** 精简 iOS 快速添加条：默认单行轻巧，展开支持周期（每日/指定日/周目标/单次）、分类、触发提示与习惯灵感库 */
export function QuickAdd({ initialCategory }: { initialCategory?: TaskCategory }) {
  const ctx = useData()
  const [title, setTitle] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [repeat, setRepeat] = useState<Repeat>('daily')
  const [category, setCategory] = useState<TaskCategory>(initialCategory ?? 'health')
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5])
  const [weeklyTarget, setWeeklyTarget] = useState(3)
  const [cue, setCue] = useState('')
  const [showTemplates, setShowTemplates] = useState(false)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    if (initialCategory) setCategory(initialCategory)
  }, [initialCategory])

  if (!ctx) return null
  const { addTask, data, notify } = ctx

  const existingTitles = new Set(data.tasks.filter((t) => !t.archived).map((t) => t.title))

  const submit = async () => {
    const t = title.trim()
    if (!t || adding) return
    setAdding(true)
    try {
      const ok = await addTask(t, repeat, category, {
        weekdays: repeat === 'weekdays' ? weekdays : undefined,
        weeklyTarget: repeat === 'weekly_target' ? weeklyTarget : undefined,
        cue: cue.trim() || undefined,
      })
      if (ok) {
        setTitle('')
        setCue('')
        notify(`已添加「${t}」`)
      }
    } finally {
      setAdding(false)
    }
  }

  const pickTemplate = async (tpl: (typeof HABIT_TEMPLATES)[number]) => {
    if (existingTitles.has(tpl.title) || adding) return
    setAdding(true)
    try {
      const ok = await addTask(tpl.title, tpl.repeat, tpl.category, {
        weeklyTarget: tpl.weeklyTarget,
        cue: tpl.cue,
      })
      if (ok) {
        hapticTap()
        notify(`已添加「${tpl.title}」`)
      }
    } finally {
      setAdding(false)
    }
  }

  const toggleWeekday = (d: number) => {
    setWeekdays((prev) => {
      if (prev.includes(d)) return prev.length > 1 ? prev.filter((x) => x !== d) : prev
      return [...prev, d].sort((a, b) => a - b)
    })
  }

  return (
    <section className="card">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            id="quick-add-task-input"
            value={title}
            onFocus={() => setExpanded(true)}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void submit()}
            placeholder="添加一件新习惯或小事…"
            aria-label="新任务名称"
            maxLength={36}
            className="input w-full pr-10"
          />
          <button
            type="button"
            onClick={() => setShowTemplates((v) => !v)}
            aria-label="打开灵感习惯库"
            title="灵感习惯库"
            className={`absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-xl transition ${
              showTemplates
                ? 'bg-orange-500/15 text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--surface-control)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SparklesIcon size={16} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!title.trim() || adding}
          className="btn-primary shrink-0 px-4 text-sm whitespace-nowrap disabled:opacity-40"
        >
          <PlusIcon size={17} />
          <span>{adding ? '添加中' : '添加'}</span>
        </button>
      </div>

      {/* 展开区：频率、分类、微步骤提示 */}
      {expanded && (
        <div className="anim-fade-in mt-3 space-y-3 border-t border-[var(--hairline)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1 rounded-xl bg-[var(--surface-control)] p-0.5 text-xs">
              {(['daily', 'weekdays', 'weekly_target', 'once'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRepeat(r)}
                  className={`min-h-[34px] rounded-[10px] px-2.5 py-1 font-medium transition ${
                    repeat === r
                      ? 'bg-white font-semibold text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {REPEAT_LABELS[r]}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              收起选项
            </button>
          </div>

          {repeat === 'weekdays' && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[var(--text-muted)]">重复日</span>
              <div className="flex flex-1 justify-between gap-1">
                {WEEKDAY_SHORT.map((label, idx) => {
                  const on = weekdays.includes(idx)
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleWeekday(idx)}
                      className={`grid h-9 w-9 place-items-center rounded-xl text-xs font-semibold transition ${
                        on
                          ? 'bg-[var(--accent-primary)] text-white'
                          : 'ios-control'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {repeat === 'weekly_target' && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--text-muted)]">每周目标次数</span>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setWeeklyTarget(n)}
                    className={`grid h-9 w-9 place-items-center rounded-xl font-semibold tabular-nums transition ${
                      weeklyTarget === n ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 5 语义分类 */}
          <div className="grid grid-cols-5 gap-1.5">
            {TASK_CATEGORIES.map((c) => {
              const active = category === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                    active
                      ? 'text-white shadow-xs'
                      : 'ios-control'
                  }`}
                  style={active ? { backgroundColor: c.hex } : undefined}
                >
                  <CategoryIcon category={c.id} size={13} />
                  <span>{c.label}</span>
                </button>
              )
            })}
          </div>

          <input
            value={cue}
            onChange={(e) => setCue(e.target.value)}
            placeholder="可选微提示（如：早起后先倒一杯温水）…"
            maxLength={40}
            className="input w-full py-2 text-[13px]"
          />
        </div>
      )}

      {/* 灵感习惯库抽屉 */}
      {showTemplates && (
        <div className="anim-fade-in mt-3.5 border-t border-[var(--hairline)] pt-3">
          <div className="mb-2.5 flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--text-muted)]">挑一件无压力的微习惯，一键加入</p>
            <button
              type="button"
              onClick={() => setShowTemplates(false)}
              className="text-xs text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
            >
              关闭
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {HABIT_TEMPLATES.map((tpl) => {
              const added = existingTitles.has(tpl.title)
              const meta = getCategoryMeta(tpl.category)
              return (
                <button
                  key={tpl.title}
                  type="button"
                  disabled={added || adding}
                  onClick={() => void pickTemplate(tpl)}
                  className={`flex min-h-[52px] items-center justify-between rounded-2xl border px-3 py-2 text-left transition duration-150 ${
                    added
                      ? 'border-[var(--hairline)] bg-[var(--surface-control)] opacity-55'
                      : 'border-[var(--hairline)] bg-[var(--surface-subcard)] hover:border-orange-400/50 active:scale-[0.99]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5 pr-2">
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white"
                      style={{ backgroundColor: meta.hex }}
                    >
                      <CategoryIcon category={tpl.category} size={14} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">{tpl.title}</p>
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {REPEAT_LABELS[tpl.repeat]} · {tpl.desc}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-[var(--accent-primary)]">
                    {added ? '已添加' : '+ 加入'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}

interface TaskListProps {
  onChecked: (task: Task, isRetroactive?: boolean) => void
  onStartFocus: (task: Task) => void
}

interface UndoState {
  task: Task
  date: string
  kind: 'removed' | 'skipped'
}

/**
 * 焕新 iOS 打卡清单（修复 P1 #8 / P2 #17 / P2 #22，升级单行宽幅布局 + 今日休整 Skip + 5天点阵 + 排序）：
 * - 左侧语义色竖条，中部充足单行标题与习惯强度/连胜元信息，右侧精致圆形打勾圈 + 独立更多菜单
 * - 分类筛选同时过滤待完成/已完成/已休整，空分类展示专属引导不误报庆祝
 * - 撤销条绑定确切日期，切换回今天绝不误切当天打卡
 */
export function TaskList({ onChecked, onStartFocus }: TaskListProps) {
  const ctx = useData()
  const [menuId, setMenuId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftCategory, setDraftCategory] = useState<TaskCategory>('life')
  const [draftRepeat, setDraftRepeat] = useState<Repeat>('daily')
  const [draftWeekdays, setDraftWeekdays] = useState<number[]>([1, 2, 3, 4, 5])
  const [draftWeeklyTarget, setDraftWeeklyTarget] = useState(3)
  const [draftCue, setDraftCue] = useState('')
  const [filterCat, setFilterCat] = useState<TaskCategory | 'all'>('all')
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set())
  const [justCheckedId, setJustCheckedId] = useState<string | null>(null)
  const [undoState, setUndoState] = useState<UndoState | null>(null)
  const busyIds = useRef(new Set<string>())
  const undoTimer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(undoTimer.current), [])

  const today = ctx?.today ?? ''
  const last5Days = useMemo(() => (today ? lastNDays(5, today) : []), [today])

  if (!ctx) return null
  const {
    data,
    selectedDate,
    setSelectedDate,
    toggleCheckIn,
    skipCheckIn,
    updateTask,
    moveTask,
    deleteTask,
    setArchived,
    updateSettings,
    resetData,
    notify,
  } = ctx

  const activeDate = selectedDate || today
  const isViewingPast = activeDate !== today
  const showFiveDayStrip = data.settings.showFiveDayStrip === true
  const status = getTodayStatus(data.tasks, data.checkIns, activeDate)
  const menuTask = data.tasks.find((t) => t.id === menuId) ?? null
  const activeTaskList = data.tasks.filter((t) => !t.archived)

  // 修复 P2 #17：分类筛选同时作用于 pending、doneToday、skippedToday
  const matchesCat = (t: Task) => filterCat === 'all' || (t.category ?? 'life') === filterCat
  const filteredPending = status.pending.filter(matchesCat)
  const filteredDone = status.doneToday.filter((item) => matchesCat(item.task))
  const filteredSkipped = status.skippedToday.filter((item) => matchesCat(item.task))
  const filteredTotal = filteredPending.length + filteredDone.length
  const activeCategoryMeta = filterCat === 'all' ? null : getCategoryMeta(filterCat)

  const showUndo = (task: Task, date: string, kind: 'removed' | 'skipped') => {
    window.clearTimeout(undoTimer.current)
    setUndoState({ task, date, kind })
    undoTimer.current = window.setTimeout(() => setUndoState(null), 5000)
  }

  const handleCheck = async (task: Task, e: MouseEvent<HTMLButtonElement>, explicitDate?: string) => {
    const key = `${task.id}|${explicitDate ?? activeDate}`
    if (busyIds.current.has(key)) return
    busyIds.current.add(key)
    setPendingIds(new Set(busyIds.current))
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX || rect.left + rect.width / 2
    const y = e.clientY || rect.top + rect.height / 2
    // 修复 P1 #9：非补卡模式传 undefined，确保跨零点前未刷新时写入新的一天
    const targetDateParam = explicitDate ?? (isViewingPast ? activeDate : undefined)
    const capturedDate = explicitDate ?? activeDate
    try {
      const result = await toggleCheckIn(task.id, targetDateParam)
      if (result === 'added') {
        setUndoState(null)
        setJustCheckedId(task.id)
        window.setTimeout(() => setJustCheckedId((curr) => (curr === task.id ? null : curr)), 480)
        // 克制动效：单次打卡给精致轻彩带，全部完成再重点庆祝
        burstAt(x, y)
        hapticTap()
        if (!explicitDate && !isViewingPast) {
          onChecked(task, false)
        } else {
          notify(`已补卡 ${formatDateCN(capturedDate)}「${task.title}」`)
          onChecked(task, true)
        }
      } else if (result === 'removed') {
        showUndo(task, capturedDate, 'removed')
      }
    } finally {
      busyIds.current.delete(key)
      setPendingIds(new Set(busyIds.current))
    }
  }

  const handleSkip = async (task: Task) => {
    const targetDateParam = isViewingPast ? activeDate : undefined
    const res = await skipCheckIn(task.id, targetDateParam)
    if (res === 'skipped') {
      hapticTap()
      notify(`「${task.title}」今日温和休整，连胜与强度已保留`)
      closeMenu()
    } else if (res === 'restored') {
      hapticTap()
      notify(`已恢复「${task.title}」到待完成清单`)
      closeMenu()
    }
  }

  // 修复 P1 #8：恢复撤销时使用被撤销记录的原始日期
  const undo = async () => {
    const state = undoState
    if (!state) return
    setUndoState(null)
    window.clearTimeout(undoTimer.current)
    const result = await toggleCheckIn(state.task.id, state.date)
    if (result === 'added') {
      hapticTap()
      notify(`已恢复 ${state.date === today ? '今天' : formatDateCN(state.date)}「${state.task.title}」`)
    }
  }

  const closeMenu = () => {
    setMenuId(null)
    setEditing(false)
    setConfirmDelete(false)
  }

  const focusQuickAddInput = () => {
    const el = document.getElementById('quick-add-task-input') as HTMLInputElement | null
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.focus()
    }
  }

  const menuTaskIdx = menuTask ? activeTaskList.findIndex((t) => t.id === menuTask.id) : -1
  const menuTaskIsSkipped = menuTask
    ? data.checkIns.some((c) => c.taskId === menuTask.id && c.date === activeDate && isSkippedCheckIn(c))
    : false

  return (
    <>
      {/* 历史补卡提示条 */}
      {isViewingPast && (
        <div className="anim-fade-in mb-3 flex items-center justify-between gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CalendarIcon size={15} />
            <span>正在查看 {formatDateCN(activeDate)}，点右侧圆圈即可补打卡</span>
          </span>
          <button
            type="button"
            onClick={() => setSelectedDate(today)}
            className="min-h-[36px] shrink-0 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95"
          >
            回今天
          </button>
        </div>
      )}

      <section className="card">
        {/* 标题 + 5日迷你点阵开关 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {isViewingPast ? `${formatDateCN(activeDate)}清单` : '今日习惯'}
            </h2>
            <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
              {filteredDone.length}/{filteredTotal}
              {filteredSkipped.length > 0 && ` · 休整 ${filteredSkipped.length}`}
            </span>
          </div>

          {status.total > 0 && (
            <button
              type="button"
              onClick={() => {
                hapticTap()
                void updateSettings({ showFiveDayStrip: !showFiveDayStrip })
              }}
              aria-pressed={showFiveDayStrip}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-medium transition ${
                showFiveDayStrip
                  ? 'bg-orange-500/14 text-[var(--accent-primary)]'
                  : 'ios-control'
              }`}
            >
              <span className="flex gap-0.5">
                <span className="h-1.5 w-1.5 rounded-full bg-current opacity-50" />
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
              </span>
              <span>5日点阵</span>
            </button>
          )}
        </div>

        {/* 语义分类筛选条 */}
        {status.total + status.skippedToday.length > 0 && (
          <div className="no-scrollbar -mx-1 mt-3 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
            <button
              type="button"
              onClick={() => setFilterCat('all')}
              className={`min-h-[34px] shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                filterCat === 'all'
                  ? 'bg-[var(--text-primary)] text-white dark:bg-white dark:text-[#111217]'
                  : 'ios-control'
              }`}
            >
              全部
            </button>
            {TASK_CATEGORIES.map((c) => {
              const active = filterCat === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setFilterCat(c.id)}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition ${
                    active ? 'text-white shadow-2xs' : 'ios-control'
                  }`}
                  style={active ? { backgroundColor: c.hex } : undefined}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: active ? '#fff' : c.hex }}
                  />
                  <span>{c.label}</span>
                </button>
              )
            })}
          </div>
        )}

        {/* 待完成清单 / 空状态 */}
        <div className="mt-3.5">
          {filteredPending.length === 0 ? (
            <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] px-4 py-6 text-center">
              {status.total === 0 && status.skippedToday.length === 0 ? (
                <>
                  <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                    还没有安排小事，从最轻松的一件开始吧
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    哪怕只是喝一杯温水或散步 10 分钟，也值得被记下
                  </p>
                  <div className="mt-3.5 flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={focusQuickAddInput} className="btn-primary text-xs">
                      <PlusIcon size={15} />
                      <span>添加第一件小事</span>
                    </button>
                    {data.tasks.length === 0 && (
                      <button
                        type="button"
                        onClick={() => void resetData('seed')}
                        className="btn-secondary text-xs"
                      >
                        <SparklesIcon size={14} />
                        <span>载入示例习惯</span>
                      </button>
                    )}
                  </div>
                </>
              ) : filteredTotal === 0 && filteredSkipped.length === 0 && activeCategoryMeta ? (
                /* 修复 P2 #17：该分类下根本没有任何任务时，展示温和空分类引导，绝不误报庆祝 */
                <>
                  <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                    「{activeCategoryMeta.label}」分类下还没有小事
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    可以在下方添加一个{activeCategoryMeta.label}类习惯，或回到全部清单
                  </p>
                  <div className="mt-3.5 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFilterCat('all')}
                      className="btn-secondary text-xs"
                    >
                      查看全部分类
                    </button>
                    <button
                      type="button"
                      onClick={focusQuickAddInput}
                      className="btn-primary text-xs"
                    >
                      <PlusIcon size={15} />
                      <span>去添加</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-emerald-500/14 text-emerald-600 dark:text-emerald-400">
                    <CheckIcon size={22} strokeWidth={2.5} />
                  </div>
                  <p className="mt-2 text-[15px] font-semibold text-[var(--text-primary)]">
                    {activeCategoryMeta
                      ? `「${activeCategoryMeta.label}」分类下的小事已全部搞定`
                      : `${isViewingPast ? formatDateCN(activeDate) : '今天'}的小事都圆满完成啦`}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    享受属于你的轻松时刻，不需要再给自己加压
                  </p>
                  {activeCategoryMeta && (
                    <button
                      type="button"
                      onClick={() => setFilterCat('all')}
                      className="btn-secondary mt-3 text-xs"
                    >
                      查看全部分类
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            <ul className="space-y-2">
              {filteredPending.map((t) => {
                const meta = getCategoryMeta(t.category)
                const tStreak = getTaskStreak(t.id, data.checkIns, today)
                const strength = t.repeat !== 'once' ? getHabitStrength(t, data.checkIns, today) : 0
                const busy = pendingIds.has(`${t.id}|${activeDate}`)
                return (
                  <li
                    key={t.id}
                    className="glass-subcard group relative overflow-hidden rounded-2xl transition hover:border-[var(--hairline-strong)]"
                  >
                    {/* 左侧语义分类色细条 */}
                    <span
                      aria-hidden="true"
                      className="absolute bottom-2.5 left-0 top-2.5 w-[3.5px] rounded-r-full"
                      style={{ backgroundColor: meta.hex }}
                    />

                    <div className="flex items-center gap-2 py-2.5 pl-3.5 pr-1.5">
                      {/* 充足宽度的单行标题 + 精简元信息 */}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                          {t.title}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--text-muted)] tabular-nums">
                          <span className="inline-flex items-center gap-1 font-medium" style={{ color: meta.hex }}>
                            {meta.label}
                          </span>
                          <span>{repeatBadgeText(t, data.checkIns, activeDate)}</span>
                          {tStreak > 0 && (
                            <span className="inline-flex items-center gap-0.5 font-medium text-[var(--accent-primary)]">
                              <FlameIcon size={12} filled />
                              {tStreak}天
                            </span>
                          )}
                          {strength > 0 && (
                            <span className="rounded-md bg-[var(--surface-control)] px-1.5 py-0.2 text-[11px] font-medium text-[var(--text-secondary)]">
                              强度 {strength}%
                            </span>
                          )}
                          {t.cue && (
                            <span className="truncate text-[11px] text-[var(--text-subtle)]">· {t.cue}</span>
                          )}
                        </div>
                      </div>

                      {/* 右侧克制 2 按钮：更多菜单 + 精致 iOS 圆形打勾圈（绝不挤占标题宽度） */}
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuId(t.id)
                            setEditing(false)
                            setConfirmDelete(false)
                          }}
                          aria-label={`「${t.title}」更多操作`}
                          className="grid h-11 w-9 place-items-center rounded-xl text-[var(--text-subtle)] transition hover:bg-[var(--surface-control)] hover:text-[var(--text-primary)]"
                        >
                          <MoreHorizontalIcon size={18} />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => void handleCheck(t, e)}
                          disabled={busy}
                          aria-label={isViewingPast ? `补打卡「${t.title}」` : `完成「${t.title}」`}
                          className="grid h-11 w-11 place-items-center rounded-xl transition active:scale-90 disabled:opacity-40"
                        >
                          <span
                            className={`grid h-7 w-7 place-items-center rounded-full border-2 bg-transparent transition-all duration-150 ${meta.ringClass}`}
                          >
                            {busy && (
                              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--accent-primary)] border-t-transparent" />
                            )}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* 可选 5 日迷你点阵条（1-tap 回溯与速览） */}
                    {showFiveDayStrip && t.repeat !== 'once' && (
                      <div className="flex items-center justify-between border-t border-[var(--hairline)] px-3.5 py-1.5">
                        <span className="text-[11px] text-[var(--text-subtle)]">近 5 日</span>
                        <div className="flex items-center gap-1.5">
                          {last5Days.map((d) => {
                            const ci = data.checkIns.find((c) => c.taskId === t.id && c.date === d)
                            const isDone = ci && isDoneCheckIn(ci)
                            const isSkip = ci && isSkippedCheckIn(ci)
                            const labelDay = d.slice(8).replace(/^0/, '')
                            return (
                              <button
                                key={d}
                                type="button"
                                onClick={(e) => void handleCheck(t, e, d)}
                                aria-label={`${d} ${t.title}`}
                                title={`${d} ${isDone ? '已完成' : isSkip ? '已休整' : '未打卡'}`}
                                className={`grid h-7 w-7 place-items-center rounded-full text-[10px] font-semibold tabular-nums transition active:scale-90 ${
                                  isDone
                                    ? 'text-white'
                                    : isSkip
                                      ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                                      : 'bg-[var(--surface-control)] text-[var(--text-muted)] hover:bg-[var(--surface-control-hover)]'
                                }`}
                                style={isDone ? { backgroundColor: meta.hex } : undefined}
                              >
                                {isDone ? <CheckIcon size={12} strokeWidth={2.6} /> : labelDay}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* 今日休整（Skip）区域：温和保留连胜与习惯强度 */}
        {filteredSkipped.length > 0 && (
          <div className="mt-4 border-t border-[var(--hairline)] pt-3">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 tabular-nums">
              <CoffeeIcon size={14} />
              <span>今日休整 · {filteredSkipped.length}（已保留连胜）</span>
            </p>
            <ul className="space-y-1.5">
              {filteredSkipped.map(({ task, checkIn }) => (
                <li
                  key={checkIn.id}
                  className="flex items-center gap-2.5 rounded-2xl border border-amber-500/20 bg-amber-500/8 px-3 py-2"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-300">
                    <CoffeeIcon size={14} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px] text-[var(--text-secondary)]">
                    {task.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => void skipCheckIn(task.id, isViewingPast ? activeDate : undefined)}
                    className="min-h-[36px] shrink-0 rounded-xl px-2.5 text-xs font-medium text-amber-700 transition hover:bg-amber-500/15 dark:text-amber-300"
                  >
                    恢复待办
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 已完成清单 */}
        {filteredDone.length > 0 && (
          <div className="mt-4 border-t border-[var(--hairline)] pt-3.5">
            <p className="mb-2 text-xs font-medium text-[var(--text-muted)] tabular-nums">
              {isViewingPast ? `${formatDateCN(activeDate)}已完成` : '已完成'} · {filteredDone.length}
            </p>
            <ul className="space-y-1.5">
              {filteredDone.map(({ task, checkIn }) => {
                const meta = getCategoryMeta(task.category)
                const tStreak = getTaskStreak(task.id, data.checkIns, today)
                const isJustChecked = justCheckedId === task.id
                return (
                  <li
                    key={checkIn.id}
                    className="flex items-center gap-2 rounded-2xl bg-[var(--surface-control)] py-1.5 pl-1.5 pr-1.5"
                  >
                    <button
                      type="button"
                      onClick={(e) => void handleCheck(task, e)}
                      disabled={pendingIds.has(`${task.id}|${activeDate}`)}
                      aria-label={`撤销「${task.title}」的完成`}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-xl transition active:scale-90 disabled:opacity-40"
                    >
                      <span
                        className={`grid h-7 w-7 place-items-center rounded-full text-white ${isJustChecked ? 'anim-pop' : ''}`}
                        style={{ backgroundColor: meta.hex }}
                      >
                        <CheckIcon size={14} strokeWidth={2.7} className={isJustChecked ? 'anim-check-draw' : ''} />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] text-[var(--text-muted)] line-through">
                        {task.title}
                        {task.archived && (
                          <span className="ml-1.5 inline-block rounded bg-[var(--surface-control)] px-1.5 py-0.5 text-[10px] no-underline">
                            已归档
                          </span>
                        )}
                      </p>
                      <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)] tabular-nums">
                        <span>{meta.label}</span>
                        <span>·</span>
                        <span>{formatTime(checkIn.completedAt)}</span>
                        {tStreak > 1 && (
                          <>
                            <span>·</span>
                            <span className="font-medium text-[var(--accent-primary)]">连胜 {tStreak} 天</span>
                          </>
                        )}
                      </p>
                    </div>
                    {!task.archived && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuId(task.id)
                          setEditing(false)
                          setConfirmDelete(false)
                        }}
                        aria-label={`「${task.title}」更多操作`}
                        className="grid h-10 w-9 shrink-0 place-items-center rounded-xl text-[var(--text-subtle)] transition hover:bg-[var(--surface-control-hover)] hover:text-[var(--text-primary)]"
                      >
                        <MoreHorizontalIcon size={17} />
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>

      {/* 撤销提示条（精确记录日期，修复 P1 #8；Portal 挂到 body 避免被父容器裁剪） */}
      {undoState &&
        (typeof document !== 'undefined'
          ? createPortal(
              <div
                role="status"
                className="fixed inset-x-0 bottom-[calc(5.6rem+env(safe-area-inset-bottom))] z-40 px-4 lg:bottom-6"
              >
                <div className="mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-white/15 bg-[#1c1c1e]/95 px-4 py-2.5 text-[13px] text-white shadow-xl backdrop-blur-md">
                  <span className="min-w-0 flex-1 truncate">
                    已撤销 {undoState.date === today ? '' : `${formatDateCN(undoState.date)} `}「{undoState.task.title}」
                  </span>
                  <button
                    type="button"
                    onClick={() => void undo()}
                    className="min-h-[38px] shrink-0 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-orange-300 transition hover:bg-white/25"
                  >
                    恢复打卡
                  </button>
                </div>
              </div>,
              document.body,
            )
          : null)}

      {/* iOS 任务操作抽屉：专注 / 今日休整 / 排序 / 编辑 / 归档 / 删除 */}
      <Modal label="任务操作" open={!!menuTask} onClose={closeMenu} closeOnBackdrop={!editing}>
        {menuTask && !editing && (
          <>
            <p className="text-center text-[17px] font-bold text-[var(--text-primary)]">{menuTask.title}</p>
            <p className="mt-1 mb-4 text-center text-xs text-[var(--text-muted)] tabular-nums">
              {getCategoryMeta(menuTask.category).label} · {REPEAT_LABELS[menuTask.repeat]} · 累计{' '}
              {getTaskTotalCount(menuTask.id, data.checkIns)} 次
              {menuTask.repeat !== 'once' && ` · 习惯强度 ${getHabitStrength(menuTask, data.checkIns, today)}%`}
            </p>
            <div className="space-y-2">
              <button
                type="button"
                className="sheet-btn"
                onClick={() => {
                  const target = menuTask
                  closeMenu()
                  onStartFocus(target)
                }}
              >
                <TimerIcon size={17} className="text-[var(--accent-primary)]" />
                <span>开启专注计时</span>
              </button>

              <button
                type="button"
                className="sheet-btn"
                onClick={() => void handleSkip(menuTask)}
              >
                <CoffeeIcon size={17} className="text-amber-500" />
                <span>{menuTaskIsSkipped ? '取消今日休整' : '今日休整（保留连胜不断档）'}</span>
              </button>

              {/* 排序调整（修复 P2 #22 缺失排序） */}
              {!menuTask.archived && activeTaskList.length > 1 && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={menuTaskIdx <= 0}
                    onClick={async () => {
                      if (await moveTask(menuTask.id, 'up')) hapticTap()
                    }}
                    className="sheet-btn disabled:opacity-35"
                  >
                    <ArrowUpIcon size={16} />
                    <span>上移一位</span>
                  </button>
                  <button
                    type="button"
                    disabled={menuTaskIdx < 0 || menuTaskIdx >= activeTaskList.length - 1}
                    onClick={async () => {
                      if (await moveTask(menuTask.id, 'down')) hapticTap()
                    }}
                    className="sheet-btn disabled:opacity-35"
                  >
                    <ArrowDownIcon size={16} />
                    <span>下移一位</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                className="sheet-btn"
                onClick={() => {
                  setDraftTitle(menuTask.title)
                  setDraftCategory(menuTask.category ?? 'life')
                  setDraftRepeat(menuTask.repeat)
                  setDraftWeekdays(menuTask.weekdays ?? [1, 2, 3, 4, 5])
                  setDraftWeeklyTarget(menuTask.weeklyTarget ?? 3)
                  setDraftCue(menuTask.cue ?? '')
                  setEditing(true)
                }}
              >
                <EditIcon size={16} />
                <span>编辑习惯与周期</span>
              </button>

              <button
                type="button"
                className="sheet-btn"
                onClick={async () => {
                  if (await setArchived(menuTask.id, true)) {
                    notify(`已归档「${menuTask.title}」，历史打卡记录完整保留`)
                    closeMenu()
                  }
                }}
              >
                <ArchiveIcon size={16} />
                <span>归档（移出今日，保留历史）</span>
              </button>

              {!confirmDelete ? (
                <button
                  type="button"
                  className="sheet-btn text-red-500 dark:text-red-400"
                  onClick={() => setConfirmDelete(true)}
                >
                  <TrashIcon size={16} />
                  <span>删除任务（清除打卡历史）</span>
                </button>
              ) : (
                <div className="space-y-2 rounded-2xl border border-red-500/25 bg-red-500/8 p-3">
                  <p className="text-center text-xs text-red-600 dark:text-red-300">
                    确认彻底删除「{menuTask.title}」及其打卡记录？如需保留历史请选「归档」。
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn-secondary flex-1 text-xs"
                      onClick={() => setConfirmDelete(false)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="min-h-[44px] flex-1 rounded-2xl bg-red-500 text-xs font-semibold text-white transition active:scale-95"
                      onClick={async () => {
                        const name = menuTask.title
                        if (await deleteTask(menuTask.id)) {
                          notify(`已删除「${name}」`)
                          closeMenu()
                        }
                      }}
                    >
                      确认删除
                    </button>
                  </div>
                </div>
              )}

              <button type="button" className="btn-secondary w-full text-[var(--text-muted)]" onClick={closeMenu}>
                关闭
              </button>
            </div>
          </>
        )}

        {menuTask && editing && (
          <>
            <p className="mb-3 text-center text-[17px] font-bold text-[var(--text-primary)]">编辑习惯</p>
            <input
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              maxLength={36}
              className="input w-full"
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(['daily', 'weekdays', 'weekly_target', 'once'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setDraftRepeat(r)}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                    draftRepeat === r ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
                  }`}
                >
                  {REPEAT_LABELS[r]}
                </button>
              ))}
            </div>
            {draftRepeat === 'weekdays' && (
              <div className="mt-2.5 flex justify-between gap-1">
                {WEEKDAY_SHORT.map((label, idx) => {
                  const on = draftWeekdays.includes(idx)
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setDraftWeekdays((prev) =>
                          prev.includes(idx)
                            ? prev.length > 1
                              ? prev.filter((x) => x !== idx)
                              : prev
                            : [...prev, idx].sort((a, b) => a - b),
                        )
                      }
                      className={`grid h-9 w-9 place-items-center rounded-xl text-xs font-semibold ${
                        on ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            )}
            {draftRepeat === 'weekly_target' && (
              <div className="mt-2.5 flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)]">每周目标</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setDraftWeeklyTarget(n)}
                      className={`grid h-9 w-9 place-items-center rounded-xl font-semibold tabular-nums ${
                        draftWeeklyTarget === n ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="mt-3 grid grid-cols-5 gap-1.5">
              {TASK_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setDraftCategory(c.id)}
                  className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1 text-xs font-medium transition ${
                    draftCategory === c.id ? 'text-white' : 'ios-control'
                  }`}
                  style={draftCategory === c.id ? { backgroundColor: c.hex } : undefined}
                >
                  <CategoryIcon category={c.id} size={13} />
                  <span>{c.label}</span>
                </button>
              ))}
            </div>
            <input
              value={draftCue}
              onChange={(e) => setDraftCue(e.target.value)}
              placeholder="可选微提示（如：睡前把书放在枕边）…"
              maxLength={40}
              className="input mt-3 w-full py-2 text-[13px]"
            />
            <div className="mt-4 flex gap-2.5">
              <button type="button" className="btn-secondary shrink-0 px-5" onClick={() => setEditing(false)}>
                返回
              </button>
              <button
                type="button"
                className="btn-primary flex-1 disabled:opacity-40"
                disabled={!draftTitle.trim()}
                onClick={async () => {
                  if (
                    await updateTask(menuTask.id, {
                      title: draftTitle.trim(),
                      category: draftCategory,
                      repeat: draftRepeat,
                      weekdays: draftRepeat === 'weekdays' ? draftWeekdays : undefined,
                      weeklyTarget: draftRepeat === 'weekly_target' ? draftWeeklyTarget : undefined,
                      cue: draftCue,
                    })
                  ) {
                    notify('已保存修改')
                    closeMenu()
                  }
                }}
              >
                保存
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  )
}
