import { useState } from 'react'
import { formatDateCN, formatTime } from '../../lib/date'
import { useData } from '../../store/DataContext'
import { HeartIcon, PlusIcon, XIcon } from '../../components/Icons'

const PAGE_SIZE = 15

/**
 * 情绪时间线（修复 P1 #15 & P2 #22）：
 * - 按 date DESC, createdAt DESC 排序，补记历史情绪归位到真实日期位置
 * - 支持「加载更多」完整分页浏览，彻底消除 10 条硬截断
 * - 内联删除确认补齐「取消」按钮
 */
export function MoodSection({
  onWrite,
  searchQuery = '',
  tagFilter = null,
}: {
  onWrite: () => void
  searchQuery?: string
  tagFilter?: string | null
}) {
  const ctx = useData()
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  if (!ctx) return null
  const { data, deleteMoodLog, today, notify } = ctx

  const q = searchQuery.trim().toLowerCase()
  const allSorted = [...data.moodLogs]
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
    .filter((m) => {
      if (tagFilter && !m.tags.includes(tagFilter)) return false
      if (
        q &&
        !m.text.toLowerCase().includes(q) &&
        !m.date.includes(q) &&
        !m.tags.some((t) => t.toLowerCase().includes(q))
      ) {
        return false
      }
      return true
    })

  const visibleLogs = allSorted.slice(0, visibleCount)
  const remaining = Math.max(0, allSorted.length - visibleLogs.length)

  return (
    <section className="card">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-rose-500/12 text-rose-500 dark:text-rose-400">
            <HeartIcon size={17} />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)] tabular-nums">
              情绪时间线 · {allSorted.length}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">接纳每一种情绪，按日期清晰沉淀</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onWrite}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl bg-orange-500/12 px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-orange-500/20 active:scale-95"
        >
          <PlusIcon size={14} />
          <span>记心情</span>
        </button>
      </div>

      {visibleLogs.length === 0 ? (
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] px-4 py-7 text-center">
          <p className="text-[15px] font-semibold text-[var(--text-primary)]">
            {q || tagFilter ? '没有匹配的心情记录' : '还没有心情记录'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {q || tagFilter ? '试试切换筛选关键词或标签' : '此刻哪怕只有一点点小情绪，也值得被温柔看见'}
          </p>
          {!q && !tagFilter && (
            <button type="button" onClick={onWrite} className="btn-primary mt-3.5 text-xs">
              <PlusIcon size={14} />
              <span>记下第一笔心情</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <ul className="space-y-2.5">
            {visibleLogs.map((m) => (
              <li
                key={m.id}
                className="flex items-start gap-3 rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-3.5"
              >
                <span className="mt-0.5 text-2xl leading-none">{m.emoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)] tabular-nums">
                    <span className="font-medium text-[var(--text-secondary)]">
                      {m.date === today ? '今天' : formatDateCN(m.date)} {formatTime(m.createdAt)}
                    </span>
                    {m.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {m.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-orange-500/10 px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {m.text && (
                    <p className="mt-1.5 break-words text-[14px] leading-relaxed text-[var(--text-primary)]">
                      {m.text}
                    </p>
                  )}
                </div>

                {confirmId !== m.id ? (
                  <button
                    type="button"
                    onClick={() => setConfirmId(m.id)}
                    aria-label="删除心情记录"
                    className="-my-1 -mr-1 grid h-10 w-10 shrink-0 place-items-center rounded-xl text-[var(--text-subtle)] transition hover:bg-red-500/10 hover:text-red-500"
                  >
                    <XIcon size={15} />
                  </button>
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      className="btn-secondary min-h-[36px]! rounded-xl! px-2.5! py-1! text-xs!"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (await deleteMoodLog(m.id)) {
                          setConfirmId(null)
                          notify('已删除一条心情记录')
                        }
                      }}
                      className="min-h-[36px] rounded-xl bg-red-500 px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      删除
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {(remaining > 0 || visibleCount > PAGE_SIZE) && (
            <div className="mt-3.5 flex justify-center gap-2">
              {remaining > 0 && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                  className="btn-secondary text-xs tabular-nums"
                >
                  加载更多（剩余 {remaining} 条）
                </button>
              )}
              {visibleCount > PAGE_SIZE && (
                <button
                  type="button"
                  onClick={() => setVisibleCount(PAGE_SIZE)}
                  className="btn-secondary text-xs text-[var(--text-muted)]"
                >
                  收起
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
