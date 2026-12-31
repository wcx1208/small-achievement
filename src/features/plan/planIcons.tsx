import type { IconProps } from '../../components/Icons'

function PlanSvg({
  size = 20,
  strokeWidth = 1.85,
  className = '',
  children,
  ...rest
}: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      {...rest}
    >
      {children}
    </svg>
  )
}

export function ClockIcon(props: IconProps) {
  return (
    <PlanSvg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </PlanSvg>
  )
}

export function TargetIcon(props: IconProps) {
  return (
    <PlanSvg {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </PlanSvg>
  )
}

export function CornerUpRightIcon(props: IconProps) {
  return (
    <PlanSvg {...props}>
      <path d="m15 14 5-5-5-5" />
      <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
    </PlanSvg>
  )
}

export function CalendarRangeIcon(props: IconProps) {
  return (
    <PlanSvg {...props}>
      <rect x="3" y="4.5" width="18" height="16.5" rx="3" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
      <path d="M7.5 14h4M12.5 17h4" />
    </PlanSvg>
  )
}

export function LayersIcon(props: IconProps) {
  return (
    <PlanSvg {...props}>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </PlanSvg>
  )
}

export function AlertSoftIcon(props: IconProps) {
  return (
    <PlanSvg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4.5M12 16h.01" />
    </PlanSvg>
  )
}
