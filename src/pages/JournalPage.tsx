import { useEffect, useMemo, useState } from 'react'
import { useData } from '../store/DataContext'
import { DIARY_PROMPTS, DIARY_WEATHERS, MOOD_OPTIONS, NOTE_COLORS, noteColorClass } from '../data/presets'
import type { DiaryEntry, Note } from '../data/types'
import { addDays, dateStr, formatDateCN, formatTime, weekdayCN } from '../lib/date'
import { extractHashTags } from '../lib/tags'
import { Modal } from '../components/Modal'
import { MoodModal } from '../features/mood/MoodModal'
import { MoodSection } from '../features/mood/MoodSection'
import {
  BookOpenIcon,
  CalendarIcon,
  EditIcon,
  HeartIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  ShuffleIcon,
  SparklesIcon,
  StickyNoteIcon,
  TagIcon,
  TrashIcon,
  XIcon,
} from '../components/Icons'

export type JournalSubTab = 'diary' | 'notes' | 'mood'

const draftKey = 'xiaochengjiu/journal/drafts'
const emptyDrafts = { diary: '', notes: '', mood: '' }

function readDrafts() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey) ?? 'null')
    if (saved && Object.keys(emptyDrafts).every(key => typeof saved[key] === 'string')) {
      return saved as typeof emptyDrafts
    }
  } catch { /* 受限环境继续使用当前页面内存 */ }
  return emptyDrafts
}

function useDraftGuard(dirty: boolean, saving: boolean, close: () => void) {
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const requestClose = () => {
    if (saving) return
    if (dirty) setConfirm(true)
    else close()
  }
  const dialog = (
    <Modal label="放弃未保存的修改" open={confirm && dirty} onClose={() => setConfirm(false)}>
      <h3 className="text-center text-[17px] font-bold">放弃未保存的修改？</h3>
      <div className="mt-4 flex gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={() => setConfirm(false)}>继续编辑</button>
        <button type="button" className="btn-secondary flex-1 text-red-500" onClick={() => {
          setConfirm(false)
          close()
        }}>放弃修改</button>
      </div>
    </Modal>
  )
  return { requestClose, dialog }
}

interface MemoryItem {
  id: string
  kind: string
  dateKey: string
  dateLabel: string
  text: string
  badge: string
  milestone?: string
}

/**
 * 统一「时光手账」主页（移动端 & 桌面端完全一致，彻底告别分屏覆层割裂，修复 P1 #5 / #13）：
 * - 首屏直接可见真实内容！采用 Memos 风格顶部速记条（支持行内 #标签 提取）
 * - 紧凑可折叠「那年今日 / 时光回响」书签（优先命中 7天/30天/1年前，否则真随机不连重）
 * - 单行横滑写作灵感芯片（替代巨型 3 行模板框）
 * - 统一搜索 + #标签 筛选 + 便签纸色筛选 + 完整分页日期降序 MoodSection
 */
export function JournalPage({
  showQuote,
  subTab: controlledSubTab,
  onSubTabChange,
}: {
  showQuote: (kind: 'task' | 'mood') => void
  subTab?: JournalSubTab
  onSubTabChange?: (next: JournalSubTab) => void
}) {
  const ctx = useData()
  const [localSubTab, setLocalSubTab] = useState<JournalSubTab>(controlledSubTab ?? 'diary')
  const subTab = controlledSubTab ?? localSubTab
  const setSubTab = (next: JournalSubTab) => {
    setLocalSubTab(next)
    onSubTabChange?.(next)
  }

  const [editingDiary, setEditingDiary] = useState<(DiaryEntry & { expanded?: boolean }) | 'new' | null>(null)
  const [editingNote, setEditingNote] = useState<Note | null>(null)
  const [moodOpen, setMoodOpen] = useState(false)
  const [drafts, setDrafts] = useState(readDrafts)
  const [draftWarning, setDraftWarning] = useState(false)
  const quickDraft = drafts[subTab]
  const setQuickDraft = (value: string) => setDrafts(prev => ({ ...prev, [subTab]: value }))
  useEffect(() => {
    try {
      if (Object.values(drafts).some(Boolean)) sessionStorage.setItem(draftKey, JSON.stringify(drafts))
      else sessionStorage.removeItem(draftKey)
      setDraftWarning(false)
    } catch { setDraftWarning(true) }
  }, [drafts])
  const [quickMoodIdx, setQuickMoodIdx] = useState<number>(0)
  const [noteColor, setNoteColor] = useState('amber')
  const [filterNoteColor, setFilterNoteColor] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [showMemory, setShowMemory] = useState(true)
  const [quickSaving, setQuickSaving] = useState(false)
  const [confirmDiaryId, setConfirmDiaryId] = useState<string | null>(null)

  useEffect(() => {
    const cancelDelete = () => setConfirmDiaryId(null)
    window.addEventListener('xcj:external-change', cancelDelete)
    return () => window.removeEventListener('xcj:external-change', cancelDelete)
  }, [])

  const today = ctx?.today ?? ''
  const data = ctx?.data

  // 组装时光回响池，优先识别「7天前 / 30天前 / 去年今日」往日今日
  const memories = useMemo<MemoryItem[]>(() => {
    if (!data || !today) return []
    const d7 = addDays(today, -7)
    const d30 = addDays(today, -30)
    const d365 = addDays(today, -365)
    const milestoneOf = (ds: string): string | undefined => {
      if (ds === d365) return '去年今日'
      if (ds === d30) return '30 天前'
      if (ds === d7) return '7 天前'
      return undefined
    }
    const items: MemoryItem[] = [
      ...data.diaries.map((d) => ({
        id: `d-${d.id}`,
        kind: '日记',
        dateKey: d.date,
        dateLabel: formatDateCN(d.date),
        text: d.text,
        badge: `${d.weather ?? ''} ${d.mood ?? ''}`.trim() || '岁月日记',
        milestone: milestoneOf(d.date),
      })),
      ...data.moodLogs
        .filter((m) => m.text.trim())
        .map((m) => ({
          id: `m-${m.id}`,
          kind: '心情',
          dateKey: m.date,
          dateLabel: formatDateCN(m.date),
          text: m.text,
          badge: `${m.emoji} ${m.tags.join('·')}`.trim(),
          milestone: milestoneOf(m.date),
        })),
      ...data.notes.map((n) => {
        const ds = dateStr(new Date(n.updatedAt))
        return {
          id: `n-${n.id}`,
          kind: '便签',
          dateKey: ds,
          dateLabel: formatDateCN(ds),
          text: n.text,
          badge: '随手便签',
          milestone: milestoneOf(ds),
        }
      }),
    ]
    return items
  }, [data, today])

  const [capsuleIdx, setCapsuleIdx] = useState(0)

  // 初始化：优先定位「往日今日」，否则真随机选一条（修复 P2 #22 固定从 0 顺序递增）
  useEffect(() => {
    if (memories.length === 0) return
    const milestoneIdx = memories.findIndex((m) => m.milestone)
    if (milestoneIdx >= 0) {
      setCapsuleIdx(milestoneIdx)
    } else {
      setCapsuleIdx(Math.floor(Math.random() * memories.length))
    }
  }, [memories.length])

  const shuffleMemory = () => {
    if (memories.length <= 1) return
    let next = Math.floor(Math.random() * memories.length)
    if (next === capsuleIdx % memories.length) {
      next = (next + 1 + Math.floor(Math.random() * (memories.length - 1))) % memories.length
    }
    setCapsuleIdx(next)
  }

  // 汇总全部可筛选 #标签（日记 + 便签 + 心情）
  const allHashTags = useMemo(() => {
    if (!data) return []
    const counts = new Map<string, number>()
    const add = (t: string) => counts.set(t, (counts.get(t) ?? 0) + 1)
    for (const d of data.diaries) {
      for (const t of d.tags ?? extractHashTags(d.text)) add(t)
    }
    for (const n of data.notes) {
      for (const t of n.tags ?? extractHashTags(n.text)) add(t)
    }
    for (const m of data.moodLogs) {
      for (const t of m.tags) add(t)
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tag, count]) => ({ tag, count }))
  }, [data])

  if (!ctx || !data) return null
  const { saveDiary, deleteDiary, saveNote, togglePinNote, deleteNote, addMoodLog, notify } = ctx

  const currentMemory = memories.length > 0 ? memories[capsuleIdx % memories.length] : null
  const q = search.trim().toLowerCase()

  const sortedDiaries = [...data.diaries].sort((a, b) =>
    a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1,
  )
  const filteredDiaries = sortedDiaries.filter((d) => {
    const tags = d.tags ?? extractHashTags(d.text)
    if (activeTag && !tags.includes(activeTag)) return false
    if (
      q &&
      !d.text.toLowerCase().includes(q) &&
      !d.date.includes(q) &&
      !(d.weather ?? '').toLowerCase().includes(q) &&
      !(d.mood ?? '').toLowerCase().includes(q) &&
      !tags.some((t) => t.toLowerCase().includes(q))
    ) {
      return false
    }
    return true
  })

  const sortedNotes = [...data.notes].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
    return b.updatedAt - a.updatedAt
  })
  const filteredNotes = sortedNotes.filter((n) => {
    const tags = n.tags ?? extractHashTags(n.text)
    if (filterNoteColor !== 'all' && n.color !== filterNoteColor) return false
    if (activeTag && !tags.includes(activeTag)) return false
    if (q && !n.text.toLowerCase().includes(q) && !tags.some((t) => t.toLowerCase().includes(q))) {
      return false
    }
    return true
  })

  const totalWords = data.diaries.reduce((s, d) => s + d.text.length, 0)

  /** Memos 风格顶部速记：一句话回车直入当前子栏，自动提取 #标签 */
  const handleQuickCapture = async () => {
    const text = quickDraft.trim()
    if (!text || quickSaving) return
    setQuickSaving(true)
    try {
      const tags = extractHashTags(text)
      if (subTab === 'notes') {
        if (await saveNote({ text, color: noteColor, tags })) {
          setQuickDraft('')
          notify('便签已贴上墙')
        }
      } else if (subTab === 'mood') {
        const opt = MOOD_OPTIONS[quickMoodIdx] ?? MOOD_OPTIONS[0]
        if (await addMoodLog({ date: today, emoji: opt.emoji, score: opt.score, tags, text })) {
          setQuickDraft('')
          showQuote('mood')
        }
      } else {
        const opt = MOOD_OPTIONS[quickMoodIdx] ?? MOOD_OPTIONS[0]
        if (await saveDiary({ date: today, text, mood: `${opt.emoji} ${opt.label}`, tags })) {
          setQuickDraft('')
          showQuote('mood')
        }
      }
    } finally {
      setQuickSaving(false)
    }
  }

  return (
    <div className="stagger-list space-y-3.5">
      {/* 紧凑 iOS Large Title 头部 */}
      <header className="flex items-end justify-between gap-2 pt-0.5">
        <div>
          <p className="page-header-sub text-xs font-medium tabular-nums">
            {data.diaries.length} 篇日记 · {data.notes.length} 张便签 · 累计 {totalWords} 字
          </p>
          <h1 className="page-header-title mt-0.5 text-[28px] font-bold leading-tight">手账</h1>
        </div>
        {subTab === 'diary' && (
          <button
            type="button"
            onClick={() => setEditingDiary('new')}
            className="btn-primary min-h-[40px]! rounded-full! px-4! py-2! text-xs!"
          >
            <EditIcon size={14} />
            <span>写长文</span>
          </button>
        )}
      </header>

      {/* iOS 三合一分段控制器 */}
      <div className="glass-pill grid grid-cols-3 gap-1 rounded-2xl p-1 text-xs">
        {(
          [
            { id: 'diary', label: '日记', count: data.diaries.length, Icon: BookOpenIcon },
            { id: 'notes', label: '便签', count: data.notes.length, Icon: StickyNoteIcon },
            { id: 'mood', label: '情绪', count: data.moodLogs.length, Icon: HeartIcon },
          ] as const
        ).map(({ id, label, count, Icon }) => {
          const active = subTab === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl font-semibold transition duration-150 ${
                active
                  ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon size={14} className={active ? 'text-[var(--accent-primary)]' : ''} />
              <span>{label}</span>
              <span className="text-[11px] font-normal opacity-70 tabular-nums">{count}</span>
            </button>
          )
        })}
      </div>

      {/* Memos 风格顶部速记条（始终在首屏，支持行内 #标签 提取） */}
      <section className="card p-3.5!">
        <div className="flex items-start gap-2">
          <textarea
            id="journal-quick-input"
            aria-label={subTab === 'diary' ? '日记速记' : subTab === 'notes' ? '便签速记' : '情绪速记'}
            disabled={quickSaving}
            value={quickDraft}
            onChange={(e) => setQuickDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (!e.shiftKey && subTab !== 'diary'))) {
                e.preventDefault()
                void handleQuickCapture()
              }
            }}
            placeholder={
              subTab === 'notes'
                ? '随手记一条灵感或书单，支持 #标签…'
                : subTab === 'mood'
                  ? '一句话记下此刻心情，支持 #标签…'
                  : '随手记下一段生活碎片，支持 #标签（Cmd/Ctrl+Enter 发送）…'
            }
            rows={2}
            maxLength={subTab === 'mood' ? 500 : 1000}
            className="input flex-1 resize-none py-2.5 text-[14px] leading-relaxed"
          />
        </div>
        {quickDraft && (
          <p className="mt-1.5 text-right text-[11px] text-[var(--text-muted)] tabular-nums" role="status">
            {draftWarning ? '暂存失败，离开前请先保存' : '本标签页草稿'} · {quickDraft.length}/{subTab === 'mood' ? 500 : 1000}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          {subTab === 'notes' ? (
            <div className="flex items-center gap-1.5">
              {NOTE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setNoteColor(c.id)}
                  aria-label={`选择${c.name}纸张`}
                  className="grid h-8 w-8 place-items-center rounded-full transition hover:bg-[var(--surface-control)]"
                >
                  <span
                    className={`h-5 w-5 rounded-full transition ${
                      noteColor === c.id ? 'scale-110 ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-white dark:ring-offset-[#16181F]' : 'opacity-75'
                    }`}
                    style={{ backgroundColor: c.dot }}
                  />
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1">
              {MOOD_OPTIONS.map((m, idx) => (
                <button
                  key={m.emoji}
                  type="button"
                  onClick={() => setQuickMoodIdx(idx)}
                  aria-label={m.label}
                  className={`grid h-8 w-8 place-items-center rounded-full text-base transition ${
                    quickMoodIdx === idx ? 'scale-110 bg-orange-500/15 ring-1 ring-[var(--accent-primary)]' : 'opacity-65 hover:opacity-100'
                  }`}
                >
                  {m.emoji}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {subTab === 'diary' && (
              <button
                type="button"
                onClick={() =>
                  setEditingDiary({
                    id: '',
                    date: today,
                    text: quickDraft,
                    expanded: true,
                    weather: '☀️ 晴朗',
                    mood: `${MOOD_OPTIONS[quickMoodIdx].emoji} ${MOOD_OPTIONS[quickMoodIdx].label}`,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  })
                }
                className="ios-control min-h-[36px] rounded-xl px-2.5 text-xs font-medium"
              >
                展开编辑
              </button>
            )}
            <button
              type="button"
              disabled={!quickDraft.trim() || quickSaving}
              onClick={() => void handleQuickCapture()}
              className="btn-primary min-h-[36px]! rounded-xl! px-3.5! py-1.5! text-xs! disabled:opacity-40"
            >
              <PlusIcon size={14} />
              <span>{quickSaving ? '保存中' : subTab === 'notes' ? '贴便签' : '速记'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 紧凑单行横滑写作灵感芯片（仅日记子栏，不再霸占半屏） */}
      {subTab === 'diary' && (
        <div className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1">
          <span className="inline-flex shrink-0 items-center gap-1 pl-1 text-[11px] font-medium text-[var(--text-muted)]">
            <SparklesIcon size={13} className="text-[var(--accent-primary)]" />
            <span>灵感</span>
          </span>
          {DIARY_PROMPTS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() =>
                setEditingDiary({
                  id: '',
                  date: today,
                  text: p.template,
                  weather: '☀️ 晴朗',
                  mood: '😊 开心',
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                })
              }
              className="glass-pill min-h-[34px] shrink-0 rounded-full px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition hover:border-orange-400/50 active:scale-95"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* 优雅紧凑可折叠「往日今日 / 时光回响」纸笺书签 */}
      {currentMemory && (
        <section className="card p-3.5!">
          <div className="flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowMemory((v) => !v)}
              className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent-primary)]"
            >
              <SparklesIcon size={13} />
              <span>{currentMemory.milestone ? `往日今日 · ${currentMemory.milestone}` : `时光回响 · ${currentMemory.kind}`}</span>
              <span className="font-normal text-[var(--text-muted)] tabular-nums">· {currentMemory.dateLabel}</span>
            </button>
            <div className="flex items-center gap-1">
              {memories.length > 1 && showMemory && (
                <button
                  type="button"
                  onClick={shuffleMemory}
                  aria-label="随机换一段回忆"
                  className="ios-control inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 text-[11px] font-medium"
                >
                  <ShuffleIcon size={12} />
                  <span>换一段</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowMemory((v) => !v)}
                className="ios-control min-h-[30px] rounded-full px-2 text-[11px]"
              >
                {showMemory ? '收起' : '展开'}
              </button>
            </div>
          </div>
          {showMemory && (
            <p className="mt-2 line-clamp-2 font-serif text-[14px] leading-relaxed text-[var(--text-primary)]">
              “{currentMemory.text}”
            </p>
          )}
        </section>
      )}

      {/* 统一搜索 + #标签 筛选栏（跨日记/便签/情绪） */}
      <div className="space-y-2">
        <div className="relative">
          <SearchIcon
            size={15}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-subtle)]"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              subTab === 'diary'
                ? '搜索日记正文、日期、天气或 #标签…'
                : subTab === 'notes'
                  ? '搜索便签内容或 #标签…'
                  : '搜索心情文字、日期或标签…'
            }
            aria-label="搜索手账"
            className="input w-full bg-[var(--surface-card)]! pl-9 pr-9 text-[14px]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-control)]"
            >
              <XIcon size={14} />
            </button>
          )}
        </div>

        {/* #标签 芯片条 */}
        {allHashTags.length > 0 && (
          <div className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1">
            <span className="inline-flex shrink-0 items-center gap-1 pl-1 text-[11px] text-[var(--text-muted)]">
              <TagIcon size={12} />
            </span>
            {activeTag && (
              <button
                type="button"
                onClick={() => setActiveTag(null)}
                className="min-h-[30px] shrink-0 rounded-full bg-[var(--text-primary)] px-2.5 text-[11px] font-medium text-white dark:bg-white dark:text-[#111217]"
              >
                全部
              </button>
            )}
            {allHashTags.map(({ tag, count }) => {
              const on = activeTag === tag
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(on ? null : tag)}
                  className={`min-h-[30px] shrink-0 rounded-full px-2.5 text-[11px] font-medium tabular-nums transition ${
                    on
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  #{tag} <span className="opacity-70">{count}</span>
                </button>
              )
            })}
          </div>
        )}

        {/* 便签纸张色筛选（合并原 NotesPage 能力） */}
        {subTab === 'notes' && data.notes.length > 0 && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [&>button]:shrink-0">
            <button
              type="button"
              aria-pressed={filterNoteColor === 'all'}
              onClick={() => setFilterNoteColor('all')}
              className={`min-h-[30px] rounded-full px-2.5 text-[11px] font-medium transition ${
                filterNoteColor === 'all'
                  ? 'bg-[var(--text-primary)] text-white dark:bg-white dark:text-[#111217]'
                  : 'ios-control'
              }`}
            >
              全部纸色
            </button>
            {NOTE_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={filterNoteColor === c.id}
                onClick={() => setFilterNoteColor(filterNoteColor === c.id ? 'all' : c.id)}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition ${
                  filterNoteColor === c.id ? 'bg-[var(--text-primary)] text-white dark:bg-white dark:text-[#111217]' : 'ios-control'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.dot }} />
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 子视图 1：岁月日记列表（首屏直接可见） */}
      {subTab === 'diary' && (
        <div className="space-y-3">
          {filteredDiaries.length === 0 ? (
            <div className="card py-8 text-center">
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                {q || activeTag ? '没有找到匹配的日记' : '还没有日记，一两句生活碎片也很珍贵'}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {q || activeTag ? '试试更换关键词或清空标签筛选' : '可以直接在上方速记框写一句，或点右上角写一篇完整日记'}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (q || activeTag) {
                    setSearch('')
                    setActiveTag(null)
                  } else {
                    setEditingDiary('new')
                  }
                }}
                className="btn-primary mt-4 text-xs"
              >
                {q || activeTag ? '清空筛选' : '写下第一篇日记'}
              </button>
            </div>
          ) : (
            <ul className="space-y-3">
              {filteredDiaries.map((d) => {
                const tags = d.tags ?? extractHashTags(d.text)
                return (
                  <li key={d.id} className="card">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-[var(--text-muted)] tabular-nums">
                        <span className="font-semibold text-[var(--accent-primary)]">
                          {formatDateCN(d.date)} 周{weekdayCN(d.date)}
                        </span>
                        {d.weather && <span> · {d.weather}</span>}
                        {d.mood && <span> · {d.mood}</span>}
                        <span className="text-[var(--text-subtle)]"> · {d.text.length} 字</span>
                      </p>
                      <div className="flex items-center gap-1 text-xs">
                        <button
                          type="button"
                          onClick={() => setEditingDiary(d)}
                          className="ios-control min-h-[36px] rounded-xl px-2.5 py-1 font-medium"
                        >
                          编辑
                        </button>
                        {confirmDiaryId !== d.id ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDiaryId(d.id)}
                            aria-label="删除日记"
                            className="grid h-9 w-9 place-items-center rounded-xl text-[var(--text-subtle)] transition hover:bg-red-500/10 hover:text-red-500"
                          >
                            <TrashIcon size={15} />
                          </button>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmDiaryId(null)}
                              className="ios-control min-h-[36px] rounded-xl px-2.5 text-xs"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (await deleteDiary(d.id)) {
                                  setConfirmDiaryId(null)
                                  notify('日记已删除')
                                }
                              }}
                              className="min-h-[36px] rounded-xl bg-red-500 px-3 text-xs font-semibold text-white"
                            >
                              确认删除
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="mt-2.5 whitespace-pre-wrap break-words font-serif text-[15px] leading-relaxed text-[var(--text-primary)]">
                      {d.text}
                    </p>
                    {tags.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                            className="rounded-full bg-orange-500/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] transition hover:bg-orange-500/20"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {/* 子视图 2：灵感便签墙 */}
      {subTab === 'notes' && (
        <div>
          {filteredNotes.length === 0 ? (
            <div className="card py-8 text-center">
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                {q || activeTag || filterNoteColor !== 'all' ? '没有找到匹配的便签' : '便签墙上还空着呢'}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {q || activeTag || filterNoteColor !== 'all'
                  ? '试试清空搜索或筛选条件'
                  : '在上方速记框写下书单、灵感或备忘，立刻贴在墙上'}
              </p>
              {(q || activeTag || filterNoteColor !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('')
                    setActiveTag(null)
                    setFilterNoteColor('all')
                  }}
                  className="btn-secondary mt-3 text-xs"
                >
                  清空筛选
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
              {filteredNotes.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-[22px] border p-4 text-left shadow-xs transition duration-150 ${noteColorClass(n.color)}`}
                >
                  <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                      {n.pinned && <PinIcon size={12} className="text-[var(--accent-primary)]" />}
                      {n.pinned ? '已置顶' : formatDateCN(dateStr(new Date(n.updatedAt)))}
                    </span>
                    <button
                      type="button"
                      onClick={() => void togglePinNote(n.id)}
                      className="min-h-[34px] rounded-xl px-2.5 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--surface-control)] hover:text-[var(--text-primary)]"
                    >
                      {n.pinned ? '取消置顶' : '置顶'}
                    </button>
                  </div>
                  <button type="button" onClick={() => setEditingNote(n)} className="block w-full text-left">
                    <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[var(--text-primary)]">
                      {n.text}
                    </p>
                    <p className="mt-2.5 text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {formatTime(n.updatedAt)} · 点按编辑
                    </p>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 子视图 3：分页日期降序情绪时间线 */}
      {subTab === 'mood' && (
        <MoodSection
          onWrite={() => setMoodOpen(true)}
          searchQuery={search}
          tagFilter={activeTag}
        />
      )}

      {/* 日记编辑器弹窗 */}
      <InlineDiaryModal
        entry={editingDiary}
        today={today}
        onClose={() => setEditingDiary(null)}
        onSave={async (input) => {
          const source = editingDiary && editingDiary !== 'new' ? editingDiary : null
          const ok = await saveDiary({ ...input, updatedAt: source?.updatedAt })
          if (!ok) return false
          setEditingDiary(null)
          if (source?.expanded) setDrafts(prev => ({ ...prev, diary: '' }))
          showQuote('mood')
          return true
        }}
      />

      {/* 便签编辑器弹窗（修复 P2 #22 双击保护 + 取消删除按钮） */}
      <InlineNoteModal
        note={editingNote}
        onClose={() => setEditingNote(null)}
        onSave={input => saveNote({ ...input, updatedAt: editingNote?.updatedAt })}
        onDelete={id => editingNote ? deleteNote(id, editingNote.updatedAt) : Promise.resolve(false)}
        notify={notify}
      />

      {/* 心情记录弹窗（修复 P1 #10：显式传 today，绝不泄漏今日页的回溯日期） */}
      <MoodModal
        open={moodOpen}
        mode="diary"
        defaultDate={today}
        onClose={() => setMoodOpen(false)}
        onSubmit={async (input) => {
          const ok = await addMoodLog(input)
          if (!ok) return false
          setMoodOpen(false)
          showQuote('mood')
          return true
        }}
      />
    </div>
  )
}

function InlineDiaryModal({
  entry,
  today,
  onClose,
  onSave,
}: {
  entry: DiaryEntry | 'new' | null
  today: string
  onClose: () => void
  onSave: (input: { id?: string; date: string; text: string; weather?: string; mood?: string }) => Promise<boolean>
}) {
  const [date, setDate] = useState(today)
  const [text, setText] = useState('')
  const [weather, setWeather] = useState('☀️ 晴朗')
  const [mood, setMood] = useState('😊 开心')
  const [saving, setSaving] = useState(false)

  const key = entry === 'new' ? 'new' : entry ? `${entry.id}-${entry.text.slice(0, 12)}` : 'closed'
  const [lastKey, setLastKey] = useState('')
  if (key !== lastKey) {
    setLastKey(key)
    if (entry === 'new') {
      setDate(today)
      setText('')
      setWeather('☀️ 晴朗')
      setMood('😊 开心')
    } else if (entry) {
      setDate(entry.date)
      setText(entry.text)
      setWeather(entry.weather ?? '☀️ 晴朗')
      setMood(entry.mood ?? '😊 开心')
    }
  }

  const original = entry && entry !== 'new' ? entry : null
  const dirty = !!entry && (text !== (original?.text ?? '') || date !== (original?.date ?? today) ||
    weather !== (original?.weather ?? '☀️ 晴朗') || mood !== (original?.mood ?? '😊 开心'))
  const { requestClose, dialog } = useDraftGuard(dirty, saving, onClose)
  const canSave = entry !== null && date <= today && text.trim().length > 0 && !saving

  return (
    <Modal label={original?.id ? '编辑日记' : '写日记'} open={entry !== null} onClose={requestClose} closeOnBackdrop={false}>
      <p className="text-center text-[17px] font-bold text-[var(--text-primary)]">
        {entry === 'new' || !entry?.id ? '写日记' : '编辑日记'}
      </p>
      <label className="mt-3 flex items-center gap-2 text-xs text-[var(--text-muted)]">
        <CalendarIcon size={15} />
        <span>日期</span>
        <input
          type="date"
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value || today)}
          className="input flex-1 py-2 text-[14px]"
        />
      </label>
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[var(--text-muted)]">天气</span>
          {DIARY_WEATHERS.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setWeather(w.label)}
              className={`min-h-[34px] rounded-xl px-2.5 py-1 text-xs font-medium transition ${
                weather === w.label ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[var(--text-muted)]">心情</span>
          {MOOD_OPTIONS.map((m) => {
            const stamp = `${m.emoji} ${m.label}`
            return (
              <button
                key={m.emoji}
                type="button"
                onClick={() => setMood(stamp)}
                className={`min-h-[34px] rounded-xl px-2.5 py-1 text-xs font-medium transition ${
                  mood === stamp ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
                }`}
              >
                {stamp}
              </button>
            )
          })}
        </div>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="写下今天的生活片段或心情，可以用 #标签 分类…"
        aria-label="日记正文"
        disabled={saving}
        maxLength={10000}
        rows={6}
        className="input mt-3 w-full resize-none font-serif leading-relaxed"
      />
      <div className="mt-3.5 flex gap-2.5">
        <button type="button" onClick={requestClose} className="btn-secondary shrink-0 px-5">
          取消
        </button>
        <button
          type="button"
          disabled={!canSave}
          onClick={async () => {
            if (!entry || !canSave) return
            setSaving(true)
            try {
              await onSave({
                id: entry === 'new' || !entry.id ? undefined : entry.id,
                date,
                text: text.trim(),
                weather,
                mood,
              })
            } finally {
              setSaving(false)
            }
          }}
          className="btn-primary flex-1 disabled:opacity-40"
        >
          {saving ? '保存中…' : '保存日记'}
        </button>
      </div>
      {dialog}
    </Modal>
  )
}

function InlineNoteModal({
  note,
  onClose,
  onSave,
  onDelete,
  notify,
}: {
  note: Note | null
  onClose: () => void
  onSave: (input: { id?: string; text: string; color?: string; pinned?: boolean }) => Promise<boolean>
  onDelete: (id: string) => Promise<boolean>
  notify: (msg: string) => void
}) {
  const [text, setText] = useState('')
  const [color, setColor] = useState('amber')
  const [pinned, setPinned] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [saving, setSaving] = useState(false)

  const key = note?.id ?? 'closed'
  const [lastKey, setLastKey] = useState('')
  if (key !== lastKey) {
    setLastKey(key)
    setConfirmDel(false)
    setSaving(false)
    if (note) {
      setText(note.text)
      setColor(note.color)
      setPinned(Boolean(note.pinned))
    }
  }

  const dirty = !!note && (text !== note.text || color !== note.color || pinned !== Boolean(note.pinned))
  const { requestClose, dialog } = useDraftGuard(dirty, saving, onClose)

  return (
    <Modal label="编辑便签" open={note !== null} onClose={requestClose} closeOnBackdrop={false}>
      <p className="text-center text-[17px] font-bold text-[var(--text-primary)]">编辑便签</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="便签正文"
        disabled={saving}
        maxLength={1000}
        rows={5}
        className="input mt-3 w-full resize-none leading-relaxed"
      />
      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          {NOTE_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setColor(c.id)}
              aria-label={`选择${c.name}`}
              className="grid h-9 w-9 place-items-center rounded-full"
            >
              <span
                className={`h-6 w-6 rounded-full ${
                  color === c.id ? 'scale-110 ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-white dark:ring-offset-[#16181F]' : 'opacity-75'
                }`}
                style={{ backgroundColor: c.dot }}
              />
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setPinned((p) => !p)}
          className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-3 text-xs font-medium transition ${
            pinned ? 'bg-[var(--accent-primary)] text-white' : 'ios-control'
          }`}
        >
          <PinIcon size={13} />
          <span>{pinned ? '已置顶' : '置顶'}</span>
        </button>
      </div>

      {confirmDel ? (
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={() => setConfirmDel(false)} className="btn-secondary flex-1 text-sm">
            取消删除
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              if (!note || saving) return
              setSaving(true)
              try {
                if (await onDelete(note.id)) {
                  notify('便签已删除')
                  onClose()
                }
              } finally {
                setSaving(false)
              }
            }}
            className="min-h-[44px] flex-1 rounded-2xl bg-red-500 text-sm font-semibold text-white disabled:opacity-40"
          >
            确认删除
          </button>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setConfirmDel(true)}
            className="btn-secondary shrink-0 px-4 text-sm text-red-500 dark:text-red-400"
          >
            删除
          </button>
          <button type="button" onClick={requestClose} className="btn-secondary shrink-0 px-4 text-sm">
            取消
          </button>
          <button
            type="button"
            disabled={!text.trim() || saving}
            onClick={async () => {
              if (!note || saving) return
              setSaving(true)
              try {
                if (await onSave({ id: note.id, text: text.trim(), color, pinned })) {
                  notify('便签已保存')
                  onClose()
                }
              } finally {
                setSaving(false)
              }
            }}
            className="btn-primary flex-1 disabled:opacity-40"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      )}
      {dialog}
    </Modal>
  )
}
