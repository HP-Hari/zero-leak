import { AlertTriangle, CheckCircle2, Flame, Gauge, Siren } from 'lucide-react';
import type { Severity } from './types';

/** Status palette (reserved colours) — always paired with an icon and a label. */
export const SEVERITY: Record<Severity, { label: string; color: string; Icon: typeof CheckCircle2 }> = {
  NORMAL: { label: 'Normal', color: '#0aac23', Icon: CheckCircle2 },
  GRADUAL_LEAK: { label: 'Gradual leak', color: '#fbb315', Icon: AlertTriangle },
  CRITICAL_LEAK: { label: 'Critical leak', color: '#f18a59', Icon: Siren },
  SUDDEN_BURST: { label: 'Sudden burst', color: '#dc3c3d', Icon: Flame },
  SENSOR_FAULT: { label: 'Sensor fault', color: '#94a3b8', Icon: Gauge },
};

export function SeverityPill({ severity }: { severity: Severity }) {
  const s = SEVERITY[severity];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{ color: s.color, backgroundColor: `${s.color}1f`, border: `1px solid ${s.color}55` }}
    >
      <s.Icon size={12} aria-hidden />
      {s.label}
    </span>
  );
}

export const fmt = (n: number, d = 0) => n.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
