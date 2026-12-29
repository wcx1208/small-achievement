import type { AppData } from '../data/types'
import { getCategoryMeta, REPEAT_LABELS } from '../data/presets'
import { quoteOfTheDay } from '../data/quotes'
import { dateStr, formatDateCN, formatTime, lastNDays, todayStr, weekdayCN } from './date'
import {
  focusSummary,
  getGrowthLevel,
  getHabitStrength,
  getLongestStreak,
  getStreak,
  getTaskTotalCount,
  getWeeklyOverview,
  isDoneCheckIn,
} from './stats'

/** 生成纯文本 Markdown 归档，支持用户用 Obsidian / Notion / 任意编辑器永久留存 */
export function buildMarkdownExport(data: AppData, today = todayStr()): string {
  const lines: string[] = []
  const growth = getGrowthLevel(data, today)
  const streak = getStreak(data.checkIns, today)
  const longest = getLongestStreak(data.checkIns)
  const focus = focusSummary(data.focusSessions ?? [], today)
  const doneCount = data.checkIns.filter(isDoneCheckIn).length

  lines.push(`# 小成就 · 个人成长手账归档`)
  lines.push('')
  lines.push(`> 导出日期：${today} · Lv.${growth.level} ${growth.title}（成就能量 ${growth.totalXP}）`)
  lines.push('')
  lines.push(`## 总览`)
  lines.push(`- 当前连胜：${streak} 天（历史最长 ${longest} 天）`)
  lines.push(`- 累计完成打卡：${doneCount} 次`)
  lines.push(`- 累计专注：${focus.totalMinutes} 分钟（${focus.totalSessions} 次）`)
  lines.push(`- 岁月日记：${data.diaries.length} 篇 · 心情记录：${data.moodLogs.length} 条 · 灵感便签：${data.notes.length} 张`)
  lines.push('')

  lines.push(`## 习惯清单与强度`)
  if (data.tasks.length === 0) {
    lines.push(`_暂无习惯_`)
  } else {
    for (const t of data.tasks) {
      const cat = getCategoryMeta(t.category)
      const strength = getHabitStrength(t, data.checkIns, today)
      const count = getTaskTotalCount(t.id, data.checkIns)
      const stateTag = t.archived ? ' [已归档]' : ''
      lines.push(
        `- **${t.title}**${stateTag} — ${cat.label} · ${REPEAT_LABELS[t.repeat]} · 习惯强度 ${strength}% · 累计 ${count} 次`,
      )
    }
  }
  lines.push('')

  lines.push(`## 岁月日记`)
  const sortedDiaries = [...data.diaries].sort((a, b) =>
    a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1,
  )
  if (sortedDiaries.length === 0) {
    lines.push(`_暂无日记_`)
  } else {
    for (const d of sortedDiaries) {
      const meta = [d.weather, d.mood, d.tags?.length ? d.tags.map((t) => `#${t}`).join(' ') : '']
        .filter(Boolean)
        .join(' · ')
      lines.push(`### ${d.date}（周${weekdayCN(d.date)}）${meta ? ` — ${meta}` : ''}`)
      lines.push('')
      lines.push(d.text)
      lines.push('')
    }
  }

  lines.push(`## 情绪时间线`)
  const sortedMoods = [...data.moodLogs].sort((a, b) =>
    a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1,
  )
  if (sortedMoods.length === 0) {
    lines.push(`_暂无心情记录_`)
  } else {
    for (const m of sortedMoods) {
      const tags = m.tags.length ? ` [${m.tags.join(', ')}]` : ''
      lines.push(`- **${m.date} ${formatTime(m.createdAt)}** ${m.emoji} (${m.score}/5)${tags} ${m.text}`.trim())
    }
  }
  lines.push('')

  lines.push(`## 灵感便签`)
  const sortedNotes = [...data.notes].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
    return b.updatedAt - a.updatedAt
  })
  if (sortedNotes.length === 0) {
    lines.push(`_暂无便签_`)
  } else {
    for (const n of sortedNotes) {
      const prefix = n.pinned ? '[置顶] ' : ''
      const dateLabel = dateStr(new Date(n.updatedAt))
      lines.push(`- ${prefix}(${dateLabel}) ${n.text.replace(/\n/g, ' / ')}`)
    }
  }
  lines.push('')

  if ((data.focusSessions ?? []).length > 0) {
    lines.push(`## 专注记录`)
    const sortedFocus = [...(data.focusSessions ?? [])].sort((a, b) => b.completedAt - a.completedAt)
    for (const s of sortedFocus) {
      const modeLabel = s.mode === 'flowtime' ? '心流' : '番茄'
      const refl = s.reflection ? ` — ${s.reflection}` : ''
      lines.push(`- **${s.date} ${formatTime(s.completedAt)}** · ${s.taskTitle ?? '自由专注'} · ${s.minutes} 分钟（${modeLabel}）${refl}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 3): string[] {
  const lines: string[] = []
  let line = ''
  for (const ch of text) {
    if (ch === '\n') {
      lines.push(line)
      line = ''
      if (lines.length >= maxLines) break
      continue
    }
    const test = line + ch
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = ch
      if (lines.length >= maxLines) break
    } else {
      line = test
    }
  }
  if (line && lines.length < maxLines) lines.push(line)
  return lines
}

/** 渲染 100% 离线的「本周小成就」iOS 质感分享海报 PNG（Canvas 2D，高清 960×1280） */
export function renderWeeklyPosterPng(data: AppData, today = todayStr(), dark = false): string | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  const W = 960
  const H = 1280
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const days7 = lastNDays(7, today)
  const overview = getWeeklyOverview(data, today, days7)
  const streak = getStreak(data.checkIns, today)
  const growth = getGrowthLevel(data, today)
  const weekFocus = (data.focusSessions ?? [])
    .filter((s) => s.date >= days7[0] && s.date <= today)
    .reduce((sum, s) => sum + (s.minutes || 0), 0)
  const weekMoods = data.moodLogs.filter((m) => m.date >= days7[0] && m.date <= today)
  const avgMood = weekMoods.length
    ? (weekMoods.reduce((s, m) => s + m.score, 0) / weekMoods.length).toFixed(1)
    : '—'

  const fontSans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif'
  const fontSerif = '"Songti SC", "Noto Serif SC", Georgia, serif'

  // 背景渐变
  const bgGrad = ctx.createLinearGradient(0, 0, W, H)
  if (dark) {
    bgGrad.addColorStop(0, '#0C0E14')
    bgGrad.addColorStop(0.55, '#161923')
    bgGrad.addColorStop(1, '#23191B')
  } else {
    bgGrad.addColorStop(0, '#FBF8F4')
    bgGrad.addColorStop(0.55, '#F6ECE1')
    bgGrad.addColorStop(1, '#F2DFCC')
  }
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, W, H)

  // 柔和氛围光斑
  const glow = ctx.createRadialGradient(W * 0.82, H * 0.14, 20, W * 0.82, H * 0.14, 380)
  glow.addColorStop(0, dark ? 'rgba(255, 138, 76, 0.22)' : 'rgba(255, 107, 44, 0.16)')
  glow.addColorStop(1, 'rgba(255, 107, 44, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  // 主卡片容器
  const pad = 64
  const cardX = pad
  const cardY = 72
  const cardW = W - pad * 2
  const cardH = H - 144
  roundRect(ctx, cardX, cardY, cardW, cardH, 44)
  ctx.fillStyle = dark ? 'rgba(26, 29, 38, 0.92)' : 'rgba(255, 255, 255, 0.92)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.06)'
  ctx.stroke()

  const ink = dark ? '#F5F5F7' : '#1C1C1E'
  const muted = dark ? '#98989F' : '#6E6E73'
  const accent = dark ? '#FF8A4C' : '#FF6B2C'
  const subSurface = dark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(118, 118, 128, 0.07)'

  // 顶部眉标与日期
  ctx.fillStyle = accent
  ctx.font = `600 24px ${fontSans}`
  ctx.fillText('小成就 · 本周成长卡片', cardX + 56, cardY + 86)

  ctx.fillStyle = ink
  ctx.font = `700 44px ${fontSans}`
  ctx.fillText(`${formatDateCN(days7[0])} — ${formatDateCN(today)}`, cardX + 56, cardY + 146)

  ctx.fillStyle = muted
  ctx.font = `500 24px ${fontSans}`
  ctx.fillText(`Lv.${growth.level} ${growth.title} · 成就能量 ${growth.totalXP}`, cardX + 56, cardY + 190)

  // 四宫格 KPI
  const kpis = [
    { label: '本周完成', value: `${overview.totalCompletedTasks} 项`, color: '#10B981' },
    { label: '当前连胜', value: `${streak} 天`, color: accent },
    { label: '本周专注', value: `${weekFocus} 分钟`, color: '#5856D6' },
    { label: '平均心情', value: avgMood === '—' ? '—' : `${avgMood} 分`, color: '#0EA5E9' },
  ]
  const gridY = cardY + 238
  const boxW = (cardW - 56 * 2 - 24) / 2
  const boxH = 148
  kpis.forEach((k, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const bx = cardX + 56 + col * (boxW + 24)
    const by = gridY + row * (boxH + 24)
    roundRect(ctx, bx, by, boxW, boxH, 28)
    ctx.fillStyle = subSurface
    ctx.fill()

    ctx.fillStyle = k.color
    ctx.beginPath()
    ctx.arc(bx + 36, by + 44, 7, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = muted
    ctx.font = `500 22px ${fontSans}`
    ctx.fillText(k.label, bx + 54, by + 52)

    ctx.fillStyle = ink
    ctx.font = `700 44px ${fontSans}`
    ctx.fillText(k.value, bx + 32, by + 114)
  })

  // 近 7 日柱状节奏
  const chartY = gridY + boxH * 2 + 64
  ctx.fillStyle = ink
  ctx.font = `600 26px ${fontSans}`
  ctx.fillText('近 7 日坚持节奏', cardX + 56, chartY)

  ctx.fillStyle = muted
  ctx.font = `500 22px ${fontSans}`
  ctx.textAlign = 'right'
  ctx.fillText(`活跃 ${overview.activeDaysCount}/7 天 · 日均 ${overview.averageRate}%`, cardX + cardW - 56, chartY)
  ctx.textAlign = 'left'

  const barAreaY = chartY + 32
  const barAreaH = 176
  roundRect(ctx, cardX + 56, barAreaY, cardW - 112, barAreaH, 28)
  ctx.fillStyle = subSurface
  ctx.fill()

  const maxDay = Math.max(1, ...overview.days.map((d) => d.completed))
  const colW = (cardW - 112 - 48) / 7
  overview.days.forEach((d, idx) => {
    const cx = cardX + 56 + 24 + idx * colW + colW / 2
    const maxBarH = 92
    const bh = d.completed > 0 ? Math.max(18, Math.round((d.completed / maxDay) * maxBarH)) : 10
    const bx = cx - 18
    const by = barAreaY + 124 - bh
    roundRect(ctx, bx, by, 36, bh, 12)
    ctx.fillStyle = d.completed > 0 ? accent : dark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.09)'
    ctx.fill()

    if (d.completed > 0) {
      ctx.fillStyle = ink
      ctx.font = `600 18px ${fontSans}`
      ctx.textAlign = 'center'
      ctx.fillText(String(d.completed), cx, by - 10)
    }
    ctx.fillStyle = d.isToday ? accent : muted
    ctx.font = `600 20px ${fontSans}`
    ctx.textAlign = 'center'
    ctx.fillText(d.isToday ? '今天' : d.weekday.replace('周', ''), cx, barAreaY + 154)
  })
  ctx.textAlign = 'left'

  // 每日寄语块
  const quoteY = barAreaY + barAreaH + 40
  const quoteH = 176
  roundRect(ctx, cardX + 56, quoteY, cardW - 112, quoteH, 28)
  ctx.fillStyle = dark ? 'rgba(255, 138, 76, 0.10)' : 'rgba(255, 107, 44, 0.08)'
  ctx.fill()

  ctx.fillStyle = ink
  ctx.font = `500 27px ${fontSerif}`
  const qLines = wrapLines(ctx, `“${quoteOfTheDay(today)}”`, cardW - 112 - 64, 3)
  qLines.forEach((line, idx) => {
    ctx.fillText(line, cardX + 88, quoteY + 62 + idx * 42)
  })

  // 底部落款
  const footY = cardY + cardH - 48
  ctx.fillStyle = muted
  ctx.font = `500 22px ${fontSans}`
  ctx.fillText('每一件认真完成的小事，都在悄悄点亮你', cardX + 56, footY)
  ctx.textAlign = 'right'
  ctx.fillStyle = accent
  ctx.font = `600 22px ${fontSans}`
  ctx.fillText('小成就 · 离线个人手账', cardX + cardW - 56, footY)
  ctx.textAlign = 'left'

  return canvas.toDataURL('image/png')
}
