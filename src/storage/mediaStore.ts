/**
 * IndexedDB 高清媒体存储模块（不可变引用 + 安全垃圾回收）：
 * - 每次保存分配唯一不可变键 `idb://wallpaper/<id>`（同时兼容旧版 `idb://wallpaper`）。
 * - 先落盘新图再提交 localStorage 引用；若提交失败立刻删除新建孤儿键，绝不覆盖旧壁纸或快照引用图。
 * - 仅在提交/回退成功后调用 gcUnusedWallpapers，清理当前数据与导入前快照均未引用的旧图。
 */

export const IDB_WALLPAPER_REF = 'idb://wallpaper'
export const IDB_WALLPAPER_PREFIX = 'idb://wallpaper/'
const IDB_WALLPAPER_RE = /^idb:\/\/wallpaper(?:\/([a-zA-Z0-9_-]{1,80}))?$/

const MEDIA_DB_NAME = 'xiaochengjiu-media'
const MEDIA_DB_VERSION = 1
const MEDIA_STORE_NAME = 'media'
const LEGACY_WALLPAPER_KEY = 'wallpaper'

export interface WallpaperMediaMeta {
  size: number
  mime: string
  width?: number
  height?: number
  original?: boolean
  updatedAt: number
}

interface StoredMediaRecord extends WallpaperMediaMeta {
  blob: Blob
}

export interface SaveWallpaperResult {
  ref: string
  meta: WallpaperMediaMeta
}

export function isIdbWallpaperRef(value: unknown): value is `idb://wallpaper${string}` {
  return typeof value === 'string' && IDB_WALLPAPER_RE.test(value)
}

function keyFromRef(ref: string): string | null {
  const m = IDB_WALLPAPER_RE.exec(ref)
  if (!m) return null
  return m[1] ? `wallpaper/${m[1]}` : LEGACY_WALLPAPER_KEY
}

function makeWallpaperId(): string {
  const rnd = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  return rnd
}

function hasIndexedDb(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error('当前环境不支持 IndexedDB'))
      return
    }
    const req = globalThis.indexedDB.open(MEDIA_DB_NAME, MEDIA_DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
        db.createObjectStore(MEDIA_STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('打开媒体数据库失败'))
    req.onblocked = () => reject(new Error('媒体数据库正被其他页面占用'))
  })
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error('无效的 dataURL')
  const header = dataUrl.slice(0, comma)
  const payload = dataUrl.slice(comma + 1)
  const mimeMatch = header.match(/data:([^;]+)/i)
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg'
  if (/;base64/i.test(header)) {
    const binary = atob(payload)
    const len = binary.length
    const bytes = new Uint8Array(len)
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: mime })
  }
  return new Blob([decodeURIComponent(payload)], { type: mime })
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

/** 保存高清壁纸 Blob，返回不可变引用 `idb://wallpaper/<id>` 与元数据 */
export async function saveWallpaperBlob(
  blob: Blob,
  meta?: { width?: number; height?: number; original?: boolean },
): Promise<SaveWallpaperResult> {
  const id = makeWallpaperId()
  const ref = `${IDB_WALLPAPER_PREFIX}${id}`
  const key = `wallpaper/${id}`
  const record: StoredMediaRecord = {
    blob,
    size: blob.size,
    mime: blob.type || 'image/jpeg',
    ...(meta?.width ? { width: Math.round(meta.width) } : {}),
    ...(meta?.height ? { height: Math.round(meta.height) } : {}),
    ...(meta?.original !== undefined ? { original: meta.original } : {}),
    updatedAt: Date.now(),
  }
  const db = await openMediaDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite')
      tx.objectStore(MEDIA_STORE_NAME).put(record, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('保存壁纸失败'))
      tx.onabort = () => reject(tx.error ?? new Error('保存壁纸被中止'))
    })
  } finally {
    db.close()
  }
  const { blob: _ignored, ...outMeta } = record
  return { ref, meta: outMeta }
}

export async function saveWallpaperDataUrl(
  dataUrl: string,
  meta?: { width?: number; height?: number; original?: boolean },
): Promise<SaveWallpaperResult> {
  const blob = dataUrlToBlob(dataUrl)
  return saveWallpaperBlob(blob, meta)
}

async function readWallpaperRecord(ref: string = IDB_WALLPAPER_REF): Promise<StoredMediaRecord | null> {
  if (!hasIndexedDb()) return null
  const key = keyFromRef(ref)
  if (!key) return null
  let db: IDBDatabase
  try {
    db = await openMediaDb()
  } catch {
    return null
  }
  try {
    return await new Promise<StoredMediaRecord | null>((resolve) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly')
      const req = tx.objectStore(MEDIA_STORE_NAME).get(key)
      req.onsuccess = () => {
        const val = req.result as StoredMediaRecord | undefined
        if (val && val.blob instanceof Blob) resolve(val)
        else resolve(null)
      }
      req.onerror = () => resolve(null)
    })
  } finally {
    db.close()
  }
}

export async function loadWallpaperBlob(ref: string = IDB_WALLPAPER_REF): Promise<Blob | null> {
  const record = await readWallpaperRecord(ref)
  return record?.blob ?? null
}

export async function loadWallpaperDataUrl(ref: string = IDB_WALLPAPER_REF): Promise<string | null> {
  const blob = await loadWallpaperBlob(ref)
  if (!blob) return null
  try {
    return await blobToDataUrl(blob)
  } catch {
    return null
  }
}

export async function getWallpaperMediaMeta(ref: string = IDB_WALLPAPER_REF): Promise<WallpaperMediaMeta | null> {
  const record = await readWallpaperRecord(ref)
  if (!record) return null
  const { blob: _ignored, ...meta } = record
  return meta
}

export async function deleteWallpaperRef(ref: string): Promise<void> {
  if (!hasIndexedDb()) return
  const key = keyFromRef(ref)
  if (!key) return
  let db: IDBDatabase
  try {
    db = await openMediaDb()
  } catch {
    return
  }
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite')
      tx.objectStore(MEDIA_STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    })
  } finally {
    db.close()
  }
}

/** 仅删除既不被当前数据也不被导入前快照引用的历史壁纸键 */
export async function gcUnusedWallpapers(activeRefs: Iterable<string>): Promise<void> {
  if (!hasIndexedDb()) return
  const keepKeys = new Set<string>()
  for (const ref of activeRefs) {
    const key = keyFromRef(ref)
    if (key) keepKeys.add(key)
  }
  let db: IDBDatabase
  try {
    db = await openMediaDb()
  } catch {
    return
  }
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite')
      const store = tx.objectStore(MEDIA_STORE_NAME)
      const keysReq = store.getAllKeys()
      keysReq.onsuccess = () => {
        const allKeys = keysReq.result ?? []
        for (const rawKey of allKeys) {
          if (typeof rawKey !== 'string') continue
          if (rawKey === LEGACY_WALLPAPER_KEY || rawKey.startsWith('wallpaper/')) {
            if (!keepKeys.has(rawKey)) {
              store.delete(rawKey)
            }
          }
        }
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    })
  } finally {
    db.close()
  }
}
