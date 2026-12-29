import { useId } from 'react'
import type { ReactNode } from 'react'

interface ProgressRingProps {
  /** 0 ~ 1 */
  progress: number
  size?: number
  stroke?: number
  startColor?: string
  endColor?: string
  children?: ReactNode
}

/** iOS 精致进度圆环：SVG 双圆 + 唯一渐变 ID + 平滑 stroke-dashoffset 过渡 */
export function ProgressRing({
  progress,
  size = 96,
  stroke = 9,
  startColor = '#FF9F43',
  endColor = '#FF6B2C',
  children,
}: ProgressRingProps) {
  const gradId = useId()
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(1, progress))
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          stroke="var(--surface-track)"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          style={{ transition: 'stroke-dashoffset 0.32s cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={startColor} />
            <stop offset="100%" stopColor={endColor} />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}
