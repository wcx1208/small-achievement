import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSeedData,
  defaultSettings,
  extractBackupWallpaper,
  getPreImportSnapshotMeta,
  getStorageUsage,
  loadData,
  loadPreImportSnapshot,
  normalizeBackup,
  normalizeData,
  PRE_IMPORT_SNAPSHOT_KEY,
  STORAGE_KEY,
  writeData,
  withWriteLock,
  emptyData,
} from './index'
import { IDB_WALLPAPER_REF } from './mediaStore'

function installMockLocalStorage(opts?: { failKeyOnFirstLarge?: string; maxSetLength?: number }) {
  const store = new Map<string, string>()
  const mockStorage = {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      if (opts?.maxSetLength !== undefined && value.length > opts.maxSetLength) {
        throw new Error('QuotaExceededError')
      }
      if (opts?.failKeyOnFirstLarge && key === opts.failKeyOnFirstLarge && value.includes('data:image/')) {
        throw new Error('QuotaExceededError')
      }
      store.set(key, String(value))
    },
  }
  ;(globalThis as { localStorage: Storage }).localStorage = mockStorage as unknown as Storage
  return store
}

test('normalizeData preserves settings whitelist and upgrades v1.0 legacy payload losslessly', () => {
  const legacy = {
    version: 0,
    tasks: [
      { id: 't1', title: '早起喝水', repeat: 'daily', createdAt: 1700000000000, archived: false },
    ],
    checkIns: [
      { id: 'c1', taskId: 't1', date: '2026-11-01', completedAt: 1700000001000 },
    ],
    moodLogs: [
      { id: 'm1', date: '2026-11-01', emoji: '😊', score: 5, tags: ['开心'], text: '不错', createdAt: 1700000002000 },
    ],
    badges: [{ id: 'first-checkin', unlockedAt: 1700000003000 }],
    settings: {
      wallpaper: { type: 'preset', value: 'sunrise' },
      customTags: ['运动', '运动', '学习'],
      theme: 'dark',
      reminder: { enabled: true, time: '20:30' },
      cardAlpha: 0.75,
      customIcon: 'data:image/png;base64,AAA',
      unexpectedField: 'should-be-dropped',
    },
  }

  const normalized = normalizeData(legacy)
  assert.equal(normalized.version, 1)
  assert.equal(normalized.tasks.length, 1)
  assert.equal(normalized.checkIns.length, 1)
  assert.equal(normalized.diaries.length, 0)
  assert.equal(normalized.notes.length, 0)
  assert.deepEqual(normalized.focusSessions, [])
  assert.deepEqual(normalized.waterLogs, {})
  assert.deepEqual(normalized.settings.customTags, ['运动', '学习'])
  assert.equal(normalized.settings.theme, 'dark')
  assert.equal(normalized.settings.cardAlpha, 0.75)
  assert.equal(normalized.settings.reminder.time, '20:30')
  assert.equal(normalized.settings.customIcon, 'data:image/png;base64,AAA')
  assert.equal('unexpectedField' in (normalized.settings as unknown as Record<string, unknown>), false)
})

test('normalizeData handles malformed input safely without crashing', () => {
  const malformed = {
    tasks: [null, { title: '   ' }, { id: 'ok', title: '合法任务', repeat: 'invalid', createdAt: -1 }],
    checkIns: [{ taskId: 'ok', date: '2026-99-99' }, { taskId: 'ok', date: '2026-11-01', completedAt: Number.NaN }],
    moodLogs: [{ id: 'm1', date: '2026-11-01', score: 'not-a-number' }, { id: 'm2', date: '2026-11-01', score: 99, tags: ['标签'] }],
    settings: { wallpaper: { type: 'image', value: 'http://evil.example/a.png' }, cardAlpha: Number.NaN, theme: 'neon' },
  }

  const result = normalizeData(malformed)
  assert.equal(result.tasks.length, 1)
  assert.equal(result.tasks[0].repeat, 'once')
  assert.equal(result.checkIns.length, 1)
  assert.equal(result.moodLogs.length, 1)
  assert.equal(result.moodLogs[0].score, 5)
  assert.deepEqual(result.settings.wallpaper, { type: 'preset', value: 'sunrise' })
  assert.equal(result.settings.cardAlpha, 1)
  assert.equal(result.settings.theme, 'auto')
})

test('normalizeData purges orphan checkIns and dangling task foreign keys while keeping archived task checkIns', () => {
  const payload = {
    tasks: [
      { id: 'active-1', title: '进行中任务', repeat: 'daily', createdAt: 1000, archived: false },
      { id: 'archived-1', title: '已归档任务', repeat: 'daily', createdAt: 1000, archived: true },
    ],
    checkIns: [
      { id: 'c1', taskId: 'active-1', date: '2026-11-01', completedAt: 1000 },
      { id: 'c2', taskId: 'archived-1', date: '2026-11-01', completedAt: 1000 },
      { id: 'c3', taskId: 'deleted-task', date: '2026-11-01', completedAt: 1000 },
    ],
    moodLogs: [
      { id: 'm1', date: '2026-11-01', score: 4, tags: [], text: '心情记录', createdAt: 1000, relatedTaskId: 'deleted-task' },
      { id: 'm2', date: '2026-11-01', score: 5, tags: [], text: '归档关联', createdAt: 1000, relatedTaskId: 'archived-1' },
    ],
    focusSessions: [
      { id: 'f1', taskId: 'deleted-task', taskTitle: '旧任务', date: '2026-11-01', minutes: 25, completedAt: 1000 },
      { id: 'f2', taskId: 'archived-1', taskTitle: '已归档任务', date: '2026-11-01', minutes: 15, completedAt: 1000 },
    ],
  }

  const normalized = normalizeData(payload)
  assert.deepEqual(
    normalized.checkIns.map((c) => c.taskId),
    ['active-1', 'archived-1'],
  )
  assert.equal(normalized.moodLogs[0].relatedTaskId, undefined)
  assert.equal(normalized.moodLogs[0].text, '心情记录')
  assert.equal(normalized.moodLogs[1].relatedTaskId, 'archived-1')
  assert.equal(normalized.focusSessions?.[0].taskId, undefined)
  assert.equal(normalized.focusSessions?.[0].taskTitle, '旧任务')
  assert.equal(normalized.focusSessions?.[0].minutes, 25)
  assert.equal(normalized.focusSessions?.[1].taskId, 'archived-1')
})

test('normalizeBackup unwraps envelope and strictly rejects invalid dates and timestamps', () => {
  const validWrapped = {
    app: 'xiaochengjiu',
    schema: 1,
    data: {
      tasks: [{ id: 't1', title: '散步', repeat: 'daily', createdAt: 1000, archived: false }],
      checkIns: [{ id: 'c1', taskId: 't1', date: '2026-11-05', completedAt: 2000 }],
      settings: defaultSettings(),
    },
  }
  const parsed = normalizeBackup(validWrapped)
  assert.equal(parsed.tasks.length, 1)
  assert.equal(parsed.checkIns.length, 1)

  assert.throws(
    () =>
      normalizeBackup({
        tasks: [{ id: 't1', title: '散步', repeat: 'daily', createdAt: 1000 }],
        checkIns: [{ id: 'c1', taskId: 't1', date: '2026-02-30', completedAt: 2000 }],
      }),
    /日期格式/,
  )

  assert.throws(
    () =>
      normalizeBackup({
        tasks: [{ id: 't1', title: '散步', repeat: 'daily', createdAt: 1000 }],
        checkIns: [],
        waterLogs: { 'not-a-date': 3 },
      }),
    /日期格式/,
  )

  assert.throws(
    () =>
      normalizeBackup({
        tasks: [{ id: 't1', title: '散步', repeat: 'daily', createdAt: -100 }],
        checkIns: [],
      }),
    /时间戳/,
  )

  assert.throws(
    () =>
      normalizeBackup({
        tasks: [{ id: 't1', title: '散步', repeat: 'daily', createdAt: 1000 }],
        checkIns: [{ id: 'c1', taskId: 't1', date: '2026-11-05', completedAt: Number.NaN }],
      }),
    /时间戳/,
  )
})

test('pre-import snapshot save/load/clear and automatic media stripping + storage usage calculation', async () => {
  installMockLocalStorage()
  const seed = createSeedData()
  writeData(seed, null)

  // 常规快照保存与恢复
  writeData(seed, localStorage.getItem(STORAGE_KEY), 'import', seed)
  assert.ok(!getPreImportSnapshotMeta()?.strippedMedia)
  const meta1 = getPreImportSnapshotMeta()
  assert.ok(meta1)
  assert.equal(meta1.tasksCount, seed.tasks.length)
  assert.equal(meta1.checkInsCount, seed.checkIns.length)
  const loaded1 = loadPreImportSnapshot()
  assert.ok(loaded1)
  assert.equal(loaded1.tasks.length, seed.tasks.length)

  // 含大壁纸 (>800KB UTF-16, 即 >400k chars) 与 customIcon 时自动剥离媒体并标记 strippedMedia
  const largeWallpaper = `data:image/png;base64,${'A'.repeat(450_000)}`
  const largeIcon = `data:image/png;base64,${'B'.repeat(20_000)}`
  const mediaHeavy = {
    ...seed,
    settings: {
      ...seed.settings,
      wallpaper: { type: 'image' as const, value: largeWallpaper, opacity: 0.8 },
      customIcon: largeIcon,
    },
  }
  writeData(mediaHeavy, localStorage.getItem(STORAGE_KEY), 'import', mediaHeavy)
  assert.equal(getPreImportSnapshotMeta()?.strippedMedia, true)
  const loaded2 = loadPreImportSnapshot()
  assert.ok(loaded2)
  assert.deepEqual(loaded2.settings.wallpaper, { type: 'preset', value: 'sunrise' })
  assert.equal(loaded2.settings.customIcon, undefined)

  // 存储空间用量统计拆解
  const usage = getStorageUsage()
  assert.ok(usage.usedBytes > 0)
  assert.equal(usage.quotaBytes, 5 * 1024 * 1024)
  assert.ok(usage.wallpaperBytes >= largeWallpaper.length * 2)
  assert.ok(usage.iconBytes >= largeIcon.length * 2)
  assert.ok(usage.snapshotBytes > 0)
  assert.ok(usage.recordsBytes > 0)
  assert.equal(
    usage.wallpaperBytes + usage.iconBytes + usage.recordsBytes + usage.snapshotBytes,
    usage.usedBytes,
  )

  // Quota 异常降级场景：小壁纸但在写快照时抛 QuotaExceededError，降级剥离后仍写入成功
  const store = installMockLocalStorage({ failKeyOnFirstLarge: STORAGE_KEY })
  const smallMedia = {
    ...seed,
    settings: {
      ...seed.settings,
      wallpaper: { type: 'image' as const, value: 'data:image/png;base64,SMALL', opacity: 1 },
    },
  }
  const revision = writeData(seed, null, 'import', smallMedia)
  assert.equal(getPreImportSnapshotMeta()?.strippedMedia, true)
  assert.ok(store.has(STORAGE_KEY))
  writeData(loadPreImportSnapshot()!, revision, 'restore')
  assert.equal(getPreImportSnapshotMeta(), null)
  assert.equal(loadPreImportSnapshot(), null)

  // 确认 loadData 从 mock localStorage 可读
  writeData(seed, localStorage.getItem(STORAGE_KEY))
  const loadedFromMain = await loadData()
  assert.equal(loadedFromMain.data.tasks.length, seed.tasks.length)
  assert.ok(store.has(STORAGE_KEY))
})

test('normalizeData preserves new optional fields and enforces 12-cup water cap cleanly', () => {
  const payload = {
    version: 1,
    tasks: [
      { id: 'w1', title: '工作日跑步', repeat: 'weekdays', weekdays: [1, 3, 5], cue: '换好跑鞋', createdAt: 1000, archived: false },
      { id: 't1', title: '每周冥想', repeat: 'weekly_target', weeklyTarget: 4, createdAt: 1000, archived: false },
    ],
    checkIns: [
      { id: 'c1', taskId: 'w1', date: '2026-11-08', completedAt: 1000, status: 'skipped', note: '下雨休整' },
    ],
    diaries: [
      { id: 'd1', date: '2026-11-08', text: '今天读完一章 #阅读 #晚安', createdAt: 1000, updatedAt: 1000 },
    ],
    notes: [
      { id: 'n1', text: '周末去公园 #生活', color: 'sky', pinned: true, createdAt: 1000, updatedAt: 1000 },
    ],
    focusSessions: [
      { id: 'f1', taskId: 'w1', taskTitle: '工作日跑步', date: '2026-11-08', minutes: 30, mode: 'flowtime', category: 'health', reflection: '状态很好', completedAt: 1000 },
    ],
    waterLogs: { '2026-11-08': 18 },
    settings: { ...defaultSettings(), showFiveDayStrip: true },
  }
  const normalized = normalizeData(payload)
  assert.equal(normalized.tasks[0].repeat, 'weekdays')
  assert.deepEqual(normalized.tasks[0].weekdays, [1, 3, 5])
  assert.equal(normalized.tasks[0].cue, '换好跑鞋')
  assert.equal(normalized.tasks[1].repeat, 'weekly_target')
  assert.equal(normalized.tasks[1].weeklyTarget, 4)
  assert.equal(normalized.checkIns[0].status, 'skipped')
  assert.equal(normalized.checkIns[0].note, '下雨休整')
  assert.deepEqual(normalized.diaries[0].tags, ['阅读', '晚安'])
  assert.deepEqual(normalized.notes[0].tags, ['生活'])
  assert.equal(normalized.focusSessions?.[0].mode, 'flowtime')
  assert.equal(normalized.focusSessions?.[0].reflection, '状态很好')
  assert.equal(normalized.waterLogs?.['2026-11-08'], 12)
  assert.equal(normalized.settings.showFiveDayStrip, true)
})

test('failed import and restore leave main and previous snapshot intact', () => {
  const store = installMockLocalStorage({ maxSetLength: 100 })
  const prior = createSeedData()
  const raw = JSON.stringify(prior)
  store.set(STORAGE_KEY, raw)
  store.set(PRE_IMPORT_SNAPSHOT_KEY, 'old')
  const before = new Map(store)
  assert.throws(() => writeData(emptyData(), raw, 'import', prior), /存储空间不足/)
  assert.throws(() => writeData(prior, raw, 'restore'), /存储空间不足/)
  assert.deepEqual(store, before)
})

test('old snapshots survive edits, malformed snapshots cannot blank the app, rollback consumes once', () => {
  const store = installMockLocalStorage()
  const seed = createSeedData()
  const raw = writeData(emptyData(), null, 'import', seed)
  const snapshot = JSON.parse(raw)._snapshot
  assert.deepEqual(loadPreImportSnapshot(), normalizeData(seed))
  store.set(STORAGE_KEY, JSON.stringify(emptyData()))
  store.set(PRE_IMPORT_SNAPSHOT_KEY, JSON.stringify({ ...snapshot, data: {} }))
  assert.equal(loadPreImportSnapshot(), null)
  store.set(PRE_IMPORT_SNAPSHOT_KEY, JSON.stringify(snapshot))
  const edit = writeData(emptyData(), localStorage.getItem(STORAGE_KEY))
  const restored = writeData(loadPreImportSnapshot()!, edit, 'restore')
  store.set(PRE_IMPORT_SNAPSHOT_KEY, JSON.stringify(snapshot))
  assert.equal(loadPreImportSnapshot(), null)
  assert.equal(loadData().data.notes.length, seed.notes.length)
  assert.throws(() => writeData(seed, edit, 'restore'), /其他页面/)
  assert.equal(store.get(STORAGE_KEY), restored)
})

test('two tabs with one baseline cannot overwrite each other or lose the inline snapshot', async () => {
  const store = installMockLocalStorage()
  const seed = createSeedData()
  const raw = writeData(emptyData(), null, 'import', seed)
  const attempts = await Promise.allSettled([1, 2].map(n => withWriteLock(() =>
    writeData({ ...emptyData(), waterLogs: { '2026-12-30': n } }, raw))))
  assert.equal(attempts.filter(item => item.status === 'fulfilled').length, 1)
  assert.equal(loadData().data.waterLogs?.['2026-12-30'], 1)
  assert.deepEqual(loadPreImportSnapshot(), normalizeData(seed))
  assert.ok(!JSON.stringify(loadData().data).includes('_snapshot'))
  assert.throws(() => writeData(seed, raw, 'import', seed), /其他页面/)
  assert.ok(!store.has(PRE_IMPORT_SNAPSHOT_KEY))
})

async function withoutLocks(database: unknown, run: () => Promise<void>) {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const idb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: database })
  try {
    await run()
  } finally {
    if (nav) Object.defineProperty(globalThis, 'navigator', nav)
    else Reflect.deleteProperty(globalThis, 'navigator')
    if (idb) Object.defineProperty(globalThis, 'indexedDB', idb)
    else Reflect.deleteProperty(globalThis, 'indexedDB')
  }
}

test('missing locks and IndexedDB never run a write or seed a blank origin', async () => {
  const store = installMockLocalStorage()
  await withoutLocks(undefined, async () => {
    await assert.rejects(withWriteLock(() => loadData()), /只读/)
    assert.equal(store.size, 0)
  })
})

test('read-only load preserves exportable records and never writes seeds or corrupt copies', () => {
  const store = installMockLocalStorage()
  assert.deepEqual(loadData(null, true).data, emptyData())
  assert.equal(loadData('{broken', true).corruptRaw, '{broken')
  const raw = JSON.stringify(createSeedData())
  store.set(STORAGE_KEY, raw)
  assert.deepEqual(loadData(raw, true).data, normalizeBackup(JSON.parse(raw)))
  assert.deepEqual([...store], [[STORAGE_KEY, raw]])
})

test('blocked IndexedDB rejects and closes a late connection without executing work', async () => {
  let writes = 0
  let closed = false
  const request = {
    result: { close: () => { closed = true } },
    onblocked: () => {}, onsuccess: () => {},
  }
  await withoutLocks({ open: () => request }, async () => {
    const pending = withWriteLock(() => ++writes)
    request.onblocked()
    await assert.rejects(pending, /只读/)
    request.onsuccess()
    assert.ok(closed)
    assert.equal(writes, 0)
  })
})

test('normalizeData accepts immutable idb://wallpaper/<id> and valid appIconPreset while rejecting invalid refs/presets', () => {
  const immutableRef = 'idb://wallpaper/abc123_XYZ-9'
  const valid = normalizeData({
    tasks: [],
    checkIns: [],
    settings: {
      wallpaper: { type: 'image', value: immutableRef, opacity: 0.72 },
      appIconPreset: 'aurora',
    },
  })
  assert.deepEqual(valid.settings.wallpaper, { type: 'image', value: immutableRef, opacity: 0.72 })
  assert.equal(valid.settings.appIconPreset, 'aurora')

  const legacy = normalizeData({
    tasks: [],
    checkIns: [],
    settings: {
      wallpaper: { type: 'image', value: IDB_WALLPAPER_REF, opacity: 0.9 },
    },
  })
  assert.deepEqual(legacy.settings.wallpaper, { type: 'image', value: IDB_WALLPAPER_REF, opacity: 0.9 })

  const invalid = normalizeData({
    tasks: [],
    checkIns: [],
    settings: {
      wallpaper: { type: 'image', value: 'idb://wallpaper/../hack', opacity: 0.8 },
      appIconPreset: 'legacy-cheng',
    },
  })
  assert.deepEqual(invalid.settings.wallpaper, { type: 'preset', value: 'sunrise' })
  assert.equal(invalid.settings.appIconPreset, undefined)
})

test('extractBackupWallpaper separates large HD wallpaper without hitting localStorage quota', () => {
  const largeUrl = 'data:image/jpeg;base64,' + 'A'.repeat(2_000_000)
  const raw = {
    app: 'xiaochengjiu',
    schema: 1,
    data: {
      tasks: [{ id: 't1', title: '阅读', repeat: 'daily', createdAt: 1000, archived: false }],
      checkIns: [],
      settings: {
        wallpaper: { type: 'image', value: largeUrl, opacity: 0.85 },
        appIconPreset: 'moonlight',
        theme: 'dark',
        customTags: [],
        reminder: { enabled: false, time: '21:00' },
      },
    },
  }
  const { sanitized, wallpaperDataUrl, wallpaperOpacity } = extractBackupWallpaper(raw)
  assert.equal(wallpaperDataUrl, largeUrl)
  assert.equal(wallpaperOpacity, 0.85)
  const normalized = normalizeBackup(sanitized)
  assert.deepEqual(normalized.settings.wallpaper, { type: 'image', value: IDB_WALLPAPER_REF, opacity: 0.85 })
  assert.equal(normalized.settings.appIconPreset, 'moonlight')

  installMockLocalStorage()
  writeData(normalized, null)
  const usage = getStorageUsage()
  assert.ok(usage.wallpaperBytes < 200)
  assert.ok(usage.usedBytes < 5000)
})

test('normalizeData and normalizeBackup round-trip plans and longGoals while dropping orphan goalId', () => {
  const payload = {
    app: 'xiaochengjiu',
    schema: 1,
    data: {
      tasks: [],
      checkIns: [],
      longGoals: [
        { id: 'g1', title: '英语六级', color: 'blue', startDate: '2026-12-01', targetDate: '2027-06-15', createdAt: 1000 },
      ],
      plans: [
        { id: 'p1', title: '背单词', date: '2026-12-31', precision: 'flexible', slot: 'morning', goalId: 'g1', completed: false, createdAt: 2000 },
        { id: 'p2', title: '模考', date: '2027-01-02', precision: 'exact', startTime: '09:00', endTime: '11:30', goalId: 'missing-goal', completed: true, completedAt: 3000, createdAt: 2500 },
      ],
      settings: defaultSettings(),
    },
  }
  const parsed = normalizeBackup(payload)
  assert.equal(parsed.longGoals?.length, 1)
  assert.equal(parsed.plans?.length, 2)
  assert.equal(parsed.plans?.[0].goalId, 'g1')
  assert.equal(parsed.plans?.[1].goalId, undefined)
  assert.equal(parsed.plans?.[1].endTime, '11:30')
  assert.equal(parsed.plans?.[1].completed, true)

  // 备份仅有 plans 时也不应被判定为空备份
  const plansOnly = normalizeBackup({
    tasks: [],
    checkIns: [],
    plans: [{ id: 'p3', title: '散步', date: '2027-01-03', precision: 'flexible', createdAt: 4000 }],
  })
  assert.equal(plansOnly.plans?.length, 1)
  assert.equal(plansOnly.longGoals?.length, 0)

  // 拒绝含脏计划日期的备份
  assert.throws(() => normalizeBackup({
    tasks: [],
    checkIns: [],
    plans: [{ id: 'bad', title: '坏日期', date: '2027-99-99', precision: 'flexible', createdAt: 4000 }],
  }))
})

test('large dataset pre-import snapshot preserves idb:// wallpaper ref while still stripping embedded customIcon', () => {
  installMockLocalStorage()
  const ref = 'idb://wallpaper/test_a'
  const bigText = '日'.repeat(9500)
  const diaries = Array.from({ length: 45 }, (_, i) => ({
    id: `d-${i}`,
    date: '2026-12-31',
    text: bigText,
    createdAt: 1000 + i,
    updatedAt: 1000 + i,
  }))
  const prevNoIcon = normalizeData({
    tasks: [],
    checkIns: [],
    diaries,
    settings: {
      wallpaper: { type: 'image', value: ref, opacity: 0.9 },
      theme: 'auto',
      customTags: [],
      reminder: { enabled: false, time: '21:00' },
    },
  })
  const nextData = emptyData()
  const rawPrev1 = writeData(prevNoIcon, null)
  writeData(nextData, rawPrev1, 'import', prevNoIcon)
  const snap1 = loadPreImportSnapshot()
  assert.ok(snap1)
  assert.deepEqual(snap1.settings.wallpaper, { type: 'image', value: ref, opacity: 0.9 })
  assert.equal(getPreImportSnapshotMeta()?.strippedMedia, undefined)

  // 若同时含超大内嵌 customIcon，剥离头像后仍必须保留轻量的 idb:// 壁纸引用
  const prevWithIcon = normalizeData({
    ...prevNoIcon,
    settings: {
      ...prevNoIcon.settings,
      customIcon: 'data:image/png;base64,' + 'B'.repeat(100_000),
    },
  })
  localStorage.clear()
  const rawPrev2 = writeData(prevWithIcon, null)
  writeData(nextData, rawPrev2, 'import', prevWithIcon)
  const snap2 = loadPreImportSnapshot()
  assert.ok(snap2)
  assert.deepEqual(snap2.settings.wallpaper, { type: 'image', value: ref, opacity: 0.9 })
  assert.equal(snap2.settings.customIcon, undefined)
  assert.equal(getPreImportSnapshotMeta()?.strippedMedia, true)
})
