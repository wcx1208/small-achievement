import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Modal } from './Modal'
import { CheckIcon } from './Icons'
import { clampOffset, computeCropRect, coverScale } from '../lib/crop'

export interface CropBlobResult {
  blob: Blob
  width: number
  height: number
  original: boolean
}

interface CropModalProps {
  open: boolean
  /** 图片源（objectURL / dataURL 均可） */
  src: string | null
  /** 原始文件 Blob（传入后支持「原图直用」无二次压缩） */
  originalBlob?: Blob | null
  /** 是否显示「原图直用」开关（壁纸场景启用） */
  allowOriginal?: boolean
  /** 裁切框宽高比（宽/高）：壁纸传屏幕比例，图标传 1 */
  aspect: number
  title: string
  /** 输出编码：壁纸优先高清 JPEG/PNG Blob，图标用 PNG dataURL */
  outMime: 'image/jpeg' | 'image/png'
  quality?: number
  /** 输出最长边上限（高清壁纸默认最高 4096px，不再强制压糊） */
  maxOut?: number
  /** 强制输出尺寸（正方形，如图标固定 512×512），设置后严格保持该尺寸不静默缩水 */
  outSize?: number
  /** dataURL 回调（图标等小图场景） */
  onConfirm?: (dataUrl: string) => void
  /** 高清 Blob 回调（壁纸 IndexedDB 场景，无 5MB 瓶颈） */
  onConfirmBlob?: (result: CropBlobResult) => void | Promise<void>
  onCancel: () => void
}

interface Meta {
  img: HTMLImageElement
  natW: number
  natH: number
}

function frameSize(aspect: number): { w: number; h: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  let w = Math.min(320, vw - 88)
  let h = w / aspect
  const maxH = vh * 0.48
  if (h > maxH) {
    h = maxH
    w = h * aspect
  }
  return { w: Math.round(w), h: Math.round(h) }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality)
  })
}

/**
 * 高清裁切弹窗：
 * - 壁纸模式（onConfirmBlob）：基于 IndexedDB 存储，彻底取消 1.15MB 低质强压循环；
 *   支持「原图直用（100% 无损无二次压缩）」与「自由裁切（最高 4096px + 0.95 高质量编码）」两种模式。
 * - 图标模式（outSize=512）：严格保持 512×512 且 ≤ 760KB，避免重载丢失。
 */
export function CropModal({
  open,
  src,
  originalBlob,
  allowOriginal = false,
  aspect,
  title,
  outMime,
  quality = 0.95,
  maxOut,
  outSize,
  onConfirm,
  onConfirmBlob,
  onCancel,
}: CropModalProps) {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [useOriginal, setUseOriginal] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const frame = frameSize(aspect)
  const drag = useRef<{ pointerId: number; px: number; py: number; ox: number; oy: number } | null>(null)

  const canUseOriginal = Boolean(allowOriginal && originalBlob && onConfirmBlob)

  useEffect(() => {
    if (!open || !src) {
      setMeta(null)
      setError(null)
      setSaving(false)
      setUseOriginal(false)
      drag.current = null
      return
    }
    setMeta(null)
    setError(null)
    setSaving(false)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    setUseOriginal(canUseOriginal)
    drag.current = null
    const img = new Image()
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        setError('图片尺寸异常，请换一张试试')
        return
      }
      setMeta({ img, natW: img.naturalWidth, natH: img.naturalHeight })
    }
    img.onerror = () => setError('这张图片无法打开，请换一张 JPG / PNG / WebP 图片')
    img.src = src
  }, [open, src, canUseOriginal])

  const base = meta ? coverScale(meta.natW, meta.natH, frame.w, frame.h) : 1

  const outputPreviewHint = useMemo(() => {
    if (!meta) return ''
    if (outSize) return `输出：${outSize}×${outSize} 方形高清图标`
    if (useOriginal && originalBlob) {
      const sz = formatBytes(originalBlob.size)
      return `原图直用：${meta.natW}×${meta.natH}${sz ? ` · ${sz}` : ''}（零二次压缩）`
    }
    const rect = computeCropRect(meta.natW, meta.natH, frame.w, frame.h, zoom, offset.x, offset.y)
    let outW = Math.round(rect.sw)
    let outH = Math.round(rect.sh)
    if (maxOut && Math.max(outW, outH) > maxOut) {
      const k = maxOut / Math.max(outW, outH)
      outW = Math.max(1, Math.round(outW * k))
      outH = Math.max(1, Math.round(outH * k))
    }
    return `高清裁切：${outW}×${outH} · 质量 ${Math.round(quality * 100)}%`
  }, [meta, outSize, useOriginal, originalBlob, frame.w, frame.h, zoom, offset.x, offset.y, maxOut, quality])

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!meta || drag.current !== null || saving) return
    drag.current = { pointerId: e.pointerId, px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!meta || !drag.current || drag.current.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.current.px
    const dy = e.clientY - drag.current.py
    if (useOriginal && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
      setUseOriginal(false)
    }
    const next = clampOffset(
      meta.natW,
      meta.natH,
      frame.w,
      frame.h,
      zoom,
      drag.current.ox + dx,
      drag.current.oy + dy,
    )
    setOffset(next)
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current && drag.current.pointerId === e.pointerId) {
      drag.current = null
    }
  }

  const changeZoom = (z: number) => {
    if (!meta || saving) return
    setZoom(z)
    if (useOriginal && Math.abs(z - 1) > 0.01) {
      setUseOriginal(false)
    }
    setOffset((o) => clampOffset(meta.natW, meta.natH, frame.w, frame.h, z, o.x, o.y))
  }

  const toggleOriginal = (next: boolean) => {
    setUseOriginal(next)
    if (next) {
      setZoom(1)
      setOffset({ x: 0, y: 0 })
    }
  }

  const confirm = async () => {
    if (!meta || saving) return

    // 原图直用路径：零 canvas 重编码，100% 原始画质直存 IndexedDB
    if (useOriginal && canUseOriginal && originalBlob && onConfirmBlob) {
      setSaving(true)
      setError(null)
      try {
        await onConfirmBlob({
          blob: originalBlob,
          width: meta.natW,
          height: meta.natH,
          original: true,
        })
      } catch (err) {
        setError((err as Error).message || '壁纸保存失败，请重试')
      } finally {
        setSaving(false)
      }
      return
    }

    const rect = computeCropRect(meta.natW, meta.natH, frame.w, frame.h, zoom, offset.x, offset.y)
    const canvas = document.createElement('canvas')

    // 固定 512px 图标路径：严格保真 512×512 尺寸且绝对不超过存储上限（760_000 字符）
    if (outSize && onConfirm) {
      const targetLength = 760_000
      canvas.width = outSize
      canvas.height = outSize
      const context = canvas.getContext('2d')
      if (!context) {
        setError('当前设备无法处理这张图片，请换一张')
        return
      }
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.clearRect(0, 0, outSize, outSize)
      context.drawImage(meta.img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outSize, outSize)

      const pngUrl = canvas.toDataURL('image/png')
      if (pngUrl.length <= targetLength) {
        onConfirm(pngUrl)
        return
      }
      for (const q of [0.92, 0.84, 0.74, 0.62]) {
        const webpUrl = canvas.toDataURL('image/webp', q)
        if (webpUrl.startsWith('data:image/webp') && webpUrl.length <= targetLength) {
          onConfirm(webpUrl)
          return
        }
      }
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, outSize, outSize)
      context.drawImage(meta.img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outSize, outSize)
      for (const q of [0.9, 0.8, 0.68, 0.55]) {
        const jpgUrl = canvas.toDataURL('image/jpeg', q)
        if (jpgUrl.length <= targetLength) {
          onConfirm(jpgUrl)
          return
        }
      }
      setError('图标体积过大，请换一张纹理更简洁的图片')
      return
    }

    // 高清壁纸 Blob 路径：无 5MB localStorage 限制，输出最高 4096px + 0.95 高质量（PNG 原图且适中分辨率保留无损 PNG）
    let outW = Math.round(rect.sw)
    let outH = Math.round(rect.sh)
    if (maxOut && Math.max(outW, outH) > maxOut) {
      const k = maxOut / Math.max(outW, outH)
      outW = Math.max(1, Math.round(outW * k))
      outH = Math.max(1, Math.round(outH * k))
    }
    canvas.width = Math.max(1, outW)
    canvas.height = Math.max(1, outH)
    const context = canvas.getContext('2d')
    if (!context) {
      setError('当前设备无法处理这张图片，请换一张')
      return
    }
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'

    const keepPng = originalBlob?.type === 'image/png' && outW * outH <= 2600 * 2600
    const targetMime = keepPng ? 'image/png' : outMime
    if (targetMime === 'image/jpeg') {
      context.fillStyle = '#12182B'
      context.fillRect(0, 0, canvas.width, canvas.height)
    } else {
      context.clearRect(0, 0, canvas.width, canvas.height)
    }
    context.drawImage(meta.img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, canvas.width, canvas.height)

    if (onConfirmBlob) {
      setSaving(true)
      setError(null)
      try {
        const blob = await canvasToBlob(canvas, targetMime, targetMime === 'image/png' ? undefined : quality)
        if (!blob) {
          throw new Error('图片编码失败，请换一张或开启「原图直用」')
        }
        await onConfirmBlob({
          blob,
          width: canvas.width,
          height: canvas.height,
          original: false,
        })
      } catch (err) {
        setError((err as Error).message || '壁纸保存失败，请重试')
      } finally {
        setSaving(false)
      }
      return
    }

    if (onConfirm) {
      const url = canvas.toDataURL(targetMime, targetMime === 'image/png' ? undefined : quality)
      onConfirm(url)
    }
  }

  return (
    <Modal label="裁剪图片" open={open} onClose={onCancel} closeOnBackdrop={false}>
      <p className="text-center text-[17px] font-bold text-[var(--text-primary)]">{title}</p>

      {canUseOriginal && (
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-[var(--surface-control)] p-1 text-xs">
          <button
            type="button"
            disabled={saving}
            onClick={() => toggleOriginal(true)}
            aria-pressed={useOriginal}
            className={`min-h-[34px] rounded-xl font-semibold transition ${
              useOriginal
                ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            原图直用（无损）
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => toggleOriginal(false)}
            aria-pressed={!useOriginal}
            className={`min-h-[34px] rounded-xl font-semibold transition ${
              !useOriginal
                ? 'bg-white text-[var(--text-primary)] shadow-xs dark:bg-[#2c2f3b]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            自由裁切（高清）
          </button>
        </div>
      )}

      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative mx-auto mt-3.5 touch-none overflow-hidden rounded-2xl bg-neutral-900"
        style={{ width: frame.w, height: frame.h, cursor: error ? 'default' : meta ? 'grab' : 'wait' }}
      >
        {meta && (
          <img
            src={src!}
            alt=""
            draggable={false}
            className="absolute left-1/2 top-1/2 max-w-none select-none"
            style={{
              width: meta.natW * base * zoom,
              height: meta.natH * base * zoom,
              transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
            }}
          />
        )}
        {!meta && !error && (
          <div className="grid h-full place-items-center text-xs text-white/70">加载中…</div>
        )}
        {error && (
          <div className="grid h-full place-items-center p-4 text-center text-xs leading-relaxed text-red-200">
            {error}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-white/80" />
      </div>

      <p className="mt-2.5 text-center text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
        {outputPreviewHint || (useOriginal ? '原图直用：不重编码、不损清晰度' : '拖动调整位置 · 滑动下方缩放')}
      </p>

      {!useOriginal && (
        <div className="mt-2.5 flex items-center gap-3 px-1">
          <span className="shrink-0 text-xs text-[var(--text-muted)]">缩放</span>
          <input
            type="range"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            disabled={!meta || saving}
            onChange={(e) => changeZoom(Number(e.target.value))}
            className="ios-slider flex-1"
            aria-label="缩放"
          />
          <span className="w-10 shrink-0 text-right text-xs font-medium text-[var(--text-secondary)] tabular-nums">
            {zoom.toFixed(1)}x
          </span>
        </div>
      )}

      <div className="mt-4 flex gap-2.5">
        <button type="button" disabled={saving} onClick={onCancel} className="btn-secondary flex-1">
          取消
        </button>
        <button
          type="button"
          disabled={!meta || saving}
          onClick={() => void confirm()}
          className="btn-primary flex-1 disabled:opacity-40"
        >
          <CheckIcon size={16} />
          <span>{saving ? '保存中…' : '使用这张'}</span>
        </button>
      </div>
    </Modal>
  )
}
