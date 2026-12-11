import { AlertTriangle, CheckCircle2, Flame, Gauge, Siren } from 'lucide-react';
import type { Severity } from './types';

/** Status colours (light mode) — always paired with an icon and a label, never colour alone. */
export const SEVERITY: Record<Severity, { label: string; color: string; soft: string; text: string; Icon: typeof CheckCircle2 }> = {
  NORMAL: { label: 'Normal', color: '#10b981', soft: '#ecfdf5', text: '#047857', Icon: CheckCircle2 },
  GRADUAL_LEAK: { label: 'Gradual leak', color: '#f59e0b', soft: '#fffbeb', text: '#b45309', Icon: AlertTriangle },
  CRITICAL_LEAK: { label: 'Critical leak', color: '#e11d48', soft: '#fff1f2', text: '#be123c', Icon: Siren },
  SUDDEN_BURST: { label: 'Sudden burst', color: '#dc2626', soft: '#fef2f2', text: '#b91c1c', Icon: Flame },
  SENSOR_FAULT: { label: 'Sensor fault', color: '#8b5cf6', soft: '#f5f3ff', text: '#6d28d9', Icon: Gauge },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = SEVERITY[severity];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ color: s.text, backgroundColor: s.soft, boxShadow: `inset 0 0 0 1px ${s.color}55` }}
    >
      <s.Icon size={12} aria-hidden />
      {s.label}
    </span>
  );
}

export const fmt = (n: number, d = 0) => n.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
