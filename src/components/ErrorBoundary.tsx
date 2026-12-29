import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { getCorruptSnapshot, getRawSnapshot } from '../storage'
import { ShieldCheckIcon } from './Icons'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/** 根级错误边界：即使遇到未预料的渲染异常，也先让用户把原始数据导出来再重置 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('小成就渲染异常', error, info)
  }

  private download = () => {
    const raw = getRawSnapshot() ?? getCorruptSnapshot()
    if (!raw) return
    const blob = new Blob([raw], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `xiaochengjiu-emergency-${Date.now()}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  render() {
    if (!this.state.error) return this.props.children
    const hasBackup = !!(getRawSnapshot() ?? getCorruptSnapshot())
    return (
      <div className="grid min-h-dvh place-items-center bg-[#F5F5F7] px-6 dark:bg-[#0A0B0F]">
        <div className="modal-panel w-full max-w-sm rounded-[28px] p-6 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-orange-500/12 text-[var(--accent-primary)]">
            <ShieldCheckIcon size={28} />
          </div>
          <h1 className="mt-3 text-lg font-bold text-[var(--text-primary)]">页面遇到了意外情况</h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
            你的数据仍然安全保存在本机。请先下载原始备份，再尝试重新加载。
          </p>
          <button
            type="button"
            onClick={this.download}
            disabled={!hasBackup}
            className="btn-primary mt-5 w-full disabled:opacity-40"
          >
            下载原始数据备份
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-secondary mt-2.5 w-full"
          >
            重新加载
          </button>
          <p className="mt-4 break-words text-[11px] text-[var(--text-subtle)]">{this.state.error.message}</p>
        </div>
      </div>
    )
  }
}
