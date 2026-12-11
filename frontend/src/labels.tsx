import { AlertTriangle, CheckCircle2, Flame, Gauge, Siren } from 'lucide-react';

export const LABEL_STYLE: Record<string, { text: string; color: string; bg: string; ring: string; Icon: typeof Flame }> = {
  NORMAL: { text: 'Normal', color: '#047857', bg: '#ecfdf5', ring: '#a7f3d0', Icon: CheckCircle2 },
  GRADUAL_LEAK: { text: 'Gradual leak', color: '#b45309', bg: '#fffbeb', ring: '#fde68a', Icon: AlertTriangle },
  CRITICAL_LEAK: { text: 'Critical leak', color: '#be123c', bg: '#fff1f2', ring: '#fecdd3', Icon: Siren },
  SUDDEN_BURST: { text: 'Sudden burst', color: '#b91c1c', bg: '#fef2f2', ring: '#fecaca', Icon: Flame },
  SENSOR_FAULT: { text: 'Sensor fault', color: '#6d28d9', bg: '#f5f3ff', ring: '#ddd6fe', Icon: Gauge },
};

export const CHIP_TONE: Record<string, string> = {
  bad: 'bg-red-50 text-red-700 ring-red-200',
  warn: 'bg-amber-50 text-amber-800 ring-amber-200',
  info: 'bg-violet-50 text-violet-700 ring-violet-200',
};

export const BAR_COLOR: Record<string, string> = {
  NORMAL: '#10b981',
  GRADUAL_LEAK: '#f59e0b',
  SUDDEN_BURST: '#dc2626',
  SENSOR_FAULT: '#8b5cf6',
  CRITICAL_LEAK: '#e11d48',
};

export function LabelBadge({ label, size = 'sm' }: { label: string; size?: 'sm' | 'lg' }) {
  const s = LABEL_STYLE[label] ?? LABEL_STYLE.NORMAL;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-bold ring-1 ${size === 'lg' ? 'px-3.5 py-1.5 text-base' : 'px-2.5 py-0.5 text-xs'}`}
      style={{ color: s.color, background: s.bg, ['--tw-ring-color' as string]: s.ring }}
    >
      <s.Icon size={size === 'lg' ? 18 : 13} />
      {s.text}
    </span>
  );
}
