import { useEffect, useRef, useState } from 'react'
import { Modal } from '../../components/Modal'
import { CalendarIcon, PlusIcon } from '../../components/Icons'
import { DEFAULT_TAGS, MOOD_OPTIONS } from '../../data/presets'
import { todayStr } from '../../lib/date'
import { useData } from '../../store/DataContext'
import type { MoodInput } from '../../store/DataContext'

interface MoodModalProps {
  open: boolean
  /** checkin：完成打卡后的轻量引导；diary：主动记录心情（带日期与标签） */
  mode: 'checkin' | 'diary'
  /** 显式传入默认日期（避免从手账打开时泄漏今日页的回溯日期，修复 P1 #10） */
  defaultDate?: string
  taskTitle?: string
  initialIdx?: number | null
  onClose: () => void
  onSubmit?: (input: Omit<MoodInput, 'relatedTaskId'>) => Promise<boolean | void> | boolean | void
  onSkip?: () => void
}

/**
 * 心情记录弹窗（修复 P1 #10）：
 * 1. 新添加的自定义标签立刻展示在标签列表中可点按切换，不再隐身
 * 2. 使用显式 defaultDate（缺省 today），不跨页泄漏 Today 的历史回溯日期
 * 3. 仅在 open 从 false -> true 时初始化表单，跨零点绝不清空正在输入的草稿
 */
export function MoodModal({
  open,
  mode,
  defaultDate,
  taskTitle,
  initialIdx = null,
  onClose,
  onSubmit,
  onSkip,
}: MoodModalProps) {
  const ctx = useData()
  const [idx, setIdx] = useState<number | null>(initialIdx)
  const [text, setText] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [custom, setCustom] = useState('')
  const [date, setDate] = useState(defaultDate || todayStr())
  const [saving, setSaving] = useState(false)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setIdx(initialIdx ?? null)
      setText('')
      setTags([])
      setCustom('')
      setDate(defaultDate || todayStr())
      setSaving(false)
    }
    wasOpenRef.current = open
  }, [open, initialIdx, defaultDate])

  if (!ctx) return null
  const { data } = ctx

  const toggleTag = (t: string) => setTags((ts) => (ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t]))
  const addCustom = () => {
    const t = custom.trim().slice(0, 10)
    if (t && !tags.includes(t)) setTags((ts) => [...ts, t])
    setCustom('')
  }

  // 修复 P1 #10：将当前已添加但尚未提交的自定义标签并入展示列表，立即可见且可取消勾选
  const allTags = Array.from(new Set([...DEFAULT_TAGS, ...data.settings.customTags, ...tags]))
  const selectedMood = idx !== null ? MOOD_OPTIONS[idx] : null

  const save = async () => {
    if (idx === null || saving) return
    const opt = MOOD_OPTIONS[idx]
    setSaving(true)
    try {
      await onSubmit?.({ date, emoji: opt.emoji, score: opt.score, tags, text: text.trim() })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal label="记录心情" open={open} onClose={onClose} closeOnBackdrop={false}>
      <div className="text-center">
        <h3 className="text-[18px] font-bold text-[var(--text-primary)]">
          {mode === 'checkin' ? '完成啦，此刻感觉如何？' : '记录此刻心情'}
        </h3>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          {mode === 'checkin'
            ? `「${taskTitle}」已打卡，顺手记一下感受吧（可跳过）`
            : '接纳当下的每一种情绪，好坏都值得被温柔看见'}
        </p>
      </div>

      {/* 心情 5 档（带柔和色晕反馈） */}
      <div
        className="mt-4 flex items-center justify-between rounded-2xl px-2 py-2.5 transition-colors duration-200"
        style={{
          backgroundColor: selectedMood ? `${selectedMood.tint}14` : 'var(--surface-control)',
        }}
      >
        {MOOD_OPTIONS.map((m, i) => {
          const active = idx === i
          return (
            <button
              key={m.emoji}
              type="button"
              onClick={() => setIdx(i)}
              aria-label={m.label}
              aria-pressed={active}
              className={`flex h-14 w-14 flex-col items-center justify-center rounded-2xl transition-all duration-150 ${
                active
                  ? 'scale-105 bg-white shadow-sm ring-2 dark:bg-[#2a2d3a]'
                  : 'opacity-70 hover:opacity-100'
              }`}
              style={active ? { ['--tw-ring-color' as string]: m.tint } : undefined}
            >
              <span className="text-2xl leading-none">{m.emoji}</span>
              <span className="mt-1 text-[10px] font-medium text-[var(--text-secondary)]">{m.label}</span>
            </button>
          )
        })}
      </div>

      {mode === 'diary' && (
        <>
          <label className="mt-3 flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <CalendarIcon size={15} />
            <span>日期</span>
            <input
              type="date"
              value={date}
              max={todayStr()}
              onChange={(e) => setDate(e.target.value || todayStr())}
              className="input flex-1 py-2 text-[14px]"
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {allTags.map((t) => {
              const active = tags.includes(t)
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleTag(t)}
                  className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-medium transition-colors duration-150 ${
                    active ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
                  }`}
                >
                  {t}
                </button>
              )
            })}
          </div>
          <div className="mt-2.5 flex gap-2">
            <input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addCustom()
                }
              }}
              placeholder="自定义情绪标签…"
              maxLength={10}
              className="input flex-1 py-2 text-[14px]"
            />
            <button
              type="button"
              onClick={addCustom}
              disabled={!custom.trim()}
              className="btn-secondary shrink-0 px-3.5 text-xs disabled:opacity-40"
            >
              <PlusIcon size={14} />
              <span>添加标签</span>
            </button>
          </div>
        </>
      )}

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="写一句话给自己吧（可不填）"
        maxLength={120}
        rows={2}
        className="input mt-3 w-full resize-none"
      />

      <div className="mt-4 flex gap-2.5">
        {mode === 'checkin' ? (
          <button type="button" onClick={onSkip} className="btn-secondary shrink-0 px-5">
            跳过
          </button>
        ) : (
          <button type="button" onClick={onClose} className="btn-secondary shrink-0 px-5">
            取消
          </button>
        )}
        <button
          type="button"
          onClick={() => void save()}
          disabled={idx === null || saving}
          className="btn-primary flex-1 disabled:opacity-40"
        >
          {saving ? '保存中…' : '保存心情'}
        </button>
      </div>
    </Modal>
  )
}
