/** Small inline icons. Status always ships icon + label, never color alone. */
import type { ReactElement } from 'react';
type P = { className?: string };
const base = { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };

export const IconCheck = ({ className = 'icon' }: P) => (<svg {...base} className={className}><circle cx="8" cy="8" r="6.2" /><path d="M5.2 8.2l1.9 1.9 3.7-4" /></svg>);
export const IconAlert = ({ className = 'icon' }: P) => (<svg {...base} className={className}><path d="M8 2.2l6.2 11H1.8z" /><path d="M8 6.5v3" /><path d="M8 11.4v.1" /></svg>);
export const IconEye = ({ className = 'icon' }: P) => (<svg {...base} className={className}><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.9" /></svg>);
export const IconMinus = ({ className = 'icon' }: P) => (<svg {...base} className={className}><circle cx="8" cy="8" r="6.2" /><path d="M5.3 8h5.4" /></svg>);
export const IconArrowIn = ({ className = 'icon' }: P) => (<svg {...base} className={className}><path d="M2.5 8h8" /><path d="M7.5 4.8L10.7 8l-3.2 3.2" /><path d="M13.5 3v10" /></svg>);
export const IconArrowOut = ({ className = 'icon' }: P) => (<svg {...base} className={className}><path d="M13.5 8h-8" /><path d="M8.5 4.8L5.3 8l3.2 3.2" /><path d="M2.5 3v10" /></svg>);
export const IconRadar = ({ className = 'icon' }: P) => (<svg viewBox="0 0 24 24" fill="none" stroke="#05140d" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden><circle cx="12" cy="12" r="8.5" opacity=".55" /><circle cx="12" cy="12" r="4.5" opacity=".8" /><path d="M12 12l6-6" /><circle cx="12" cy="12" r="1.4" fill="#05140d" /></svg>);
export const IconChevron = ({ className = 'icon chev' }: P) => (<svg {...base} className={className}><path d="M6 3.5L10.5 8 6 12.5" /></svg>);
export const IconRefresh = ({ className = 'icon' }: P) => (<svg {...base} className={className}><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" /><path d="M13.5 2.5v3h-3" /></svg>);
export const IconUp = ({ className = 'icon' }: P) => (<svg {...base} className={className} style={{ width: 10, height: 10 }}><path d="M8 13V3M4 7l4-4 4 4" /></svg>);
export const IconDown = ({ className = 'icon' }: P) => (<svg {...base} className={className} style={{ width: 10, height: 10 }}><path d="M8 3v10M4 9l4 4 4-4" /></svg>);

const STATUS: Record<string, { Icon: (p: P) => ReactElement; label: string }> = {
  signal: { Icon: IconCheck, label: 'Signal' },
  stretched: { Icon: IconAlert, label: 'Stretched' },
  watch: { Icon: IconEye, label: 'Watch' },
  skip: { Icon: IconMinus, label: 'Filtered' },
  enter: { Icon: IconArrowIn, label: 'Entered' },
  exit: { Icon: IconArrowOut, label: 'Exited' },
};

export function StatusPill({ status, large, label }: { status: string; large?: boolean; label?: string }) {
  const s = STATUS[status] ?? { Icon: IconMinus, label: status };
  return (
    <span className={`pill ${status}${large ? ' lg' : ''}`}>
      <s.Icon />
      {label ?? s.label}
    </span>
  );
}
