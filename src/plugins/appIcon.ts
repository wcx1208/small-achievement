import { Capacitor, registerPlugin } from '@capacitor/core'
import type { AppIconPreset } from '../data/types'

export interface AppIconPresetMeta {
  id: AppIconPreset
  name: string
  subtitle: string
  preview: string
}

export const APP_ICON_PRESETS: AppIconPresetMeta[] = [
  { id: 'default', name: '星空月壤', subtitle: '默认香槟水晶', preview: './icons/icon-default.png' },
  { id: 'sunrise', name: '晨曦暖阳', subtitle: '珊瑚金光日出', preview: './icons/icon-sunrise.png' },
  { id: 'aurora', name: '深海极光', subtitle: '翡翠流光星夜', preview: './icons/icon-aurora.png' },
  { id: 'moonlight', name: '极简月光', subtitle: '珠光浅色百搭', preview: './icons/icon-moonlight.png' },
]

export function isValidAppIconPreset(value: unknown): value is AppIconPreset {
  return value === 'default' || value === 'sunrise' || value === 'aurora' || value === 'moonlight'
}

export function getPresetIconPreview(preset: AppIconPreset = 'default'): string {
  return APP_ICON_PRESETS.find((item) => item.id === preset)?.preview ?? './icons/icon-default.png'
}

interface IconStateResult {
  activePreset: AppIconPreset
  supportedPresets: AppIconPreset[]
  canPinShortcut: boolean
}

interface PinShortcutResult {
  supported: boolean
  requested: boolean
  message: string
}

interface AppIconNativePlugin {
  getIconState(): Promise<IconStateResult>
  setPresetIcon(options: { preset: AppIconPreset }): Promise<{ activePreset: AppIconPreset; canPinShortcut: boolean }>
  pinCustomShortcut(options: { imageDataUrl: string; label?: string }): Promise<PinShortcutResult>
}

const AppIconNative = registerPlugin<AppIconNativePlugin>('AppIcon')

export async function getNativeIconState(): Promise<IconStateResult | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    return await AppIconNative.getIconState()
  } catch {
    return null
  }
}

export async function switchNativePresetIcon(preset: AppIconPreset): Promise<{ ok: boolean; message?: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: true }
  }
  try {
    await AppIconNative.setPresetIcon({ preset })
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message || '切换桌面图标失败' }
  }
}

export async function pinCustomIconShortcut(imageDataUrl: string, label = '小成就'): Promise<PinShortcutResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      supported: false,
      requested: false,
      message: '网页版不支持创建原生桌面快捷方式，请使用 Android APK 或将网页添加到主屏幕',
    }
  }
  try {
    return await AppIconNative.pinCustomShortcut({ imageDataUrl, label })
  } catch (error) {
    return {
      supported: true,
      requested: false,
      message: (error as Error).message || '创建桌面快捷方式失败',
    }
  }
}

/** 同步更新网页端 favicon 与 apple-touch-icon（PWA / 浏览器标签页即时联动） */
export function syncDocumentFavicon(iconHref: string | null) {
  if (typeof document === 'undefined') return
  const href = iconHref || './favicon.svg'
  const isData = href.startsWith('data:')
  const mime = isData
    ? (href.slice(5, href.indexOf(';')) || 'image/png')
    : href.endsWith('.svg')
      ? 'image/svg+xml'
      : 'image/png'

  let favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!favicon) {
    favicon = document.createElement('link')
    favicon.rel = 'icon'
    document.head.appendChild(favicon)
  }
  favicon.type = mime
  favicon.href = href

  const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')
  if (appleIcon) {
    appleIcon.href = iconHref || './apple-touch-icon.png'
  }
}
