import { useMemo, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { useData } from '../store/DataContext'
import {
  adherence,
  categoryBreakdown,
  focusSummary,
  getDaySnapshot,
  getFocusTimeOfDay,
  getHabitStrength,
  getLongestStreak,
  getMoodInsights,
  getStreak,
  getTaskStreak,
  isDoneCheckIn,
  tagFrequency,
  weeklyActivity,
} from '../lib/stats'
import { dateStr, formatDateCN, formatTime, lastNDays, monthToDateDays, weekToDateDays, weekdayCN } from '../lib/date'
import { renderWeeklyPosterPng } from '../lib/export'
import { BADGES, BADGE_MAP } from '../data/badges'
import { getCategoryMeta } from '../data/presets'
import { Heatmap } from '../features/stats/Heatmap'
import { MoodTrend } from '../features/stats/MoodTrend'
import { Modal } from '../components/Modal'
import {
  AwardIcon,
  CalendarIcon,
  CategoryIcon,
  CheckCircleIcon,
  CoffeeIcon,
  DownloadIcon,
  DropletIcon,
  FlameIcon,
  HeartIcon,
  ShareIcon,
  SparklesIcon,
  TimerIcon,
} from '../components/Icons'

/**
 * 统计页（Apple HIG 洞察重构）：
 * - 首屏突出 90 天交互热力图（点任意天展开当日快照抽屉）与 30 天心情趋势
 * - 新增：习惯强度分 (0–100%)、多色相分类分布、高效专注时段分布、离线情绪×习惯关联洞察
 * - 新增：一键生成「本周小成就」高清 PNG 分享海报（100% 离线 Canvas 渲染）
 */
export function StatsPage({
  onJumpToDate,
  resolvedDark = false,
}: {
  onJumpToDate?: (date: string) => void
  resolvedDark?: boolean
}) {
  const ctx = useData()
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [posterUrl, setPosterUrl] = useState<string | null>(null)
  const [sharingPoster, setSharingPoster] = useState(false)

  const data = ctx?.data
  const today = ctx?.today ?? ''

  const habitStrengths = useMemo(() => {
    if (!data || !today) return []
    return data.tasks
      .filter((t) => !t.archived && t.repeat !== 'once')
      .map((task) => ({
        task,
        meta: getCategoryMeta(task.category),
        strength: getHabitStrength(task, data.checkIns, today),
        streak: getTaskStreak(task.id, data.checkIns, today),
      }))
      .sort((a, b) => b.strength - a.strength)
  }, [data, today])

  const insights = useMemo(() => (data ? getMoodInsights(data) : []), [data])
  const timeOfDay = useMemo(() => getFocusTimeOfDay(data?.focusSessions ?? []), [data?.focusSessions])
  const snapshot = useMemo(
    () => (data && selectedDay ? getDaySnapshot(data, selectedDay) : null),
    [data, selectedDay],
  )

  if (!ctx || !data) return null
  const { notify } = ctx
  const isNative = Capacitor.isNativePlatform()

  const doneCount = data.checkIns.filter(isDoneCheckIn).length
  const streak = getStreak(data.checkIns, today)
  const focus = focusSummary(data.focusSessions ?? [], today)
  const days30 = lastNDays(30, today)
  const recentMoods = data.moodLogs.filter((m) => m.date >= days30[0] && m.date <= today)
  const avgMood = recentMoods.length
    ? recentMoods.reduce((sum, m) => sum + m.score, 0) / recentMoods.length
    : null
  const tagFreq = tagFrequency(data.moodLogs).slice(0, 10)
  const knownBadges = data.badges.filter((b) => BADGE_MAP[b.id])
  const weekBars = weeklyActivity(data.checkIns, today)
  const maxWeekCount = Math.max(1, ...weekBars.map((w) => w.count))
  const categories = categoryBreakdown(data.tasks, data.checkIns)

  const kpis = [
    { Icon: CheckCircleIcon, label: '累计打卡', value: `${doneCount}`, unit: '次', color: '#10B981' },
    { Icon: FlameIcon, label: '当前连胜', value: `${streak}`, unit: '天', color: '#FF6B2C' },
    { Icon: TimerIcon, label: '累计专注', value: `${focus.totalMinutes}`, unit: '分', color: '#5856D6' },
    { Icon: AwardIcon, label: '荣誉徽章', value: `${knownBadges.length}/${BADGES.length}`, unit: '', color: '#F59E0B' },
  ]

  const allCheckDates = data.checkIns.filter(isDoneCheckIn).map((c) => c.date).sort()
  const allMoodDates = data.moodLogs.map((m) => m.date).sort()
  const highlights = [
    { label: '第一次打卡', value: allCheckDates[0] ? formatDateCN(allCheckDates[0]) : '还没开始' },
    { label: '历史最长连胜', value: `${getLongestStreak(data.checkIns)} 天` },
    { label: '日记与便签', value: `${data.diaries.length} 篇 · ${data.notes.length} 张` },
    { label: '第一次记心情', value: allMoodDates[0] ? formatDateCN(allMoodDates[0]) : '期待第一笔' },
  ]
  const badgeTimeline = [...knownBadges].sort((a, b) => b.unlockedAt - a.unlockedAt).slice(0, 4)

  const week = adherence(data.checkIns, weekToDateDays(today))
  const month = adherence(data.checkIns, monthToDateDays(today))
  const rates = [
    { label: '本周坚持率', ...week },
    { label: '本月坚持率', ...month },
  ]

  const openWeeklyPoster = () => {
    const png = renderWeeklyPosterPng(data, today, resolvedDark)
    if (!png) {
      notify('当前设备暂不支持海报生成')
      return
    }
    setPosterUrl(png)
  }

  const saveOrSharePoster = async () => {
    if (!posterUrl || sharingPoster) return
    setSharingPoster(true)
    const fname = `xiaochengjiu-weekly-${today}.png`
    try {
      if (isNative) {
        const base64 = posterUrl.split(',')[1] ?? ''
        const { Filesystem, Directory } = await import('@capacitor/filesystem')
        const res = await Filesystem.writeFile({ path: fname, data: base64, directory: Directory.Cache })
        const { Share } = await import('@capacitor/share')
        await Share.share({ title: '本周小成就', text: '分享我的本周小成就', url: res.uri, dialogTitle: '保存或分享海报' })
        return
      }
      const a = document.createElement('a')
      a.href = posterUrl
      a.download = fname
      a.click()
      notify('已保存「本周小成就」高清海报 PNG')
    } catch (error) {
      if (!/cancel/i.test((error as Error).message ?? '')) notify('分享未完成，可长按图片保存')
    } finally {
      setSharingPoster(false)
    }
  }

  return (
    <div className="stagger-list space-y-4">
      <header className="flex items-end justify-between gap-2 pt-0.5">
        <div>
          <p className="page-header-sub text-xs font-medium">数据沉淀与自我觉察</p>
          <h1 className="page-header-title mt-0.5 text-[28px] font-bold leading-tight">统计</h1>
        </div>
        <button
          type="button"
          onClick={openWeeklyPoster}
          className="btn-primary min-h-[40px]! rounded-full! px-4! py-2! text-xs!"
        >
          <ShareIcon size={14} />
          <span>本周海报</span>
        </button>
      </header>

      {/* 四宫格核心 KPI（矢量图标 + tabular-nums） */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(({ Icon, label, value, unit, color }) => (
          <div key={label} className="card flex items-center gap-3 p-4!">
            <span
              className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl"
              style={{ backgroundColor: `${color}18`, color }}
            >
              <Icon size={20} />
            </span>
            <div className="min-w-0">
              <p className="text-[20px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                {value}
                {unit && <span className="ml-0.5 text-xs font-medium text-[var(--text-muted)]">{unit}</span>}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">{label}</p>
            </div>
          </div>
        ))}
      </section>

      {/* 首屏高价值双图：90 天交互热力图 + 30 天心情趋势（大幅上提！） */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">近 90 天打卡热力图</h2>
            <span className="text-[11px] font-medium text-[var(--accent-primary)]">点按日期查详情</span>
          </div>
          <Heatmap checkIns={data.checkIns} today={today} onSelectDate={setSelectedDay} />
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            颜色越深代表完成越多，点击任意方格打开当日快照
          </p>
        </section>

        <section className="card">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">近 30 天心情趋势</h2>
            <span className="text-xs font-semibold text-[var(--accent-primary)] tabular-nums">
              均分 {avgMood != null ? avgMood.toFixed(1) : '—'}
            </span>
          </div>
          <MoodTrend moodLogs={data.moodLogs} today={today} />
          <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
            近 30 天共 {recentMoods.length} 条记录（😊 5 分 ~ 😣 1 分）
          </p>
        </section>
      </div>

      {/* 习惯强度分 (0–100%) + 离线情绪×习惯洞察 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">习惯强度分</h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                指数平滑算法 · 漏签一天仅温和回落，不残酷归零
              </p>
            </div>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">{habitStrengths.length} 项</span>
          </div>
          {habitStrengths.length === 0 ? (
            <p className="rounded-2xl bg-[var(--surface-control)] px-4 py-5 text-center text-xs text-[var(--text-muted)]">
              添加每日或周期习惯后，这里会展示每项习惯的稳定强度分
            </p>
          ) : (
            <div className="space-y-3">
              {habitStrengths.slice(0, 6).map(({ task, meta, strength, streak: tStreak }) => (
                <div key={task.id}>
                  <div className="flex items-center justify-between gap-2 text-[13px] tabular-nums">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: meta.hex }} />
                      <span className="truncate">{task.title}</span>
                    </span>
                    <span className="shrink-0 text-xs text-[var(--text-muted)]">
                      {tStreak > 0 && <span className="mr-1.5 text-[var(--accent-primary)]">{tStreak}天</span>}
                      <strong className="font-semibold text-[var(--text-primary)]">{strength}%</strong>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-track)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(strength > 0 ? 4 : 0, strength)}%`, background: meta.barStyle }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 离线个人洞察（情绪 × 习惯 / 专注关联） */}
        <section className="card">
          <div className="mb-3 flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-xl bg-indigo-500/12 text-indigo-500 dark:text-indigo-400">
              <SparklesIcon size={15} />
            </span>
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">个人节奏洞察</h2>
              <p className="text-[11px] text-[var(--text-muted)]">100% 本地离线统计 · 发现让你状态更好的小事</p>
            </div>
          </div>

          {insights.length === 0 ? (
            <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-4 text-center">
              <p className="text-sm font-medium text-[var(--text-primary)]">正在积累你的个人规律</p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                继续记录几天习惯、专注和心情，这里会自动揭示哪些小事最能点亮你的情绪
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {insights.map((ins) => {
                const badgeCls =
                  ins.tone === 'emerald'
                    ? 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300'
                    : ins.tone === 'indigo'
                      ? 'bg-indigo-500/14 text-indigo-700 dark:text-indigo-300'
                      : ins.tone === 'sky'
                        ? 'bg-sky-500/14 text-sky-700 dark:text-sky-300'
                        : 'bg-orange-500/14 text-[var(--accent-primary)]'
                return (
                  <div
                    key={ins.id}
                    className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subcard)] p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--text-primary)]">{ins.title}</p>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${badgeCls}`}>
                        {ins.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{ins.detail}</p>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* 多色相领域分布 + 高效专注时段分布 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">习惯领域分布</h2>
          <p className="mt-0.5 mb-3 text-[11px] text-[var(--text-muted)]">不同生活维度的投入占比</p>
          <div className="space-y-3">
            {categories.map((cat) => (
              <div key={cat.id}>
                <div className="flex items-center justify-between text-[13px] tabular-nums">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <span style={{ color: cat.hex }}>
                      <CategoryIcon category={cat.id} size={15} />
                    </span>
                    <span>{cat.label}</span>
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {cat.count} 次 · {cat.percent}%
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-track)]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${cat.percent}%`, background: cat.barStyle }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">高效专注时段</h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">找出一天中最容易进入心流的时间</p>
            </div>
            {timeOfDay.peak && (
              <span className="rounded-full bg-indigo-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
                黄金时段：{timeOfDay.peak.label}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {timeOfDay.slots.map((slot) => {
              const isPeak = timeOfDay.peak?.id === slot.id && slot.minutes > 0
              return (
                <div
                  key={slot.id}
                  className={`rounded-2xl border p-3 transition ${
                    isPeak
                      ? 'border-indigo-500/35 bg-indigo-500/10'
                      : 'border-[var(--hairline)] bg-[var(--surface-subcard)]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">{slot.label}</span>
                    <span className="text-[10px] text-[var(--text-subtle)]">{slot.range}</span>
                  </div>
                  <p className="mt-2 text-[18px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                    {slot.minutes}
                    <span className="ml-0.5 text-[11px] font-normal text-[var(--text-muted)]">分钟</span>
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-track)]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-indigo-500 transition-all duration-300"
                      style={{ width: `${slot.percent}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* 近 7 日节奏 + 坚持率 + 高光时刻 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">近 7 日节奏</h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              共 {weekBars.reduce((s, x) => s + x.count, 0)} 次
            </span>
          </div>
          <div className="grid grid-cols-7 items-end gap-2 pt-2" style={{ height: 124 }}>
            {weekBars.map((item) => {
              const heightPct = item.count > 0 ? Math.max(18, Math.round((item.count / maxWeekCount) * 100)) : 8
              const isTodayBar = item.date === today
              return (
                <button
                  key={item.date}
                  type="button"
                  onClick={() => setSelectedDay(item.date)}
                  className="flex h-full flex-col items-center justify-end gap-1 rounded-xl py-0.5 transition hover:bg-[var(--surface-control)]"
                >
                  <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                    {item.count > 0 ? item.count : ''}
                  </span>
                  <div className="flex w-full flex-1 items-end justify-center">
                    <div
                      className={`w-5 rounded-full transition-all duration-300 ${
                        item.count > 0
                          ? isTodayBar
                            ? 'bg-gradient-to-t from-[#FF5E2B] to-[#FF9F43]'
                            : 'bg-[var(--accent-primary)]/75'
                          : 'bg-[var(--surface-track)]'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className={`text-[11px] ${isTodayBar ? 'font-bold text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'}`}>
                    {item.weekday}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="card flex flex-col justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">坚持率与高光</h2>
            <div className="mt-3 space-y-3">
              {rates.map((r) => (
                <div key={r.label}>
                  <div className="flex items-baseline justify-between text-[13px] tabular-nums">
                    <span className="text-[var(--text-secondary)]">{r.label}</span>
                    <span className="font-semibold text-[var(--accent-primary)]">
                      {Math.round(r.rate * 100)}%{' '}
                      <span className="text-xs font-normal text-[var(--text-muted)]">
                        ({r.hit}/{r.total} 天)
                      </span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-track)]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#FF9F43] to-[#FF5E2B] transition-all duration-300"
                      style={{ width: `${Math.round(r.rate * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-[var(--hairline)] pt-3.5">
            {highlights.map((h) => (
              <div key={h.label} className="rounded-xl bg-[var(--surface-control)] px-3 py-2">
                <p className="truncate text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">{h.value}</p>
                <p className="text-[11px] text-[var(--text-muted)]">{h.label}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 近期徽章与高频情绪标签 */}
      {(badgeTimeline.length > 0 || tagFreq.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {badgeTimeline.length > 0 && (
            <section className="card">
              <h2 className="mb-2.5 text-[16px] font-semibold text-[var(--text-primary)]">最近解锁的徽章</h2>
              <div className="space-y-2">
                {badgeTimeline.map((b) => {
                  const def = BADGE_MAP[b.id]
                  return (
                    <div
                      key={b.id}
                      className="flex items-center gap-2.5 rounded-xl bg-[var(--surface-control)] px-3 py-2 text-[13px] tabular-nums"
                    >
                      <span className="text-lg">{def?.emoji ?? '🏅'}</span>
                      <span className="font-medium text-[var(--text-primary)]">{def?.name ?? b.id}</span>
                      <span className="ml-auto text-xs text-[var(--text-muted)]">
                        {formatDateCN(dateStr(new Date(b.unlockedAt)))}
                      </span>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {tagFreq.length > 0 && (
            <section className="card">
              <h2 className="mb-2.5 text-[16px] font-semibold text-[var(--text-primary)]">高频情绪标签</h2>
              <div className="flex flex-wrap gap-2">
                {tagFreq.map((t) => (
                  <span
                    key={t.tag}
                    className="inline-flex items-center gap-1 rounded-full bg-orange-500/10 px-3 py-1 text-xs font-medium text-[var(--accent-primary)] tabular-nums"
                  >
                    <span>#{t.tag}</span>
                    <span className="opacity-70">{t.n}</span>
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 交互式「当日快照」抽屉（点击热力图或柱状图任意一天弹出） */}
      <Modal label="当日记录" open={snapshot !== null} onClose={() => setSelectedDay(null)}>
        {snapshot && (
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-orange-500/12 text-[var(--accent-primary)]">
                  <CalendarIcon size={18} />
                </span>
                <div>
                  <h3 className="text-[17px] font-bold text-[var(--text-primary)] tabular-nums">
                    {formatDateCN(snapshot.date)} · 周{weekdayCN(snapshot.date)}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] tabular-nums">{snapshot.date}</p>
                </div>
              </div>
              {onJumpToDate && (
                <button
                  type="button"
                  onClick={() => {
                    const target = snapshot.date
                    setSelectedDay(null)
                    onJumpToDate(target)
                  }}
                  className="btn-secondary min-h-[36px]! rounded-xl! px-3! py-1.5! text-xs! text-[var(--accent-primary)]!"
                >
                  去这天补卡
                </button>
              )}
            </div>

            {/* 三项核心摘要 */}
            <div className="mt-4 grid grid-cols-3 gap-2 text-center tabular-nums">
              <div className="rounded-2xl bg-[var(--surface-control)] p-2.5">
                <p className="text-base font-bold text-[var(--text-primary)]">{snapshot.doneTasks.length}</p>
                <p className="text-[11px] text-[var(--text-muted)]">完成打卡</p>
              </div>
              <div className="rounded-2xl bg-[var(--surface-control)] p-2.5">
                <p className="text-base font-bold text-[var(--text-primary)]">{snapshot.focusMinutes}m</p>
                <p className="text-[11px] text-[var(--text-muted)]">专注时长</p>
              </div>
              <div className="rounded-2xl bg-[var(--surface-control)] p-2.5">
                <p className="inline-flex items-center justify-center gap-1 text-base font-bold text-sky-500">
                  <DropletIcon size={14} filled />
                  {snapshot.waterCups}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">饮水杯数</p>
              </div>
            </div>

            {/* 已完成 & 休整习惯 */}
            <div className="mt-4 space-y-3">
              {snapshot.doneTasks.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-[var(--text-muted)]">完成的小事</p>
                  <ul className="space-y-1.5">
                    {snapshot.doneTasks.map(({ task, checkIn }) => {
                      const meta = getCategoryMeta(task.category)
                      return (
                        <li
                          key={checkIn.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-control)] px-3 py-2 text-xs"
                        >
                          <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--text-primary)]">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: meta.hex }} />
                            <span className="truncate">{task.title}</span>
                          </span>
                          <span className="shrink-0 text-[var(--text-subtle)] tabular-nums">
                            {formatTime(checkIn.completedAt)}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : (
                <p className="rounded-2xl bg-[var(--surface-control)] px-3 py-3 text-center text-xs text-[var(--text-muted)]">
                  这一天还没有完成打卡记录
                </p>
              )}

              {snapshot.skippedTasks.length > 0 && (
                <p className="inline-flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-300">
                  <CoffeeIcon size={14} />
                  <span>休整：{snapshot.skippedTasks.map((s) => s.task.title).join('、')}</span>
                </p>
              )}

              {snapshot.moods.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-[var(--text-muted)]">
                    <HeartIcon size={12} />
                    <span>当日心情</span>
                  </p>
                  <div className="space-y-1.5">
                    {snapshot.moods.map((m) => (
                      <div key={m.id} className="rounded-xl bg-[var(--surface-control)] px-3 py-2 text-xs">
                        <span className="mr-1.5 text-base">{m.emoji}</span>
                        <span className="text-[var(--text-primary)]">{m.text || m.tags.join(' · ') || '已记录心情'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {snapshot.diaries.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-[var(--text-muted)]">当日日记摘录</p>
                  {snapshot.diaries.map((d) => (
                    <p
                      key={d.id}
                      className="line-clamp-3 rounded-xl bg-[var(--surface-control)] px-3 py-2 font-serif text-xs leading-relaxed text-[var(--text-primary)]"
                    >
                      {d.text}
                    </p>
                  ))}
                </div>
              )}
            </div>

            <button type="button" onClick={() => setSelectedDay(null)} className="btn-secondary mt-4 w-full">
              关闭
            </button>
          </div>
        )}
      </Modal>

      {/* 「本周小成就」高清 PNG 海报预览与导出弹窗 */}
      <Modal label="统计海报" open={posterUrl !== null} onClose={() => setPosterUrl(null)}>
        {posterUrl && (
          <div>
            <p className="text-center text-[17px] font-bold text-[var(--text-primary)]">本周小成就海报</p>
            <p className="mt-0.5 text-center text-xs text-[var(--text-muted)]">
              纯本地离线渲染，保存为高清图片分享给朋友或留存相册
            </p>
            <div className="mt-3 overflow-hidden rounded-2xl border border-[var(--hairline)] shadow-md">
              <img src={posterUrl} alt="本周小成就海报" className="block w-full" />
            </div>
            <div className="mt-4 flex gap-2.5">
              <button type="button" onClick={() => setPosterUrl(null)} className="btn-secondary shrink-0 px-5">
                关闭
              </button>
              <button
                type="button"
                disabled={sharingPoster}
                onClick={() => void saveOrSharePoster()}
                className="btn-primary flex-1 disabled:opacity-40"
              >
                {isNative ? <ShareIcon size={16} /> : <DownloadIcon size={16} />}
                <span>{sharingPoster ? '处理中…' : isNative ? '分享 / 保存图片' : '下载高清 PNG'}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
