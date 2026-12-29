import { useEffect, useState } from 'react'
import { useData } from '../../store/DataContext'
import { useFocus } from '../../store/FocusContext'
import type { TimerDisplayStyle } from '../../store/FocusContext'
import { Modal } from '../../components/Modal'
import { ProgressRing } from '../../components/ProgressRing'
import { SOUNDSCAPE_OPTIONS } from '../../lib/soundscape'
import {
  CheckCircleIcon,
  CheckIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  TimerIcon,
  VolumeIcon,
  VolumeOffIcon,
} from '../../components/Icons'

const PRESET_MINUTES = [
  { min: 5, label: '5 分', sub: '破冰' },
  { min: 15, label: '15 分', sub: '轻量' },
  { min: 25, label: '25 分', sub: '标准' },
  { min: 45, label: '45 分', sub: '深度' },
]

const DISPLAY_STYLES: { id: TimerDisplayStyle; label: string }[] = [
  { id: 'exact', label: '精确' },
  { id: 'approx', label: '柔和' },
  { id: 'percent', label: '进度' },
]

/**
 * 沉浸式专注空间（Focus Sanctuary）：
 * - 修复 P0 #1：暂停状态下关闭弹窗绝不抹除持久化，仅隐藏弹窗
 * - 修复 P1 #6：完成态准确归属 done.taskTitle
 * - 升级：番茄钟 + 心流正向计时（自动赚取休息预算）+ 低焦虑显示切换 + 0-KB 离线白噪音 + 3 秒收尾复盘
 */
export function FocusModal() {
  const dataCtx = useData()
  const {
    focus,
    done,
    modalOpen,
    minutes,
    mode,
    displayStyle,
    sound,
    alsoCheckIn,
    setMode,
    setDisplayStyle,
    setSound,
    setPresetMinutes,
    setAlsoCheckIn,
    closeModal,
    start,
    pause,
    resume,
    reset,
    completeEarly,
    acknowledgeDone,
    saveDoneReflection,
    checkInDoneTask,
  } = useFocus()

  const [confirmExit, setConfirmExit] = useState(false)
  const [reflection, setReflection] = useState('')
  const [savingReflection, setSavingReflection] = useState(false)

  useEffect(() => {
    if (!modalOpen) {
      setConfirmExit(false)
      setReflection('')
      setSavingReflection(false)
    }
  }, [modalOpen])

  if (!dataCtx) return null
  const { data } = dataCtx

  const status = focus.status
  const isFlow = focus.mode === 'flowtime'
  const effectiveDisplayStyle: TimerDisplayStyle =
    isFlow && displayStyle === 'percent' ? 'exact' : displayStyle
  const totalSeconds = minutes * 60
  const elapsedRatio = isFlow
    ? Math.min(1, (focus.elapsedSeconds % 1800) / 1800)
    : totalSeconds > 0
      ? focus.elapsedSeconds / totalSeconds
      : 0

  const shownSeconds = isFlow ? focus.elapsedSeconds : focus.secondsLeft
  const mm = String(Math.floor(shownSeconds / 60)).padStart(2, '0')
  const ss = String(shownSeconds % 60).padStart(2, '0')
  const approxMin = Math.max(1, Math.round(shownSeconds / 60))
  const pct = isFlow
    ? Math.min(100, Math.round((focus.elapsedSeconds / 1500) * 100))
    : Math.min(100, Math.round(elapsedRatio * 100))

  const isAlreadyCheckedToday = focus.taskId
    ? data.checkIns.some((c) => c.taskId === focus.taskId && c.date === dataCtx.today && c.status !== 'skipped')
    : false

  /** 修复 P0 #1：仅 done 态执行 acknowledgeDone；paused 态只隐藏弹窗保留 localStorage */
  const requestClose = () => {
    if (status === 'running') {
      setConfirmExit(true)
      return
    }
    if (status === 'done') {
      acknowledgeDone()
    }
    closeModal()
  }

  const startOrToggle = () => {
    if (status === 'paused') void resume()
    else if (status === 'idle') void start()
  }

  const handleFinishWithReflection = async () => {
    if (savingReflection) return
    const trimmed = reflection.trim()
    if (trimmed && done?.sessionId && !savingReflection) {
      setSavingReflection(true)
      try {
        if (!await saveDoneReflection(trimmed)) return
      } finally {
        setSavingReflection(false)
      }
    }
    acknowledgeDone()
    closeModal()
  }

  const ringStart = isFlow ? '#818CF8' : '#FF9F43'
  const ringEnd = isFlow ? '#5856D6' : '#FF6B2C'

  return (
    <Modal label="专注计时" open={modalOpen} onClose={requestClose} closeOnBackdrop={status !== 'running'}>
      {/* 头部标题与模式标签 */}
      <div className="text-center">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            isFlow
              ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300'
              : 'bg-orange-500/12 text-[var(--accent-primary)]'
          }`}
        >
          <TimerIcon size={12} />
          <span>{isFlow ? '心流正向计时' : '番茄专注空间'}</span>
        </span>
        <h3 className="mt-1.5 text-[18px] font-bold tracking-tight text-[var(--text-primary)]">
          {focus.taskTitle ? focus.taskTitle : '静心自由专注'}
        </h3>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          {status === 'done'
            ? '每一段沉浸投入，都在悄悄为你积蓄力量'
            : status === 'running'
              ? isFlow
                ? `顺应心流节奏 · 已赚取约 ${focus.earnedBreakMinutes} 分钟休息预算`
                : '放下杂念，只照顾眼前这一小步'
              : status === 'paused'
                ? '计时已安全暂存，收起窗口也不会丢失进度'
                : '选好节奏，轻按开始进入心流'}
        </p>
      </div>

      {/* 模式切换（番茄钟 vs 心流正向，空闲时可切换） */}
      {status === 'idle' && (
        <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-2xl bg-[var(--surface-control)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setMode('pomodoro')}
            className={`min-h-[36px] rounded-xl font-semibold transition ${
              mode === 'pomodoro'
                ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            番茄倒计时
          </button>
          <button
            type="button"
            onClick={() => setMode('flowtime')}
            className={`min-h-[36px] rounded-xl font-semibold transition ${
              mode === 'flowtime'
                ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            心流正计时
          </button>
        </div>
      )}

      {/* 番茄时长档位（空闲 + 番茄模式） */}
      {status === 'idle' && mode === 'pomodoro' && (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {PRESET_MINUTES.map((p) => {
            const active = minutes === p.min
            return (
              <button
                key={p.min}
                type="button"
                onClick={() => setPresetMinutes(p.min)}
                className={`flex min-h-[50px] flex-col items-center justify-center rounded-2xl border transition duration-150 ${
                  active
                    ? 'border-transparent bg-gradient-to-br from-[#FF7A3D] to-[#FF5E2B] text-white shadow-xs'
                    : 'border-[var(--hairline)] bg-[var(--surface-control)] text-[var(--text-primary)] hover:bg-[var(--surface-control-hover)]'
                }`}
              >
                <span className="text-[13px] font-bold tabular-nums">{p.label}</span>
                <span className={`text-[10px] ${active ? 'text-white/85' : 'text-[var(--text-muted)]'}`}>
                  {p.sub}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* 居中呼吸圆环 */}
      <div className="relative my-5 flex flex-col items-center">
        {status === 'running' && (
          <div
            aria-hidden="true"
            className="anim-breathe pointer-events-none absolute top-1/2 h-44 w-44 -translate-y-1/2 rounded-full blur-2xl"
            style={{
              background: isFlow
                ? 'radial-gradient(circle, rgba(99,102,241,0.28) 0%, transparent 70%)'
                : 'radial-gradient(circle, rgba(255,107,44,0.26) 0%, transparent 70%)',
            }}
          />
        )}

        <ProgressRing
          progress={status === 'done' ? 1 : status === 'idle' ? (isFlow ? 0.08 : 1) : Math.max(0.03, elapsedRatio)}
          size={184}
          stroke={11}
          startColor={ringStart}
          endColor={ringEnd}
        >
          {status === 'done' ? (
            <div className="anim-badge-pop text-center">
              <div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-emerald-500/15 text-emerald-500">
                <CheckIcon size={24} strokeWidth={2.8} />
              </div>
              <p className="mt-1.5 text-[16px] font-bold text-[var(--text-primary)]">专注达成</p>
              <p className="text-xs font-medium text-[var(--accent-primary)] tabular-nums">
                +{done?.minutes ?? minutes} 分钟
              </p>
            </div>
          ) : (
            <div className="text-center">
              <span className="block text-[34px] font-bold tracking-tight text-[var(--text-primary)] tabular-nums leading-none">
                {effectiveDisplayStyle === 'exact'
                  ? `${mm}:${ss}`
                  : effectiveDisplayStyle === 'approx'
                    ? shownSeconds < 60
                      ? '<1 分'
                      : `~${approxMin} 分`
                    : `${pct}%`}
              </span>
              <span className="mt-1.5 block text-[11px] font-medium text-[var(--text-muted)]">
                {status === 'running'
                  ? isFlow
                    ? '心流进行中'
                    : '专注进行中'
                  : status === 'paused'
                    ? '已暂停'
                    : isFlow
                      ? '随时开始 · 无倒计时压迫'
                      : '准备就绪'}
              </span>
            </div>
          )}
        </ProgressRing>

        {/* 低焦虑显示切换胶囊 */}
        {status !== 'done' && (
          <div className="mt-3 flex items-center gap-1 rounded-full bg-[var(--surface-control)] p-0.5 text-[11px]">
            {DISPLAY_STYLES.filter((s) => !(isFlow && s.id === 'percent')).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setDisplayStyle(s.id)}
                className={`rounded-full px-2.5 py-1 font-medium transition ${
                  effectiveDisplayStyle === s.id
                    ? 'bg-white text-[var(--text-primary)] shadow-2xs dark:bg-[#2c2f3b]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 0-KB 离线白噪音选择器 */}
      {status !== 'done' && (
        <div className="mb-4 rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-2.5">
          <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1 font-medium">
              {sound === 'off' ? <VolumeOffIcon size={13} /> : <VolumeIcon size={13} className="text-[var(--accent-primary)]" />}
              <span>环境白噪音（纯离线合成）</span>
            </span>
            <span>{SOUNDSCAPE_OPTIONS.find((o) => o.id === sound)?.desc}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {SOUNDSCAPE_OPTIONS.map((opt) => {
              const on = sound === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSound(opt.id)}
                  className={`min-h-[36px] rounded-xl text-xs font-medium transition ${
                    on
                      ? 'bg-[var(--text-primary)] text-white dark:bg-white dark:text-[#111217]'
                      : 'ios-control'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* 运行中防误触退出确认 */}
      {confirmExit && status === 'running' && (
        <div
          role="alert"
          className="anim-fade-in mb-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-left"
        >
          <p className="text-[14px] font-semibold text-[var(--text-primary)]">专注正在进行中</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            你可以收起弹窗在后台继续计时，或放弃本次专注。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setConfirmExit(false)}
              className="btn-secondary flex-1 text-xs"
            >
              留在专注页
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmExit(false)
                closeModal()
              }}
              className="btn-primary flex-1 text-xs"
            >
              后台继续
            </button>
            <button
              type="button"
              onClick={() => {
                reset()
                setConfirmExit(false)
                closeModal()
              }}
              className="min-h-[44px] rounded-2xl bg-red-500/12 px-3 text-xs font-semibold text-red-600 dark:text-red-300"
            >
              放弃
            </button>
          </div>
        </div>
      )}

      {/* 联动打卡勾选 */}
      {focus.taskId && !isAlreadyCheckedToday && status !== 'done' && status !== 'running' && (
        <label className="mb-3.5 flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-xl px-2 text-xs text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={alsoCheckIn}
            onChange={(e) => setAlsoCheckIn(e.target.checked)}
            className="h-4 w-4 rounded accent-[#FF6B2C]"
          />
          <span>完成时同步为「{focus.taskTitle}」打卡</span>
        </label>
      )}

      {/* 3 秒专注收尾复盘（status === 'done'） */}
      {status === 'done' && done ? (
        <div className="space-y-3">
          {done.mode === 'flowtime' && (
            <p className="rounded-2xl bg-indigo-500/10 px-3.5 py-2 text-center text-xs font-medium text-indigo-600 dark:text-indigo-300 tabular-nums">
              本次心流为你赢得了约 {done.earnedBreakMinutes} 分钟自由休息时间
            </p>
          )}

          {done.taskId && !done.checkedIn && (
            <button
              type="button"
              onClick={() => void checkInDoneTask()}
              className="sheet-btn text-emerald-600 dark:text-emerald-400"
            >
              <CheckCircleIcon size={18} />
              <span>为 {done.date} 打卡「{done.taskTitle}」</span>
            </button>
          )}

          {done.taskId && done.checkedIn && (
            <p className="flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircleIcon size={15} />
              <span>「{done.taskTitle}」已同步打卡</span>
            </p>
          )}

          <input
            value={reflection}
            onChange={(e) => setReflection(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleFinishWithReflection()}
            placeholder="写一句此刻的专注微感想（可选）…"
            maxLength={120}
            className="input w-full text-sm"
          />

          <button
            type="button"
            disabled={savingReflection}
            onClick={() => void handleFinishWithReflection()}
            className="btn-primary w-full disabled:opacity-50"
          >
            {savingReflection ? '保存中…' : reflection.trim() ? '保存感想并收尾' : '完成并收尾'}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={requestClose}
              className="btn-secondary shrink-0 px-4 text-sm"
            >
              {status === 'running' || status === 'paused' ? '收起' : '关闭'}
            </button>

            {(status === 'idle' || status === 'paused') && (
              <button type="button" onClick={startOrToggle} className="btn-primary flex-1">
                <PlayIcon size={16} />
                <span>{status === 'paused' ? '继续专注' : '开始专注'}</span>
              </button>
            )}

            {status === 'running' && (
              <button type="button" onClick={pause} className="btn-primary flex-1">
                <PauseIcon size={16} />
                <span>暂停</span>
              </button>
            )}

            {status === 'paused' && (
              <button
                type="button"
                onClick={reset}
                aria-label="重置专注"
                className="btn-secondary shrink-0 px-3.5 text-[var(--text-muted)]"
              >
                <RotateCcwIcon size={16} />
              </button>
            )}
          </div>

          {/* 提前结算：番茄暂停 ≥ 60s，或心流运行/暂停 ≥ 60s 均可结算 */}
          {((status === 'paused' && focus.elapsedSeconds >= 60) ||
            (isFlow && status === 'running' && focus.elapsedSeconds >= 60)) && (
            <button
              type="button"
              onClick={() => void completeEarly()}
              className="min-h-[44px] w-full rounded-2xl border border-orange-500/25 bg-orange-500/10 py-2.5 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-orange-500/16 active:scale-[0.99]"
            >
              {isFlow
                ? `结束心流并记账（已专注 ${Math.max(1, Math.round(focus.elapsedSeconds / 60))} 分钟）`
                : `提前结算本次专注（已完成 ${Math.max(1, Math.round(focus.elapsedSeconds / 60))} 分钟）`}
            </button>
          )}
        </div>
      )}
    </Modal>
  )
}
