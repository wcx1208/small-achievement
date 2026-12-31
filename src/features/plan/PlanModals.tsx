import { useEffect, useMemo, useState } from 'react'
import { addDays, formatDateCN, isValidDateKey, weekdayCN } from '../../lib/date'
import { hapticSuccess, hapticTap } from '../../lib/haptics'
import { Modal } from '../../components/Modal'
import { CheckIcon, SparklesIcon } from '../../components/Icons'
import { ClockIcon, CalendarRangeIcon, TargetIcon } from './planIcons'
import {
  formatDurationLabel,
  generateBatchPlans,
  minutesToTime,
  timeToMinutes,
} from './planLogic'
import {
  GOAL_COLOR_LIST,
  GOAL_COLOR_THEMES,
  PLAN_SLOT_META,
  PLAN_SLOT_ORDER,
  type GoalColor,
  type GoalDraft,
  type LongTermGoal,
  type PlanItem,
  type PlanItemDraft,
  type PlanPrecision,
  type PlanSlot,
} from './types'

const QUICK_HOURS = ['07:00', '08:00', '09:00', '10:00', '14:00', '16:00', '19:00', '20:00', '21:00']
const DURATION_OPTIONS = [
  { label: '30分', minutes: 30 },
  { label: '1小时', minutes: 60 },
  { label: '1.5小时', minutes: 90 },
  { label: '2小时', minutes: 120 },
]
const WEEKDAY_BTNS = [
  { day: 1, label: '一' },
  { day: 2, label: '二' },
  { day: 3, label: '三' },
  { day: 4, label: '四' },
  { day: 5, label: '五' },
  { day: 6, label: '六' },
  { day: 0, label: '日' },
]

interface PlanItemModalProps {
  open: boolean
  initialItem: PlanItem | null
  defaultDate: string
  defaultPrecision?: PlanPrecision
  defaultGoalId?: string
  goals: LongTermGoal[]
  onClose: () => void
  onSave: (draft: PlanItemDraft) => Promise<boolean>
}

export function PlanItemModal({
  open,
  initialItem,
  defaultDate,
  defaultPrecision = 'flexible',
  defaultGoalId,
  goals,
  onClose,
  onSave,
}: PlanItemModalProps) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [precision, setPrecision] = useState<PlanPrecision>(defaultPrecision)
  const [slot, setSlot] = useState<PlanSlot>('anytime')
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('10:00')
  const [goalId, setGoalId] = useState<string>('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (initialItem) {
      setTitle(initialItem.title)
      setDate(initialItem.date)
      setPrecision(initialItem.precision)
      setSlot(initialItem.slot ?? 'anytime')
      setStartTime(initialItem.startTime ?? '09:00')
      setEndTime(initialItem.endTime ?? '10:00')
      setGoalId(initialItem.goalId ?? '')
      setNote(initialItem.note ?? '')
    } else {
      setTitle('')
      setDate(defaultDate)
      setPrecision(defaultPrecision)
      setSlot('anytime')
      setStartTime('09:00')
      setEndTime('10:00')
      setGoalId(defaultGoalId ?? '')
      setNote('')
    }
    setError('')
    setSaving(false)
  }, [open, initialItem, defaultDate, defaultPrecision, defaultGoalId])

  const activeGoals = goals.filter((g) => !g.archived || g.id === goalId)
  const durationLabel = precision === 'exact' ? formatDurationLabel(startTime, endTime) : ''

  const applyStartHour = (hhmm: string) => {
    hapticTap()
    const s = timeToMinutes(hhmm)
    const oldS = timeToMinutes(startTime)
    const oldE = timeToMinutes(endTime)
    const keepDur = oldS !== null && oldE !== null && oldE > oldS ? oldE - oldS : 60
    setStartTime(hhmm)
    if (s !== null) {
      setEndTime(minutesToTime(Math.min(23 * 60 + 59, s + keepDur)))
    }
    setError('')
  }

  const applyDuration = (minutes: number) => {
    hapticTap()
    const s = timeToMinutes(startTime)
    if (s !== null) {
      setEndTime(minutesToTime(Math.min(23 * 60 + 59, s + minutes)))
    }
    setError('')
  }

  const handleSubmit = async () => {
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('先写下要安排的小事名称吧')
      return
    }
    if (!isValidDateKey(date)) {
      setError('请选择有效的日期')
      return
    }
    if (precision === 'exact') {
      const s = timeToMinutes(startTime)
      const e = timeToMinutes(endTime)
      if (s === null || e === null || e <= s) {
        setError('结束时间需要晚于开始时间哦')
        return
      }
    }
    setSaving(true)
    setError('')
    try {
      const ok = await onSave({
        id: initialItem?.id,
        title: cleanTitle.slice(0, 60),
        date,
        precision,
        ...(precision === 'exact' ? { startTime, endTime } : { slot }),
        ...(goalId ? { goalId } : {}),
        ...(note.trim() ? { note: note.trim().slice(0, 300) } : {}),
      })
      if (ok) {
        hapticSuccess()
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal label={initialItem ? '编辑安排' : '新建安排'} open={open} onClose={onClose}>
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-2xl bg-orange-500/12 text-[var(--accent-primary)]">
          <ClockIcon size={18} />
        </span>
        <div>
          <h3 className="text-[17px] font-bold text-[var(--text-primary)]">
            {initialItem ? '调整这项安排' : '放进未来日历'}
          </h3>
          <p className="text-[11px] text-[var(--text-muted)]">精确到小时或只定个时段，怎么轻松怎么排</p>
        </div>
      </div>

      <div className="mt-4 space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">要做什么</label>
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              setError('')
            }}
            placeholder="比如：复习高数第三章、下午去跑 5 公里"
            maxLength={60}
            className="input w-full text-sm"
            autoFocus
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">哪一天</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="input w-full text-sm tabular-nums"
          />
        </div>

        {/* 双轨时间精度切换 */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">时间精度</label>
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[var(--surface-control)] p-1">
            {(
              [
                { id: 'flexible', title: '弹性时段', sub: '放进这天就安心' },
                { id: 'exact', title: '精确到小时', sub: '定好开始与结束' },
              ] as { id: PlanPrecision; title: string; sub: string }[]
            ).map((opt) => {
              const active = precision === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setPrecision(opt.id)
                    setError('')
                  }}
                  className={`min-h-[48px] rounded-xl px-3 py-1.5 text-center transition ${
                    active
                      ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="block text-xs font-bold">{opt.title}</span>
                  <span className="block text-[10px] opacity-80">{opt.sub}</span>
                </button>
              )
            })}
          </div>
        </div>

        {precision === 'flexible' ? (
          <div className="grid grid-cols-2 gap-2">
            {PLAN_SLOT_ORDER.map((id) => {
              const meta = PLAN_SLOT_META[id]
              const active = slot === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setSlot(id)
                  }}
                  className={`min-h-[50px] rounded-2xl border px-3 py-2 text-left transition active:scale-[0.98] ${
                    active
                      ? 'border-orange-400/60 bg-orange-500/12 text-[var(--accent-primary)]'
                      : 'border-[var(--hairline)] bg-[var(--surface-subcard)] text-[var(--text-primary)]'
                  }`}
                >
                  <span className="block text-xs font-bold">{meta.label}</span>
                  <span className="block text-[10px] text-[var(--text-muted)]">{meta.hint}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-3">
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-[var(--text-muted)]">快捷整点</p>
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                {QUICK_HOURS.map((h) => {
                  const active = startTime === h
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => applyStartHour(h)}
                      className={`min-h-[34px] shrink-0 rounded-full px-3 text-xs font-semibold tabular-nums transition ${
                        active
                          ? 'bg-[var(--accent-primary)] text-white'
                          : 'ios-control'
                      }`}
                    >
                      {h}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">开始时间</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value)
                    setError('')
                  }}
                  className="input w-full text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">结束时间</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value)
                    setError('')
                  }}
                  className="input w-full text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap gap-1.5">
                {DURATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => applyDuration(opt.minutes)}
                    className="ios-control min-h-[30px] rounded-full px-2.5 text-[11px] font-medium"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {durationLabel && (
                <span className="text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                  共 {durationLabel}
                </span>
              )}
            </div>
          </div>
        )}

        {activeGoals.length > 0 && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">关联长期目标（可选）</label>
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setGoalId('')}
                className={`min-h-[36px] shrink-0 rounded-full px-3 text-xs font-medium transition ${
                  !goalId ? 'bg-[var(--text-primary)] text-white dark:bg-white dark:text-[#1c1c1e]' : 'ios-control'
                }`}
              >
                独立安排
              </button>
              {activeGoals.map((g) => {
                const theme = GOAL_COLOR_THEMES[g.color]
                const active = goalId === g.id
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGoalId(g.id)}
                    className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                      active
                        ? `${theme.border} ${theme.softBg} ${theme.text} font-semibold`
                        : 'border-[var(--hairline)] bg-[var(--surface-subcard)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${theme.dot}`} />
                    <span className="max-w-[120px] truncate">{g.title}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">补充备注（可选）</label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="记下准备资料、地点或轻松的提醒…"
            rows={2}
            maxLength={300}
            className="input w-full resize-none text-sm leading-relaxed"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex gap-2.5 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary shrink-0 px-5">
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="btn-primary flex-1 disabled:opacity-45"
          >
            <CheckIcon size={16} />
            <span>{saving ? '保存中…' : initialItem ? '保存修改' : '放进日历'}</span>
          </button>
        </div>
      </div>
    </Modal>
  )
}

interface GoalModalProps {
  open: boolean
  initialGoal: LongTermGoal | null
  today: string
  onClose: () => void
  onSave: (draft: GoalDraft) => Promise<boolean>
}

export function GoalModal({ open, initialGoal, today, onClose, onSave }: GoalModalProps) {
  const [title, setTitle] = useState('')
  const [color, setColor] = useState<GoalColor>('orange')
  const [startDate, setStartDate] = useState(today)
  const [targetDate, setTargetDate] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (initialGoal) {
      setTitle(initialGoal.title)
      setColor(initialGoal.color)
      setStartDate(initialGoal.startDate)
      setTargetDate(initialGoal.targetDate ?? '')
      setNote(initialGoal.note ?? '')
    } else {
      setTitle('')
      setColor('orange')
      setStartDate(today)
      setTargetDate(addDays(today, 14))
      setNote('')
    }
    setError('')
    setSaving(false)
  }, [open, initialGoal, today])

  const handleSubmit = async () => {
    const clean = title.trim()
    if (!clean) {
      setError('给这个长期目标起个名字吧')
      return
    }
    if (!isValidDateKey(startDate)) {
      setError('请选择有效的开始日期')
      return
    }
    if (targetDate && (!isValidDateKey(targetDate) || targetDate < startDate)) {
      setError('截止日期需要晚于或等于开始日期')
      return
    }
    setSaving(true)
    try {
      const ok = await onSave({
        id: initialGoal?.id,
        title: clean.slice(0, 40),
        color,
        startDate,
        ...(targetDate ? { targetDate } : {}),
        ...(note.trim() ? { note: note.trim().slice(0, 240) } : {}),
      })
      if (ok) {
        hapticSuccess()
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal label={initialGoal ? '编辑长期目标' : '新建长期目标'} open={open} onClose={onClose}>
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-2xl bg-orange-500/12 text-[var(--accent-primary)]">
          <TargetIcon size={18} />
        </span>
        <div>
          <h3 className="text-[17px] font-bold text-[var(--text-primary)]">
            {initialGoal ? '编辑长期目标' : '新建长期目标'}
          </h3>
          <p className="text-[11px] text-[var(--text-muted)]">建好后可以一键铺进未来几天的日历里</p>
        </div>
      </div>

      <div className="mt-4 space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">目标名称</label>
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              setError('')
            }}
            placeholder="比如：英语六级冲刺、完成课程大作业"
            maxLength={40}
            className="input w-full text-sm"
            autoFocus
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">主题色</label>
          <div className="grid grid-cols-6 gap-2">
            {GOAL_COLOR_LIST.map((cid) => {
              const t = GOAL_COLOR_THEMES[cid]
              const active = color === cid
              return (
                <button
                  key={cid}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setColor(cid)
                  }}
                  aria-label={t.label}
                  className={`flex min-h-[44px] flex-col items-center justify-center rounded-2xl border transition active:scale-95 ${
                    active ? `${t.border} ${t.softBg}` : 'border-[var(--hairline)] bg-[var(--surface-subcard)]'
                  }`}
                >
                  <span
                    className={`h-5 w-5 rounded-full transition ${active ? 'scale-110 ring-2 ring-white dark:ring-[#1c1c1e]' : ''}`}
                    style={{ backgroundColor: t.swatch }}
                  />
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">开始日期</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value)
                setError('')
              }}
              className="input w-full text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">目标日期（可留空）</label>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => {
                setTargetDate(e.target.value)
                setError('')
              }}
              className="input w-full text-sm tabular-nums"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">温柔备注（可选）</label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="写下你的节奏底线或完成后的小奖励…"
            rows={2}
            maxLength={240}
            className="input w-full resize-none text-sm leading-relaxed"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex gap-2.5 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary shrink-0 px-5">
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="btn-primary flex-1 disabled:opacity-45"
          >
            <SparklesIcon size={16} />
            <span>{saving ? '保存中…' : initialGoal ? '保存目标' : '创建目标'}</span>
          </button>
        </div>
      </div>
    </Modal>
  )
}

interface BatchScheduleModalProps {
  open: boolean
  goal: LongTermGoal | null
  today: string
  existingPlans: PlanItem[]
  onClose: () => void
  onCommit: (items: PlanItem[]) => Promise<{ ok: boolean; added: number }>
}

export function BatchScheduleModal({
  open,
  goal,
  today,
  existingPlans,
  onClose,
  onCommit,
}: BatchScheduleModalProps) {
  const [titleTemplate, setTitleTemplate] = useState('')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(addDays(today, 6))
  const [weekdays, setWeekdays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6])
  const [precision, setPrecision] = useState<PlanPrecision>('flexible')
  const [slot, setSlot] = useState<PlanSlot>('evening')
  const [startTime, setStartTime] = useState('19:00')
  const [endTime, setEndTime] = useState('20:30')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const baseStartDate = goal && goal.startDate > today ? goal.startDate : today

  useEffect(() => {
    if (!open || !goal) return
    const anchorStart = goal.startDate > today ? goal.startDate : today
    setTitleTemplate(`${goal.title} · 第 {n} 天`)
    setStartDate(anchorStart)
    const defaultEnd = addDays(anchorStart, 6)
    setEndDate(goal.targetDate && goal.targetDate >= anchorStart && goal.targetDate < defaultEnd ? goal.targetDate : defaultEnd)
    setWeekdays([0, 1, 2, 3, 4, 5, 6])
    setPrecision('flexible')
    setSlot('evening')
    setStartTime('19:00')
    setEndTime('20:30')
    setNote('')
    setSaving(false)
  }, [open, goal, today])

  const preview = useMemo(() => {
    if (!goal) return { created: [] as PlanItem[], skippedDuplicates: 0, matchedDays: 0, error: undefined }
    return generateBatchPlans(
      {
        goalId: goal.id,
        titleTemplate,
        startDate,
        endDate,
        weekdays,
        precision,
        slot,
        startTime,
        endTime,
        note,
      },
      existingPlans,
    )
  }, [goal, titleTemplate, startDate, endDate, weekdays, precision, slot, startTime, endTime, note, existingPlans])

  const setQuickRange = (daysCount: number) => {
    hapticTap()
    setStartDate(baseStartDate)
    setEndDate(addDays(baseStartDate, daysCount - 1))
  }

  const toggleWeekday = (d: number) => {
    hapticTap()
    setWeekdays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))
  }

  const handleConfirm = async () => {
    if (preview.error || preview.created.length === 0) return
    setSaving(true)
    try {
      const res = await onCommit(preview.created)
      if (res.ok) {
        hapticSuccess()
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  const theme = goal ? GOAL_COLOR_THEMES[goal.color] : GOAL_COLOR_THEMES.orange

  return (
    <Modal label="排进未来几天" open={open && !!goal} onClose={onClose}>
      <div className="flex items-center gap-2">
        <span className={`grid h-9 w-9 place-items-center rounded-2xl ${theme.softBg} ${theme.text}`}>
          <CalendarRangeIcon size={18} />
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-[17px] font-bold text-[var(--text-primary)]">
            一键铺进未来日历
          </h3>
          <p className="truncate text-[11px] text-[var(--text-muted)]">
            {goal ? `目标：${goal.title}` : ''}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-3.5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">快捷跨度</label>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: '未来 3 天', days: 3 },
              { label: '未来 5 天', days: 5 },
              { label: '未来 7 天', days: 7 },
              { label: '未来 14 天', days: 14 },
            ].map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setQuickRange(opt.days)}
                className={`min-h-[36px] rounded-full px-3 text-xs font-semibold transition active:scale-95 ${
                  startDate === baseStartDate && endDate === addDays(baseStartDate, opt.days - 1)
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'ios-control'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input w-full text-xs tabular-nums"
              aria-label="批量开始日期"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input w-full text-xs tabular-nums"
              aria-label="批量结束日期"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--text-muted)]">星期筛选</label>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setWeekdays([0, 1, 2, 3, 4, 5, 6])}
                className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
              >
                每天
              </button>
              <button
                type="button"
                onClick={() => setWeekdays([1, 2, 3, 4, 5])}
                className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
              >
                工作日
              </button>
              <button
                type="button"
                onClick={() => setWeekdays([0, 6])}
                className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
              >
                周末
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {WEEKDAY_BTNS.map(({ day, label }) => {
              const active = weekdays.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleWeekday(day)}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition active:scale-95 ${
                    active ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            每步标题模板（支持 {'{n}'} 编号、{'{day}'} 星期）
          </label>
          <input
            type="text"
            value={titleTemplate}
            onChange={(e) => setTitleTemplate(e.target.value)}
            placeholder="如：背单词第 {n} 天"
            maxLength={60}
            className="input w-full text-sm"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">排程精度</label>
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[var(--surface-control)] p-1">
            <button
              type="button"
              onClick={() => setPrecision('flexible')}
              className={`min-h-[38px] rounded-xl text-xs font-semibold transition ${
                precision === 'flexible' ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]' : 'text-[var(--text-muted)]'
              }`}
            >
              弹性时段
            </button>
            <button
              type="button"
              onClick={() => setPrecision('exact')}
              className={`min-h-[38px] rounded-xl text-xs font-semibold transition ${
                precision === 'exact' ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]' : 'text-[var(--text-muted)]'
              }`}
            >
              精确到小时
            </button>
          </div>

          {precision === 'flexible' ? (
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {PLAN_SLOT_ORDER.map((sid) => (
                <button
                  key={sid}
                  type="button"
                  onClick={() => setSlot(sid)}
                  className={`min-h-[36px] rounded-xl text-xs font-medium transition ${
                    slot === sid ? 'bg-orange-500/15 font-semibold text-[var(--accent-primary)] ring-1 ring-orange-400/50' : 'ios-control'
                  }`}
                >
                  {PLAN_SLOT_META[sid].label.replace('全天随时', '全天')}
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="input w-full text-sm tabular-nums"
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="input w-full text-sm tabular-nums"
              />
            </div>
          )}
        </div>

        {/* 实时预览区 */}
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-3">
          {preview.error ? (
            <p className="text-xs font-medium text-red-600 dark:text-red-300">{preview.error}</p>
          ) : (
            <>
              <p className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                即将为你安排 {preview.created.length} 天
                {preview.skippedDuplicates > 0 ? `（自动跳过 ${preview.skippedDuplicates} 个重复项）` : ''}
              </p>
              {preview.created.length > 0 && (
                <div className="mt-2 space-y-1">
                  {preview.created.slice(0, 4).map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                      <span className="truncate">{item.title}</span>
                      <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                        {formatDateCN(item.date)} 周{weekdayCN(item.date)} ·{' '}
                        {item.precision === 'exact' ? `${item.startTime}-${item.endTime}` : PLAN_SLOT_META[item.slot ?? 'anytime'].label}
                      </span>
                    </div>
                  ))}
                  {preview.created.length > 4 && (
                    <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
                      还有 {preview.created.length - 4} 天同样已为你排好
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex gap-2.5 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary shrink-0 px-5">
            取消
          </button>
          <button
            type="button"
            disabled={saving || !!preview.error || preview.created.length === 0}
            onClick={() => void handleConfirm()}
            className="btn-primary flex-1 disabled:opacity-40"
          >
            <SparklesIcon size={16} />
            <span>{saving ? '铺排中…' : `确认安排 (${preview.created.length})`}</span>
          </button>
        </div>
      </div>
    </Modal>
  )
}
