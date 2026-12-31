import assert from 'node:assert/strict'
import test from 'node:test'
import {
  detectTimeOverlaps,
  diffDays,
  formatBatchTitle,
  formatDurationLabel,
  formatRelativeDayLabel,
  generateBatchPlans,
  getGoalProgress,
  getMonthCalendarGrid,
  getWeekDays,
  groupDayPlans,
  hasDuplicatePlan,
  isValidTimeKey,
  normalizeLongGoals,
  normalizePlans,
  postponePlanToNextDay,
  shiftMonth,
  validatePlanBackupCollections,
} from './planLogic.ts'
import type { LongTermGoal, PlanItem } from './types.ts'

test('时间键校验与时长标签', () => {
  assert.equal(isValidTimeKey('00:00'), true)
  assert.equal(isValidTimeKey('23:59'), true)
  assert.equal(isValidTimeKey('24:00'), false)
  assert.equal(isValidTimeKey('9:00'), false)
  assert.equal(isValidTimeKey('12:60'), false)
  assert.equal(formatDurationLabel('09:00', '10:30'), '1小时30分')
  assert.equal(formatDurationLabel('09:00', '11:00'), '2小时')
  assert.equal(formatDurationLabel('14:00', '14:45'), '45分钟')
  assert.equal(formatDurationLabel('15:00', '14:00'), '')
})

test('日期差、相对标签、周条与月历矩阵边界', () => {
  assert.equal(diffDays('2026-12-31', '2027-01-02'), 2)
  assert.equal(diffDays('2026-03-01', '2026-02-28'), -1)
  assert.equal(formatRelativeDayLabel('2026-12-31', '2026-12-31'), '今天')
  assert.equal(formatRelativeDayLabel('2027-01-01', '2026-12-31'), '明天')
  assert.equal(formatRelativeDayLabel('2027-01-02', '2026-12-31'), '后天')
  assert.equal(formatRelativeDayLabel('2027-01-05', '2026-12-31'), '5天后')
  assert.equal(formatRelativeDayLabel('2026-12-30', '2026-12-31'), '昨天')

  // 2026-12-31 为周四，周一为 2026-12-28，周日为 2027-01-03
  const week = getWeekDays('2026-12-31', true)
  assert.deepEqual(week, [
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ])

  // 月历矩阵应为 7 的整数倍，并包含完整本月天数
  const grid = getMonthCalendarGrid(2027, 1) // 2027 年 2 月 (28天，2月1日周一)
  assert.equal(grid.length, 28)
  assert.equal(grid[0].date, '2027-02-01')
  assert.equal(grid[0].inMonth, true)
  assert.equal(grid[27].date, '2027-02-28')

  const decGrid = getMonthCalendarGrid(2026, 11) // 2026 年 12 月 (31天)
  assert.equal(decGrid.length % 7, 0)
  assert.equal(decGrid.filter((c) => c.inMonth).length, 31)

  // 月末切换夹紧
  assert.equal(shiftMonth('2026-01-31', 1), '2026-02-28')
  assert.equal(shiftMonth('2024-01-31', 1), '2024-02-29')
  assert.equal(shiftMonth('2026-12-15', 1), '2027-01-15')
})

test('精确小时排序、重叠检测与弹性分组', () => {
  const plans: PlanItem[] = [
    { id: 'f2', title: '随时阅读', date: '2026-12-31', precision: 'flexible', slot: 'anytime', completed: false, createdAt: 2 },
    { id: 'f1', title: '上午背单词', date: '2026-12-31', precision: 'flexible', slot: 'morning', completed: false, createdAt: 3 },
    { id: 'f3', title: '晚上散步', date: '2026-12-31', precision: 'flexible', slot: 'evening', completed: true, createdAt: 1 },
    { id: 'e3', title: '夜读', date: '2026-12-31', precision: 'exact', startTime: '20:00', endTime: '21:00', completed: false, createdAt: 10 },
    { id: 'e1', title: '复习高数', date: '2026-12-31', precision: 'exact', startTime: '09:00', endTime: '11:00', completed: false, createdAt: 11 },
    { id: 'e2', title: '线上答疑', date: '2026-12-31', precision: 'exact', startTime: '10:30', endTime: '11:30', completed: false, createdAt: 12 },
    { id: 'e4', title: '无缝衔接实验课', date: '2026-12-31', precision: 'exact', startTime: '11:30', endTime: '12:30', completed: false, createdAt: 13 },
  ]
  const grouped = groupDayPlans(plans, '2026-12-31')
  assert.deepEqual(grouped.flexible.map((p) => p.id), ['f1', 'f3', 'f2'])
  assert.deepEqual(grouped.exact.map((p) => p.id), ['e1', 'e2', 'e4', 'e3'])
  // e1 与 e2 重叠；e2 与 e4 相邻边界不重叠
  assert.equal(grouped.overlappingIds.has('e1'), true)
  assert.equal(grouped.overlappingIds.has('e2'), true)
  assert.equal(grouped.overlappingIds.has('e4'), false)
  assert.equal(grouped.overlappingIds.has('e3'), false)

  const overlapsIgnoreDone = detectTimeOverlaps(
    [
      { ...plans[4], completed: true },
      plans[5],
    ],
    { ignoreCompleted: true },
  )
  assert.equal(overlapsIgnoreDone.size, 0)
})

test('顺延到明天与去重判定', () => {
  const item: PlanItem = {
    id: 'p1',
    title: '写实验报告',
    date: '2026-12-31',
    precision: 'exact',
    startTime: '19:00',
    endTime: '20:30',
    completed: true,
    completedAt: 123456,
    createdAt: 1000,
  }
  const moved = postponePlanToNextDay(item)
  assert.equal(moved.date, '2027-01-01')
  assert.equal(moved.completed, false)
  assert.equal(moved.completedAt, undefined)
  assert.equal(moved.startTime, '19:00')

  assert.equal(
    hasDuplicatePlan([item], {
      date: '2026-12-31',
      title: '  写实验报告 ',
      precision: 'exact',
      startTime: '19:00',
      endTime: '20:30',
    }),
    true,
  )
  assert.equal(
    hasDuplicatePlan([item], {
      date: '2027-01-01',
      title: '写实验报告',
      precision: 'exact',
      startTime: '19:00',
      endTime: '20:30',
    }),
    false,
  )
})

test('长期目标进度统计与一键批量排程', () => {
  const goal: LongTermGoal = {
    id: 'g1',
    title: '六级备考',
    color: 'blue',
    startDate: '2026-12-28',
    targetDate: '2027-01-10',
    createdAt: 1000,
  }
  const existing: PlanItem[] = [
    {
      id: 'old1',
      title: '六级备考 · 第 1 天',
      date: '2026-12-31',
      precision: 'exact',
      startTime: '19:00',
      endTime: '20:30',
      goalId: 'g1',
      completed: true,
      completedAt: 2000,
      createdAt: 1500,
    },
  ]

  assert.equal(formatBatchTitle('背单词 {n} ({day} {date})', 3, '2027-01-01'), '背单词 3 (周五 1月1日)')

  // 2026-12-31(四) 到 2027-01-06(三)，只选工作日 (1-5)：四、五、一、二、三共 5 天；其中 12-31 重复跳过
  const res = generateBatchPlans(
    {
      goalId: 'g1',
      titleTemplate: '六级备考 · 第 {n} 天',
      startDate: '2026-12-31',
      endDate: '2027-01-06',
      weekdays: [1, 2, 3, 4, 5],
      precision: 'exact',
      startTime: '19:00',
      endTime: '20:30',
    },
    existing,
    5000,
  )
  assert.equal(res.error, undefined)
  assert.equal(res.matchedDays, 5)
  assert.equal(res.skippedDuplicates, 1)
  assert.equal(res.created.length, 4)
  assert.deepEqual(res.created.map((p) => p.date), [
    '2027-01-01',
    '2027-01-04',
    '2027-01-05',
    '2027-01-06',
  ])

  const progress = getGoalProgress(goal, [...existing, ...res.created], '2026-12-31')
  assert.equal(progress.total, 5)
  assert.equal(progress.completed, 1)
  assert.equal(progress.futureCount, 4)
  assert.equal(progress.percent, 20)
  assert.equal(progress.daysRemaining, 10)
  assert.equal(progress.isOverdue, false)

  // 非法输入拦截
  const badRange = generateBatchPlans(
    {
      titleTemplate: '测试',
      startDate: '2027-01-05',
      endDate: '2027-01-01',
      weekdays: [1, 2],
      precision: 'flexible',
    },
    [],
  )
  assert.ok(badRange.error)

  const badTime = generateBatchPlans(
    {
      titleTemplate: '测试',
      startDate: '2027-01-01',
      endDate: '2027-01-02',
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      precision: 'exact',
      startTime: '20:00',
      endTime: '19:00',
    },
    [],
  )
  assert.ok(badTime.error)
})

test('非法数据清洗与备份预检', () => {
  const goals = normalizeLongGoals(
    [
      { id: 'g1', title: '有效目标', color: 'emerald', startDate: '2026-12-01', targetDate: '2026-11-01' }, // target 早于 start 应被置空
      { id: 'g1', title: '重复ID', color: 'blue', startDate: '2026-12-01' },
      { id: 'bad', title: '   ', color: 'red', startDate: '2026-12-01' },
      null,
    ],
    9999,
  )
  assert.equal(goals.length, 1)
  assert.equal(goals[0].targetDate, undefined)
  assert.equal(goals[0].color, 'emerald')

  const validIds = new Set(goals.map((g) => g.id))
  const plans = normalizePlans(
    [
      {
        id: 'p1',
        title: '精确定时缺少结束时间',
        date: '2026-12-31',
        precision: 'exact',
        startTime: '09:00',
        goalId: 'orphan',
        completed: true,
      },
      {
        id: 'p2',
        title: '非法时间自动回退弹性',
        date: '2026-12-31',
        precision: 'exact',
        startTime: '99:99',
        slot: 'afternoon',
        goalId: 'g1',
      },
      {
        id: 'p3',
        title: '非法日期丢弃',
        date: '2026-13-40',
        precision: 'flexible',
      },
    ],
    validIds,
    8888,
  )
  assert.equal(plans.length, 2)
  assert.equal(plans[0].endTime, '10:00')
  assert.equal(plans[0].goalId, undefined)
  assert.equal(plans[0].completedAt, 8888)
  assert.equal(plans[1].precision, 'flexible')
  assert.equal(plans[1].slot, 'afternoon')
  assert.equal(plans[1].goalId, 'g1')

  // 备份预检应拒绝脏日期与异常时间戳
  assert.throws(() => validatePlanBackupCollections({ plans: [{ date: 'bad-date' }] }))
  assert.throws(() => validatePlanBackupCollections({ plans: [{ date: '2026-12-31', createdAt: -1 }] }))
  assert.throws(() => validatePlanBackupCollections({ longGoals: 'not-an-array' }))
  assert.doesNotThrow(() =>
    validatePlanBackupCollections({
      longGoals: [{ startDate: '2026-12-01', targetDate: '2026-12-31', createdAt: 1000 }],
      plans: [{ date: '2026-12-31', createdAt: 2000 }],
    }),
  )
})
