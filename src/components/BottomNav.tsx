import type { ComponentType } from 'react'
import { hapticTap } from '../lib/haptics'
import { BarChartIcon, BookOpenIcon, CalendarIcon, SunIcon, UserCircleIcon } from './Icons'
import type { IconProps } from './Icons'

export type TabId = 'today' | 'plan' | 'journal' | 'stats' | 'me'

const TABS: { id: TabId; Icon: ComponentType<IconProps>; label: string }[] = [
  { id: 'today', Icon: SunIcon, label: '今日' },
  { id: 'plan', Icon: CalendarIcon, label: '计划' },
  { id: 'journal', Icon: BookOpenIcon, label: '手账' },
  { id: 'stats', Icon: BarChartIcon, label: '统计' },
  { id: 'me', Icon: UserCircleIcon, label: '我的' },
]

interface BottomNavProps {
  tab: TabId
  onChange: (t: TabId) => void
}

/** iOS 悬浮药丸底栏：高不透明度毛玻璃底座（零穿透文字干扰）+ 矢量图标 + 激活胶囊 */
export function BottomNav({ tab, onChange }: BottomNavProps) {
  return (
    <nav
      aria-label="主导航"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(0.65rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-3 lg:hidden"
    >
      <div className="nav-pill-dock pointer-events-auto grid w-full max-w-[408px] grid-cols-5 items-center gap-0.5 rounded-full p-1.5">
        {TABS.map(({ id, Icon, label }) => {
          const active = tab === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (!active) hapticTap()
                onChange(id)
              }}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[11px] transition-all duration-150 active:scale-95 ${
                active
                  ? 'bg-orange-500/12 text-[var(--accent-primary)] dark:bg-orange-400/16'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon size={19} strokeWidth={active ? 2.15 : 1.75} filled={active} />
              <span className={active ? 'font-semibold tracking-tight' : 'font-medium'}>{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
