// Node 24 + 本机 Playwright + Chrome。仅服务生产构建，绝不连接已运行的浏览器。
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { readFile, readdir, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve, extname } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

const require = createRequire(import.meta.url)
const playwright = process.env.QA_PLAYWRIGHT || 'E:/tools/browser-tools/node_modules/playwright'
const executablePath = process.env.QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const key = 'xiaochengjiu/data/v1'
const output = resolve('.playwright-cli')
await mkdir(output, { recursive: true })
const dir = await mkdtemp(join(output, 'qa-'))
const report = {
  started: new Date().toISOString(), node: process.version, cases: [], errors: [], layouts: [], screenshots: [], records: [],
}
let current = '准备'
let origin
let context
const server = createServer()
const save = () => writeFile(join(dir, 'report.json'), JSON.stringify(report, null, 2))
const message = error => stripVTControlCharacters(error.stack || String(error))
  .split('\n').filter(line => !line.includes('<launching>')).join('\n').replaceAll(dir, '<qa>')

async function serve() {
  const types = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
    '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  }
  const files = new Map()
  for (const entry of await readdir('dist', { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !types[extname(entry.name)]) continue
    const path = join(entry.parentPath, entry.name)
    const name = resolve(path).slice(resolve('dist').length).replaceAll('\\', '/')
    files.set(name, await readFile(path))
  }
  const worker = files.get('/sw.js')?.toString()
  assert.ok(worker && !worker.includes('__PRECACHE__') && files.has('/index.html'), '先运行 npm run build')
  report.cache = worker.match(/const cacheName = prefix \+ '([^']+)'/)?.[1]
  assert.ok(report.cache)
  server.on('request', (req, res) => {
    const path = req.url.split('?')[0]
    const name = path === '/' ? '/index.html' : path
    const body = name === '/fixture.html' ? '<!doctype html><link rel="icon" href="data:,"><title>QA</title>' : files.get(name)
    if (!body || req.method !== 'GET') return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': types[extname(name)], 'Cache-Control': 'no-store' }).end(body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = 'http://127.0.0.1:' + server.address().port + '/'
  report.origin = origin
  for (const [path, body] of files) {
    const response = await fetch(origin + path.slice(1), { signal: AbortSignal.timeout(5000) })
    assert.equal(response.status, 200, path)
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(body), path)
  }
  report.httpFiles = files.size
  console.log(origin, files.size, '个构建文件已逐字节核对')
}

async function stopServer() {
  if (!server.listening) return
  const closed = once(server, 'close')
  server.close()
  server.closeAllConnections()
  await closed
}

async function launch(profile, offline = false) {
  const { chromium } = require(playwright)
  const ctx = await chromium.launchPersistentContext(join(dir, profile), {
    executablePath, headless: true, chromiumSandbox: true, timeout: 15000,
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    locale: 'zh-CN', colorScheme: 'light', reducedMotion: 'reduce', acceptDownloads: true, offline,
  })
  context = ctx
  report.chrome = ctx.browser()?.version()
  ctx.setDefaultTimeout(7000)
  const issue = text => report.errors.push({ test: current, text })
  ctx.on('console', msg => { if (msg.type() === 'error') issue(msg.text()) })
  ctx.on('weberror', event => issue(message(event.error())))
  ctx.on('response', res => { if (res.status() >= 400) issue(res.status() + ' ' + res.url()) })
  await ctx.route('**/*', route => {
    const url = route.request().url()
    if (url.startsWith(origin) || /^(blob|data):/.test(url)) return route.continue()
    issue('非本地请求已阻止 ' + new URL(url).origin)
    return route.abort()
  })
  return ctx
}

async function shot(page, name) {
  const file = name + '.png'
  await page.screenshot({ path: join(dir, file), animations: 'disabled', timeout: 5000 })
  report.screenshots.push(file)
}

async function run(name, work) {
  const parent = current
  current = name
  const before = report.errors.length
  const children = report.cases.length + 1
  const item = { name, status: 'running' }
  report.cases.push(item)
  try {
    await work()
    assert.ok(!report.cases.slice(children).some(x => x.status === 'fail'), '有子用例未通过')
    assert.equal(report.errors.length, before, '存在控制台、页面或请求错误，见 errors')
    item.status = 'pass'
  } catch (error) {
    item.status = 'fail'
    item.reason = message(error)
    for (const page of context?.pages() ?? []) {
      if (page.url().startsWith(origin)) await shot(page, 'failure-' + children + '-' + context.pages().indexOf(page)).catch(() => {})
    }
  }
  console.log(item.status, name, item.reason?.split('\n')[0] ?? '')
  current = parent
  await save()
  return item.status === 'pass'
}

const long = {
  task: 'T'.repeat(60), diary: 'D'.repeat(10000), note: 'N'.repeat(1000), mood: 'M'.repeat(500),
}
function fixture(stress = false) {
  const stamp = { createdAt: 1700000000000, updatedAt: 1700000000000 }
  const date = '2023-11-14'
  return {
    version: 1, checkIns: [], badges: [], focusSessions: [], waterLogs: {}, settings: { theme: 'auto' },
    tasks: [{ id: 'task', title: stress ? long.task : 'QA合成任务', cue: 'C'.repeat(40), repeat: 'daily', createdAt: stamp.createdAt }],
    diaries: [{ id: 'diary', text: stress ? long.diary : 'QA原始日记', date, ...stamp }],
    notes: [{ id: 'note', text: stress ? long.note : 'QA原始便签', color: 'amber', pinned: false, ...stamp }],
    moodLogs: stress ? [{ id: 'mood', text: long.mood, date, score: 4, emoji: '🙂', tags: [], createdAt: stamp.createdAt }] : [],
  }
}

const nav = p => p.getByRole('navigation', { name: '主导航', exact: true })
const button = (root, name) => root.getByRole('button', { name, exact: true })
const quick = p => p.locator('#journal-quick-input')
const raw = p => p.evaluate(key => localStorage.getItem(key), key)
const active = el => el.evaluate(node => node === document.activeElement)
async function open(p) {
  const response = await p.goto(origin)
  await nav(p).waitFor()
  return response
}
async function fresh(p, stress = false) {
  await p.goto(origin + 'fixture.html')
  await p.evaluate(([key, data]) => {
    sessionStorage.clear()
    localStorage.clear()
    localStorage.setItem(key, JSON.stringify(data))
  }, [key, fixture(stress)])
  await open(p)
}
async function tab(p, name) {
  await button(nav(p), name).click()
  await nav(p).locator('[aria-current="page"]').filter({ hasText: name }).waitFor()
  if (name === '统计') await p.locator('main canvas').first().waitFor()
  if (name !== '今日') await p.getByRole('heading', { level: 1, name, exact: true }).waitFor()
}
async function section(p, name) {
  await p.getByRole('button', { name: new RegExp('^' + name + '\\s*\\d+$') }).click()
  await p.getByLabel(name + '速记', { exact: true }).waitFor()
}

// React 会把受控 textarea 的值同步到 defaultValue，全文搜索可能直接命中未保存的草稿。
function cardText(p, collection, text) {
  const selector = collection === 'diaries' ? 'main li.card > p' : 'main button > p.whitespace-pre-wrap'
  return p.locator(selector).and(p.getByText(text, { exact: true }))
}

// 分别记录存储、输入框和卡片状态，失败时可分辨写入、跨页同步或渲染停在哪一步。
async function savedRecord(p, stage, collection, text) {
  const check = { stage, collection, text, stored: false, cleared: false, rendered: false }
  report.records.push(check)
  const card = cardText(p, collection, text)
  let snapshot
  try {
    await p.waitForFunction(({ key, collection, text }) => {
      const rows = JSON.parse(localStorage.getItem(key))?.[collection]
      return rows?.filter(row => row.text === text).length === 1
    }, { key, collection, text })
    check.stored = true
    await p.waitForFunction(label => {
      const input = document.querySelector('#journal-quick-input')
      return input?.getAttribute('aria-label') === label && !input.disabled && input.value === ''
    }, collection === 'diaries' ? '日记速记' : '便签速记')
    check.cleared = true
    await card.waitFor()
    assert.equal(await card.textContent(), text)
    check.rendered = true
  } finally {
    snapshot = await raw(p)
    const data = JSON.parse(snapshot)
    check.diaries = data?.diaries?.length
    check.notes = data?.notes?.length
    check.matches = data?.[collection]?.filter(row => row.text === text).length
    check.input = await p.evaluate(() => document.querySelector('#journal-quick-input')?.value ?? null)
    check.cards = await card.count()
  }
  assert.equal(check.matches, 1)
  assert.equal(check.input, '')
  assert.equal(check.cards, 1)
  return snapshot
}

// 保留根节点和局部容器的溢出检查。横滑条只有在可达且边界匹配时才能解释祖先的宽度差。
async function inspect(p, name) {
  await p.evaluate(() => document.fonts.ready.then(() => true))
  await shot(p, name)
  const info = await p.evaluate(() => {
    const overflow = []
    const strips = []
    const explained = new Set()
    const inside = (box, left, right) => box.left >= left - 1 && box.right <= right + 1
    for (const row of document.querySelectorAll('main .overflow-x-auto')) {
      if (!row.clientWidth) continue
      const style = getComputedStyle(row)
      const inset = -parseFloat(style.marginLeft)
      if (!(inset > 0)) continue
      const box = row.getBoundingClientRect()
      const parent = row.parentElement.getBoundingClientRect()
      const balanced = -parseFloat(style.marginRight) === inset &&
        parseFloat(style.paddingLeft) === inset && parseFloat(style.paddingRight) === inset &&
        Math.abs(parent.left - box.left - inset) <= 1 && Math.abs(box.right - parent.right - inset) <= 1
      let bounded = inside(box, 0, document.documentElement.clientWidth)
      for (let ancestor = row.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (getComputedStyle(ancestor).overflowX === 'visible') continue
        const left = ancestor.getBoundingClientRect().left + ancestor.clientLeft
        bounded &&= inside(box, left, left + ancestor.clientWidth)
      }
      const buttons = row.querySelectorAll('button')
      const previous = row.scrollLeft
      function reachable(button, left) {
        row.scrollTo({ left, behavior: 'instant' })
        return !!button?.offsetWidth && inside(button.getBoundingClientRect(), box.left, box.right)
      }
      const first = reachable(buttons[0], 0)
      const last = reachable(buttons[buttons.length - 1], row.scrollWidth)
      row.scrollTo({ left: previous, behavior: 'instant' })
      const valid = bounded && first && last && ['auto', 'scroll'].includes(style.overflowX)
      const metrics = { left: box.left, right: box.right, inset, bounded, balanced, first, last, valid }
      strips.push(metrics)
      if (!valid) overflow.push({ element: '横滑条', ...metrics })
      if (!valid || !balanced) continue
      // 只沿实际传播路径检查。不能放过根节点、裁切容器或其他子项造成的越界。
      for (let child = row; child.parentElement && child.parentElement.tagName !== 'MAIN'; child = child.parentElement) {
        const el = child.parentElement
        const bounds = el.getBoundingClientRect()
        if (getComputedStyle(el).overflowX !== 'visible' ||
            Math.abs(bounds.left - box.left - inset) > 1 ||
            Math.abs(bounds.right + inset - box.right) > 1 ||
            Math.abs(el.scrollWidth - el.clientWidth - inset) > 1) break
        if ([...el.children].some(other => other !== child && other.getClientRects().length &&
          !inside(other.getBoundingClientRect(), bounds.left, bounds.right))) break
        explained.add(el)
      }
    }
    for (const el of document.querySelectorAll('html,body,main,main *,nav *,[role=dialog] *')) {
      if (!(el instanceof HTMLElement) || !el.clientWidth || el.scrollWidth <= el.clientWidth + 1) continue
      if (explained.has(el)) continue
      if (el.matches('textarea,input,select,.truncate,[class*="line-clamp-"],.overflow-x-auto,.sr-only')) continue
      if (el.closest('[aria-hidden=true]') || el.querySelector(':scope > .pointer-events-none.absolute.-right-10')) continue
      overflow.push({
        element: el.tagName + '.' + [...el.classList].slice(0, 3).join('.'),
        text: el.innerText?.slice(0, 32), client: el.clientWidth, scroll: el.scrollWidth,
      })
    }
    const dock = [...document.querySelectorAll('.nav-pill-dock button')]
    const blocked = !document.querySelector('[role=dialog]') && dock.some(el => {
      const r = el.getBoundingClientRect()
      return r.width < 44 || r.height < 44 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight ||
        !el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })
    return { overflow, strips, blocked, buttons: dock.length, width: innerWidth, height: innerHeight }
  })
  report.layouts.push({ name, ...info })
  assert.deepEqual({ width: info.width, height: info.height }, p.viewportSize())
  assert.equal(info.buttons, 4)
  assert.ok(!info.blocked, '底栏有按钮被遮挡、越界或小于44px')
  assert.deepEqual(info.overflow, [], '存在横向溢出，见 layouts')
}

async function matrix(p, width, height, theme) {
  const id = [width, height, theme].join('-')
  await p.setViewportSize({ width, height })
  await p.emulateMedia({ colorScheme: theme })
  await fresh(p, true)
  await p.locator('html[data-theme="' + theme + '"]').waitFor()
  assert.equal(await p.locator('html').evaluate(el => el.classList.contains('dark')), theme === 'dark')
  await button(p, '完成「' + long.task + '」').waitFor()
  await run(id + '-today', () => inspect(p, id + '-today'))
  await tab(p, '手账')
  for (const [label, field] of [['日记', 'diary'], ['便签', 'note'], ['情绪', 'mood']]) {
    await run(id + '-' + field, async () => {
      await section(p, label)
      const text = p.locator('main p:visible').filter({ hasText: long[field].slice(0, 80) }).last()
      await text.waitFor()
      assert.equal(await text.textContent(), long[field])
      await text.evaluate(el => el.scrollIntoView({ block: 'start' }))
      await inspect(p, id + '-' + field)
    })
  }
  await section(p, '日记')
  await button(p, '写长文').click()
  await p.getByLabel('日记正文').fill(long.diary)
  await run(id + '-dialog', () => inspect(p, id + '-dialog'))
  await p.keyboard.press('Escape')
  await button(p, '放弃修改').click()
  for (const [label, field] of [['统计', 'stats'], ['我的', 'me']]) {
    await run(id + '-' + field, async () => {
      await tab(p, label)
      await inspect(p, id + '-' + field)
      const gap = await p.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight)
        const main = document.querySelector('main')
        return document.querySelector('.nav-pill-dock').getBoundingClientRect().top -
          (main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom))
      })
      assert.ok(gap >= 0, '滚动到底后内容仍被底栏覆盖')
    })
  }
}

async function keyboard(p) {
  await fresh(p)
  await button(nav(p), '今日').focus()
  await p.keyboard.press('Tab')
  assert.ok(await active(button(nav(p), '手账')))
  await p.keyboard.press('Enter')
  const opener = button(p, '写长文')
  await opener.focus()
  await p.keyboard.press('Space')
  const dialog = p.getByRole('dialog', { name: '写日记' })
  await dialog.waitFor()
  assert.ok(await active(dialog))
  await p.keyboard.press('Shift+Tab')
  assert.ok(await active(button(dialog, '取消')))
  await p.keyboard.press('Tab')
  assert.ok(await active(dialog.locator('input[type=date]')))
  const input = dialog.getByLabel('日记正文')
  await input.fill('QA保留修改')
  await p.keyboard.press('Escape')
  const guard = p.getByRole('dialog', { name: '放弃未保存的修改' })
  await guard.waitFor()
  await p.keyboard.press('Tab')
  assert.ok(await active(button(guard, '继续编辑')))
  await p.keyboard.press('Shift+Tab')
  assert.ok(await active(button(guard, '放弃修改')))
  await shot(p, 'keyboard-guard')
  await p.keyboard.press('Escape')
  await guard.waitFor({ state: 'hidden' })
  assert.ok(await active(input))
  assert.equal(await input.inputValue(), 'QA保留修改')
  await p.keyboard.press('Escape')
  await button(guard, '放弃修改').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await active(opener))
  assert.notEqual(await p.evaluate(() => document.body.style.overflow), 'hidden')
}

async function drafts(p) {
  await fresh(p)
  const initial = await raw(p)
  await tab(p, '手账')
  const diary = 'QA草稿日记\n保留换行'
  const note = 'QA草稿便签'
  await quick(p).fill(diary)
  await section(p, '便签')
  await quick(p).fill(note)
  await tab(p, '我的')
  await tab(p, '手账')
  assert.equal(await quick(p).inputValue(), note)
  await section(p, '日记')
  assert.equal(await quick(p).inputValue(), diary)
  await p.reload()
  await tab(p, '手账')
  assert.equal(await quick(p).inputValue(), diary)
  await section(p, '便签')
  assert.equal(await quick(p).inputValue(), note)
  assert.equal(await raw(p), initial)
  await shot(p, 'draft-reload')
  await quick(p).press('Enter')
  await savedRecord(p, '草稿便签保存', 'notes', note)
  await section(p, '日记')
  assert.equal(await quick(p).inputValue(), diary)
  await quick(p).press('Control+Enter')
  await savedRecord(p, '草稿日记保存', 'diaries', diary)
  await p.reload()
  await tab(p, '手账')
  assert.equal(await quick(p).inputValue(), '')
  await section(p, '便签')
  assert.equal(await quick(p).inputValue(), '')
  const saved = JSON.parse(await raw(p))
  assert.equal(saved.notes.filter(n => n.text === note).length, 1)
  assert.equal(saved.diaries.filter(n => n.text === diary).length, 1)
}

// 暂持同名 Web Lock，明确排好两个真实写请求再放行，避免用固定延时猜测竞争窗口。
async function queuedWrites(p) {
  await fresh(p)
  const b = await context.newPage()
  try {
    await open(b)
    await tab(p, '手账')
    await tab(b, '手账')
    await section(b, '便签')
    await quick(p).fill('QA排队日记')
    await quick(b).fill('QA排队便签')
    await p.evaluate(key => {
      void navigator.locks.request(key, () => new Promise(resolve => { window.releaseQA = resolve }))
    }, key)
    await p.waitForFunction(() => !!window.releaseQA)
    const pending = count => p.waitForFunction(async ([key, count]) =>
      (await navigator.locks.query()).pending.filter(lock => lock.name === key).length === count, [key, count])
    await quick(p).press('Control+Enter')
    await pending(1)
    await quick(b).press('Enter')
    await pending(2)
    await p.evaluate(() => window.releaseQA())
    await b.getByRole('status').filter({ hasText: /其他页面已更新记录|记录已更新，请核对/ }).waitFor()
    assert.equal(await quick(b).inputValue(), 'QA排队便签')
    await shot(b, 'queued-rejection')
    const first = await savedRecord(p, 'A 日记提交', 'diaries', 'QA排队日记')
    await section(b, '日记')
    assert.equal(await savedRecord(b, 'B 收到日记', 'diaries', 'QA排队日记'), first)
    assert.ok(!JSON.parse(first).notes.some(n => n.text === 'QA排队便签'))
    await section(b, '便签')
    assert.equal(await quick(b).inputValue(), 'QA排队便签')
    await quick(b).press('Enter')
    const retried = await savedRecord(b, 'B 便签重试', 'notes', 'QA排队便签')
    await section(p, '便签')
    const synced = await savedRecord(p, 'A 收到便签', 'notes', 'QA排队便签')
    assert.equal(synced, retried)
    const data = JSON.parse(synced)
    assert.deepEqual(data.diaries.map(d => d.text).sort(), ['QA原始日记', 'QA排队日记'])
    assert.deepEqual(data.notes.map(n => n.text).sort(), ['QA原始便签', 'QA排队便签'])
    assert.deepEqual({ ...data, notes: data.notes.filter(n => n.text !== 'QA排队便签') }, JSON.parse(first))
    await shot(p, 'queued-synced')
  } catch (error) {
    await shot(b, 'queued-failure-b').catch(() => {})
    throw error
  } finally {
    await p.evaluate(() => window.releaseQA?.()).catch(() => {})
    await b.close()
  }
}

// 两个标签先打开同一原文，A 保存，等 B 收到真实 storage 更新后才提交旧稿。
async function conflict(p, label, mode) {
  await fresh(p)
  const b = await context.newPage()
  const diary = label === '日记'
  const editor = page => page.getByRole('dialog', { name: '编辑' + label })
  const saveButton = page => button(editor(page), diary ? '保存日记' : '保存')
  try {
    await open(b)
    for (const page of [p, b]) {
      assert.equal(await page.evaluate(() => !!navigator.locks), mode === 'locks')
      await tab(page, '手账')
      await section(page, label)
      if (diary) await button(page, '编辑').click()
      else await page.getByText('QA原始便签', { exact: true }).click()
      const input = editor(page).getByLabel(label + '正文')
      assert.equal(await input.inputValue(), 'QA原始' + label)
      await input.fill(page === p ? 'QA先保存' : 'QA错开提交')
    }
    await saveButton(p).click()
    await editor(p).waitFor({ state: 'hidden' })
    if (mode === 'idb') {
      assert.ok(await p.evaluate(async () => (await indexedDB.databases()).some(db => db.name === 'xiaochengjiu-writes')))
    }
    await b.locator('main').getByText('QA先保存', { exact: true }).waitFor()
    const first = await raw(p)
    assert.equal(JSON.parse(first)[diary ? 'diaries' : 'notes'][0].text, 'QA先保存')
    await saveButton(b).click()
    await b.getByRole('status').filter({ hasText: '原文已更改或删除' }).waitFor()
    assert.equal(await editor(b).getByLabel(label + '正文').inputValue(), 'QA错开提交')
    assert.equal(await raw(b), first)
    await shot(b, 'conflict-' + mode + '-' + (diary ? 'diary' : 'note'))
    await p.reload()
    await tab(p, '手账')
    await section(p, label)
    await p.getByText('QA先保存', { exact: true }).waitFor()
    assert.equal(await raw(p), first)
  } finally {
    await b.close()
  }
}

async function readOnly(p, mode) {
  await fresh(p)
  const original = JSON.stringify(fixture())
  await p.getByRole('alert').filter({ hasText: '只读' }).waitFor()
  await shot(p, mode + '-readonly')
  const [copy] = await Promise.all([
    p.waitForEvent('download'), button(p, '下载原始数据').click(),
  ])
  assert.equal(await readFile(await copy.path(), 'utf8'), original)
  await tab(p, '手账')
  await p.getByText('QA原始日记', { exact: true }).waitFor()
  await quick(p).fill('QA写入应被拒绝')
  await quick(p).press('Control+Enter')
  await p.getByRole('status').filter({ hasText: '只读' }).waitFor()
  assert.equal(await quick(p).inputValue(), 'QA写入应被拒绝')
  await tab(p, '我的')
  const [download] = await Promise.all([
    p.waitForEvent('download'), button(p, '导出完整备份（JSON）').click(),
  ])
  assert.match(download.suggestedFilename(), /\.json$/)
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'))
  assert.equal(backup.data.diaries[0].text, 'QA原始日记')
  assert.equal(backup.data.notes[0].text, 'QA原始便签')
  assert.equal(await raw(p), original)
  assert.deepEqual(await p.evaluate(() => Object.keys(localStorage)), [key])
  await p.goto(origin + 'fixture.html')
  await p.evaluate(() => localStorage.clear())
  await open(p)
  await p.getByRole('alert').filter({ hasText: '只读' }).waitFor()
  assert.equal(await raw(p), null, '只读空库不得写入种子')
}

async function offline(p) {
  await fresh(p)
  await p.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated', null, { timeout: 15000 })
  const cached = await p.evaluate(async () => {
    const keys = await caches.keys()
    const name = keys.find(key => key.startsWith('xcj:'))
    return { name, entries: name ? (await (await caches.open(name)).keys()).length : 0 }
  })
  report.worker = cached
  assert.ok(cached.name?.endsWith(report.cache))
  assert.equal(cached.entries, report.httpFiles - 1, 'SW 应缓存除自身以外的所有构建资源')
  await tab(p, '手账')
  await quick(p).fill('QA在线合成日记')
  await quick(p).press('Control+Enter')
  const online = await savedRecord(p, '在线保存后关页前', 'diaries', 'QA在线合成日记')
  await shot(p, 'online-saved')
  await stopServer()
  await context.setOffline(true)
  assert.equal(await raw(p), online)
  await p.close()
  async function reopen(stage, expected) {
    const page = await context.newPage()
    const response = await open(page)
    assert.equal(response.fromServiceWorker(), true, '主文档必须来自真实 Service Worker')
    assert.ok(await page.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller))
    await tab(page, '手账')
    const actual = await savedRecord(page, stage, 'diaries', 'QA在线合成日记')
    assert.equal(actual, expected, stage + '后主记录发生变化')
    await section(page, '便签')
    return page
  }
  const reopened = await reopen('离线重开', online)
  await quick(reopened).fill('QA离线合成便签')
  await quick(reopened).press('Enter')
  const saved = await savedRecord(reopened, '离线写入后重启前', 'notes', 'QA离线合成便签')
  const data = JSON.parse(saved)
  assert.deepEqual({ ...data, notes: data.notes.filter(n => n.text !== 'QA离线合成便签') }, JSON.parse(online))
  await shot(reopened, 'offline-reopen')
  await context.close()
  await launch('offline', true)
  const restarted = await reopen('离线重启', saved)
  assert.equal(await savedRecord(restarted, '重启后便签', 'notes', 'QA离线合成便签'), saved)
  await tab(restarted, '统计')
  await shot(restarted, 'offline-restart')
}

const sizes = [[320, 568], [360, 800], [390, 844], [430, 932], [844, 390]]
const groups = {
  normal: async p => {
    for (const [w, h] of sizes) {
      for (const theme of ['light', 'dark']) {
        await run('视口 ' + [w, h, theme].join('-'), () => matrix(p, w, h, theme))
      }
    }
    await p.setViewportSize({ width: 320, height: 568 })
    await run('底栏键盘、双层弹窗与焦点恢复', () => keyboard(p))
    await p.setViewportSize({ width: 390, height: 844 })
    await run('日记和便签跨页、刷新、快捷键保存', () => drafts(p))
    await run('Web Locks 日记冲突', () => conflict(p, '日记', 'locks'))
    await run('Web Locks 便签冲突', () => conflict(p, '便签', 'locks'))
    await run('双标签排队提交、拒绝旧版本、保留草稿并重试', () => queuedWrites(p))
  },
  idb: p => conflict(p, '便签', 'idb'),
  missing: p => readOnly(p, 'missing'),
  denied: p => readOnly(p, 'denied'),
  offline,
}

report.pending = Object.keys(groups)
try {
  console.log('报告目录', dir)
  await serve()
  report.playwright = require(join(playwright, 'package.json')).version
  for (const [name, work] of Object.entries(groups)) {
    if (!await run('启动 Chrome ' + name, () => launch(name))) break
    report.pending.shift()
    try {
      if (['idb', 'missing', 'denied'].includes(name)) {
        // 仅故障用例屏蔽浏览器能力，不模拟 DOM、持久化数据、事务或 SW。
        await context.addInitScript(mode => {
          Object.defineProperty(navigator, 'locks', { value: undefined })
          if (mode === 'missing') Object.defineProperty(window, 'indexedDB', { value: undefined })
          if (mode === 'denied') Object.defineProperty(window, 'indexedDB', {
            get() { throw new DOMException('QA blocked', 'SecurityError') },
          })
        }, name)
      }
      await run(name, async () => work(await context.newPage()))
    } finally {
      await context.close()
      context = undefined
    }
  }
} catch (error) {
  report.fatal = message(error)
  console.error(report.fatal)
} finally {
  await stopServer()
  report.finished = new Date().toISOString()
  report.ok = !report.fatal && !report.pending.length && !report.errors.length &&
    report.cases.every(item => item.status === 'pass')
  await save()
  console.log('未执行组', report.pending, '截图', report.screenshots.length, '页面错误采样', report.errors.length)
  if (!report.ok) process.exitCode = 1
}
