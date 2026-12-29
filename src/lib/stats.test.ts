import test from 'node:test'
import assert from 'node:assert/strict'
import {
  adherence,
  categoryBreakdown,
  focusSummary,
  getDaySnapshot,
  getFocusTimeOfDay,
  getGrowthLevel,
  getHabitStrength,
  getLongestStreak,
  getMoodInsights,
  getStreak,
  getTaskStreak,
  getTaskTotalCount,
  getTodayStatus,
  getWeeklyOverview,
  weeklyActivity,
} from './stats'
import { evaluateBadges } from '../data/badges'
import { extractHashTags } from './tags'
import { buildMarkdownExport } from './export'
import type { AppData, CheckIn, Task } from '../data/types'
import { defaultSettings } from '../storage'
import { addDays, dateAt, todayStr } from './date'

const sampleTasks: Task[] = [
  { id: 't1', title: '晨起喝水', repeat: 'daily', category: 'health', createdAt: 1000, archived: false },
  { id: 't2', title: '阅读 10 页', repeat: 'daily', category: 'study', createdAt: 1000, archived: false },
  { id: 't3', title: '整理书桌', repeat: 'once', category: 'life', createdAt: 1000, archived: false },
]

const sampleCheckIns: CheckIn[] = [
  { id: 'c1', taskId: 't1', date: '2026-11-06', completedAt: 1000 },
  { id: 'c2', taskId: 't1', date: '2026-11-07', completedAt: 2000 },
  { id: 'c3', taskId: 't1', date: '2026-11-08', completedAt: 3000 },
  { id: 'c4', taskId: 't2', date: '2026-11-08', completedAt: 3500 },
]

test('getStreak and getTaskStreak calculate consecutive days accurately', () => {
  assert.equal(getStreak(sampleCheckIns, '2026-11-08'), 3)
  assert.equal(getTaskStreak('t1', sampleCheckIns, '2026-11-08'), 3)
  assert.equal(getTaskStreak('t2', sampleCheckIns, '2026-11-08'), 1)
  assert.equal(getTaskTotalCount('t1', sampleCheckIns), 3)
})

test('getTodayStatus partitions pending and completed tasks for target date', () => {
  const statusToday = getTodayStatus(sampleTasks, sampleCheckIns, '2026-11-08')
  assert.equal(statusToday.completed, 2)
  assert.equal(statusToday.pending.length, 1)
  assert.equal(statusToday.pending[0].id, 't3')

  const statusYesterday = getTodayStatus(sampleTasks, sampleCheckIns, '2026-11-07')
  assert.equal(statusYesterday.completed, 1)
  assert.equal(statusYesterday.pending.length, 2)
})

test('archiving a task preserves historical completions in getTodayStatus and getWeeklyOverview while hiding from pending', () => {
  const archivedTasks: Task[] = [
    { ...sampleTasks[0], archived: true },
    sampleTasks[1],
    sampleTasks[2],
  ]

  // 2026-11-07: archived t1 was completed on this date -> must stay in doneToday!
  const pastStatus = getTodayStatus(archivedTasks, sampleCheckIns, '2026-11-07')
  assert.equal(pastStatus.completed, 1)
  assert.equal(pastStatus.doneToday[0].task.id, 't1')
  assert.equal(pastStatus.pending.some((t) => t.id === 't1'), false)

  // 2026-11-09: archived t1 has no check-in -> must NOT appear in pending or doneToday
  const futureStatus = getTodayStatus(archivedTasks, sampleCheckIns, '2026-11-09')
  assert.equal(futureStatus.pending.some((t) => t.id === 't1'), false)
  assert.equal(futureStatus.doneToday.some((d) => d.task.id === 't1'), false)

  // WeeklyOverview keeps historical completions consistent with StatsPage
  const overview = getWeeklyOverview(
    { tasks: archivedTasks, checkIns: sampleCheckIns, moodLogs: [] },
    '2026-11-08',
  )
  assert.equal(overview.totalCompletedTasks, 4)
  assert.equal(overview.activeDaysCount, 3)
})

test('skipped check-ins preserve streak and habit strength without inflating XP or done counts', () => {
  const task = sampleTasks[0]
  const checkInsWithSkip: CheckIn[] = [
    { id: 's1', taskId: 't1', date: '2026-11-05', completedAt: 1000, status: 'done' },
    { id: 's2', taskId: 't1', date: '2026-11-06', completedAt: 2000, status: 'done' },
    { id: 's3', taskId: 't1', date: '2026-11-07', completedAt: 3000, status: 'skipped' },
    { id: 's4', taskId: 't1', date: '2026-11-08', completedAt: 4000, status: 'done' },
  ]

  // Streak bridges over 11-07 rest day -> 3 done days preserved
  assert.equal(getStreak(checkInsWithSkip, '2026-11-08'), 3)
  assert.equal(getTaskStreak('t1', checkInsWithSkip, '2026-11-08'), 3)
  assert.equal(getLongestStreak(checkInsWithSkip), 3)
  // Skipped does not count as done in total count or XP
  assert.equal(getTaskTotalCount('t1', checkInsWithSkip), 3)
  const growth = getGrowthLevel(
    { checkIns: checkInsWithSkip, moodLogs: [], diaries: [], notes: [] },
    '2026-11-08',
  )
  assert.equal(growth.totalXP, 30)

  // On the skipped date itself, task is in skippedToday and neither in pending nor doneToday
  const skipDayStatus = getTodayStatus([task], checkInsWithSkip, '2026-11-07')
  assert.equal(skipDayStatus.skippedToday.length, 1)
  assert.equal(skipDayStatus.pending.length, 0)
  assert.equal(skipDayStatus.doneToday.length, 0)

  // Habit strength with a skipped day stays strictly higher than with an unexcused missed day
  const checkInsWithMiss = checkInsWithSkip.filter((c) => c.id !== 's3')
  const strengthWithSkip = getHabitStrength(task, checkInsWithSkip, '2026-11-08')
  const strengthWithMiss = getHabitStrength(task, checkInsWithMiss, '2026-11-08')
  assert.ok(strengthWithSkip > strengthWithMiss)
  assert.ok(strengthWithSkip > 0 && strengthWithSkip <= 100)
})

test('flexible repeats (weekdays and weekly_target) schedule accurately in getTodayStatus', () => {
  const weekdayTask: Task = {
    id: 'tw',
    title: '工作日专注',
    repeat: 'weekdays',
    weekdays: [1, 2, 3, 4, 5],
    createdAt: 1000,
    archived: false,
  }
  const weeklyTargetTask: Task = {
    id: 'tt',
    title: '每周运动 2 次',
    repeat: 'weekly_target',
    weeklyTarget: 2,
    createdAt: 1000,
    archived: false,
  }

  // 2026-11-08 is Sunday (day 0) -> weekdayTask should not be pending; 2026-11-09 is Monday (day 1) -> pending
  assert.equal(getTodayStatus([weekdayTask], [], '2026-11-08').pending.length, 0)
  assert.equal(getTodayStatus([weekdayTask], [], '2026-11-09').pending.length, 1)

  // weekly_target: once completed 2 times within Mon 11-02 .. Sun 11-08, no longer pending on 11-08
  const twoThisWeek: CheckIn[] = [
    { id: 'w1', taskId: 'tt', date: '2026-11-03', completedAt: 1000 },
    { id: 'w2', taskId: 'tt', date: '2026-11-05', completedAt: 2000 },
  ]
  assert.equal(getTodayStatus([weeklyTargetTask], twoThisWeek.slice(0, 1), '2026-11-08').pending.length, 1)
  assert.equal(getTodayStatus([weeklyTargetTask], twoThisWeek, '2026-11-08').pending.length, 0)
})

test('categoryBreakdown, weeklyActivity, and getWeeklyOverview aggregate check-ins properly', () => {
  const breakdown = categoryBreakdown(sampleTasks, sampleCheckIns)
  const health = breakdown.find((b) => b.id === 'health')
  const study = breakdown.find((b) => b.id === 'study')
  assert.equal(health?.count, 3)
  assert.equal(health?.percent, 75)
  assert.equal(study?.count, 1)
  assert.equal(study?.percent, 25)

  const week = weeklyActivity(sampleCheckIns, '2026-11-08')
  assert.equal(week.length, 7)
  assert.equal(week[6].date, '2026-11-08')
  assert.equal(week[6].count, 2)

  const overview = getWeeklyOverview(
    {
      tasks: sampleTasks,
      checkIns: sampleCheckIns,
      moodLogs: [{ id: 'm1', date: '2026-11-08', score: 5, emoji: '😊', tags: ['开心'], text: '很棒', createdAt: 3600 }],
      diaries: [{ date: '2026-11-08' }],
      focusSessions: [{ id: 'f1', date: '2026-11-08', minutes: 25, completedAt: 3700 }],
      waterLogs: { '2026-11-08': 6 },
    },
    '2026-11-08',
  )
  assert.equal(overview.days.length, 7)
  assert.equal(overview.activeDaysCount, 3)
  assert.equal(overview.totalCompletedTasks, 4)
  const lastDay = overview.days[6]
  assert.equal(lastDay.date, '2026-11-08')
  assert.equal(lastDay.completed, 2)
  assert.equal(lastDay.total, 3)
  assert.equal(lastDay.rate, 67)
  assert.deepEqual(lastDay.completedTitles, ['晨起喝水', '阅读 10 页'])
  assert.equal(lastDay.moodEmoji, '😊')
  assert.equal(lastDay.waterCups, 6)
  assert.equal(lastDay.focusMinutes, 25)
  assert.equal(lastDay.diaryCount, 1)
})

test('focusSummary, getGrowthLevel max level, and evaluateBadges work accurately', () => {
  const summary = focusSummary(
    [
      { id: 'f1', date: '2026-11-08', minutes: 25, completedAt: 1000 },
      { id: 'f2', date: '2026-11-07', minutes: 15, completedAt: 900 },
    ],
    '2026-11-08',
  )
  assert.equal(summary.todayMinutes, 25)
  assert.equal(summary.totalMinutes, 40)
  assert.equal(summary.totalSessions, 2)

  const appData: AppData = {
    version: 1,
    tasks: sampleTasks,
    checkIns: sampleCheckIns,
    moodLogs: [],
    badges: [],
    diaries: [],
    notes: [],
    focusSessions: [{ id: 'f1', date: '2026-11-08', minutes: 25, completedAt: 1000 }],
    waterLogs: { '2026-11-08': 5 },
    settings: defaultSettings(),
  }
  const recentCheckIns: CheckIn[] = [0, 1, 2].map((i) => ({
    id: `r${i}`,
    taskId: 't1',
    date: addDays(todayStr(), -i),
    completedAt: 1000 + i,
  }))
  const unlocked = evaluateBadges({
    ...appData,
    checkIns: recentCheckIns,
    focusSessions: [{ id: 'f1', date: todayStr(), minutes: 25, completedAt: 1000 }],
    waterLogs: { [todayStr()]: 5 },
  })
  assert.ok(unlocked.includes('first-checkin'))
  assert.ok(unlocked.includes('streak-3'))
  assert.ok(unlocked.includes('focus-1'))

  const growth = getGrowthLevel(appData, '2026-11-08')
  assert.equal(growth.totalXP, 4 * 10 + 25 + 5 * 2)
  assert.equal(growth.level, 1)
  assert.equal(growth.isMaxLevel, false)

  // Max level tier (Lv.8 >= 3200 XP) sets isMaxLevel = true and progressPct = 100
  const maxGrowth = getGrowthLevel(
    {
      checkIns: [],
      moodLogs: [],
      diaries: [],
      notes: [],
      focusSessions: [{ id: 'huge', date: '2026-11-08', minutes: 4000, completedAt: 1000 }],
    },
    '2026-11-08',
  )
  assert.equal(maxGrowth.level, 8)
  assert.equal(maxGrowth.isMaxLevel, true)
  assert.equal(maxGrowth.progressPct, 100)
})

test('getFocusTimeOfDay, getMoodInsights, getDaySnapshot, extractHashTags, and buildMarkdownExport work', () => {
  const morningTs = dateAt('2026-11-08', 9, 0) ?? 1000
  const eveningTs = dateAt('2026-11-08', 20, 0) ?? 2000
  const tod = getFocusTimeOfDay([
    { id: 'f1', date: '2026-11-08', minutes: 45, completedAt: morningTs },
    { id: 'f2', date: '2026-11-08', minutes: 15, completedAt: eveningTs },
  ])
  assert.equal(tod.peak?.id, 'morning')
  assert.equal(tod.peak?.percent, 75)

  const appData: AppData = {
    version: 1,
    tasks: sampleTasks,
    checkIns: sampleCheckIns,
    moodLogs: [
      { id: 'm1', date: '2026-11-06', emoji: '😊', score: 5, tags: ['开心'], text: 'good', createdAt: 1000 },
      { id: 'm2', date: '2026-11-07', emoji: '😊', score: 5, tags: ['开心'], text: 'great', createdAt: 2000 },
      { id: 'm3', date: '2026-11-05', emoji: '😐', score: 3, tags: ['疲惫'], text: 'tired', createdAt: 3000 },
    ],
    badges: [],
    diaries: [{ id: 'd1', date: '2026-11-08', text: '今天很开心 #晨间 #复盘', createdAt: 4000, updatedAt: 4000 }],
    notes: [],
    focusSessions: [{ id: 'f1', date: '2026-11-08', minutes: 25, completedAt: morningTs, mode: 'flowtime' }],
    waterLogs: { '2026-11-08': 8 },
    settings: defaultSettings(),
  }

  const insights = getMoodInsights(appData)
  assert.ok(insights.some((i) => i.id === 'habit-mood'))

  const snap = getDaySnapshot(appData, '2026-11-08')
  assert.equal(snap.doneTasks.length, 2)
  assert.equal(snap.focusMinutes, 25)
  assert.equal(snap.waterCups, 8)
  assert.equal(snap.diaries.length, 1)

  assert.deepEqual(extractHashTags('散步很棒 #晨间 #微习惯 #晨间'), ['晨间', '微习惯'])

  const md = buildMarkdownExport(appData, '2026-11-08')
  assert.ok(md.includes('# 小成就 · 个人成长手账归档'))
  assert.ok(md.includes('晨起喝水'))
  assert.ok(md.includes('今天很开心'))
})

test('adherence and longestStreak handle gaps gracefully', () => {
  const days = ['2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08']
  const adh = adherence(sampleCheckIns, days)
  assert.equal(adh.hit, 3)
  assert.equal(adh.total, 3)
  assert.equal(getLongestStreak(sampleCheckIns), 3)
})

test('deleting a task with cascaded checkIn cleanup resets streak, daily count, task count, and adherence', () => {
  const tasksAfterDelete = sampleTasks.filter((t) => t.id !== 't1')
  const checkInsAfterDelete = sampleCheckIns.filter((c) => c.taskId !== 't1')

  assert.equal(getStreak(checkInsAfterDelete, '2026-11-08'), 1)
  assert.equal(getTaskTotalCount('t1', checkInsAfterDelete), 0)

  const dayCounts = weeklyActivity(checkInsAfterDelete, '2026-11-08')
  assert.equal(dayCounts.find((d) => d.date === '2026-11-06')?.count, 0)
  assert.equal(dayCounts.find((d) => d.date === '2026-11-07')?.count, 0)
  assert.equal(dayCounts.find((d) => d.date === '2026-11-08')?.count, 1)

  const statusAfterDelete = getTodayStatus(tasksAfterDelete, checkInsAfterDelete, '2026-11-08')
  assert.equal(statusAfterDelete.completed, 1)
  assert.equal(statusAfterDelete.total, 2)

  const adhAfterDelete = adherence(checkInsAfterDelete, ['2026-11-06', '2026-11-07', '2026-11-08'])
  assert.equal(adhAfterDelete.hit, 1)
  assert.equal(adhAfterDelete.total, 1)
})

test('recreating a once task after deletion does not stay hidden due to orphan checkIns', () => {
  const onceTask: Task = { id: 't-once', title: '交材料', repeat: 'once', createdAt: 2000, archived: false }
  const cleanedCheckIns = sampleCheckIns.filter((c) => c.taskId !== 't-once')

  const status = getTodayStatus([onceTask], cleanedCheckIns, '2026-11-08')
  assert.equal(status.pending.length, 1)
  assert.equal(status.pending[0].id, 't-once')
  assert.equal(status.doneToday.length, 0)
})
