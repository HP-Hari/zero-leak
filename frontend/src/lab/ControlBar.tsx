import { Gauge, Hammer, MousePointerClick, Save, StepForward } from 'lucide-react';
import type { PipeParams } from '../../../shared/physics.ts';

interface Props {
  params: PipeParams;
  playing: boolean;
  onChange: (patch: Partial<PipeParams>) => void;
  onStep: () => void;
  onSave: () => void;
  onRepair: () => void;
  savedCount: number;
}

function Slider({ label, value, display, min, max, step, onChange }: { label: string; value: number; display: string; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="flex min-w-[150px] flex-1 flex-col gap-1">
      <span className="flex items-baseline justify-between text-[11px] font-medium text-slate-500">
        {label} <span className="font-semibold text-slate-900 tabular-nums">{display}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export default function ControlBar({ params: p, playing, onChange, onStep, onSave, onRepair, savedCount }: Props) {
  return (
    <div className="card flex flex-wrap items-end gap-x-6 gap-y-2 px-4 py-2.5">
      <Slider label="Pipe length" value={p.length} display={`${p.length} m`} min={200} max={1000} step={10} onChange={(v) => onChange({ length: v })} />
      <Slider label="Pump pressure" value={p.inletPressure} display={`${p.inletPressure.toFixed(1)} bar`} min={2} max={8} step={0.1} onChange={(v) => onChange({ inletPressure: v })} />
      <Slider label="Breach size" value={p.breachSize} display={`${Math.round(p.breachSize * 100)}%`} min={0} max={1} step={0.01} onChange={(v) => onChange({ breachSize: v })} />
      <Slider label="Breach position" value={p.breachPos} display={`${Math.round(p.breachPos)} m`} min={0} max={p.length} step={1} onChange={(v) => onChange({ breachPos: v })} />
      <Slider label="Sensor noise" value={p.noise} display={`${p.noise.toFixed(1)}×`} min={0} max={3} step={0.1} onChange={(v) => onChange({ noise: v })} />
      <button
        onClick={() => onChange({ drift: p.drift > 0 ? 0 : 0.22 })}
        aria-pressed={p.drift > 0}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ring-1 transition ${p.drift > 0 ? 'bg-amber-50 text-amber-800 ring-amber-300' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}
      >
        <Gauge size={14} /> {p.drift > 0 ? 'Sensor drift ON (−22%)' : 'Make pressure sensor drift'}
      </button>
      <div className="flex items-center gap-2">
        <button
          onClick={onRepair}
          disabled={p.breachSize === 0 && p.drift === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
          title="Seal the breach and recalibrate the sensor on this segment only"
        >
          <Hammer size={14} /> Repair segment
        </button>
        {!playing && (
          <button onClick={onStep} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" title="Advance one 250 ms sample">
            <StepForward size={14} /> Step
          </button>
        )}
        <button onClick={onSave} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" title="Save this run to the server">
          <Save size={14} /> Save run{savedCount ? ` (${savedCount})` : ''}
        </button>
      </div>
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
        <MousePointerClick size={13} /> Click the pipe to place the breach
      </span>
    </div>
  );
}
