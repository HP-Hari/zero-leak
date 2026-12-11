import { ShieldOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { fmt } from '../severity';
import type { Isolation } from '../types';

export default function ValveIsolationDrawer({ segmentId, version }: { segmentId: string; version: number }) {
  const [data, setData] = useState<Isolation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.isolation(segmentId).then(setData).catch((e) => setError(e.message));
  }, [segmentId, version]);

  if (error) return <div className="text-xs text-red-300">{error}</div>;
  if (!data) return <div className="text-xs text-slate-400">Loading isolation plan…</div>;

  return (
    <div className="mt-2 rounded-lg border border-slate-600 bg-slate-900/60 p-3 text-xs">
      <div className="flex items-center gap-2 font-semibold text-slate-100">
        <ShieldOff size={14} className="text-sky-300" /> Close valve <span className="text-sky-300">{data.valveToClose}</span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
        <dt className="text-slate-400">Water saved</dt>
        <dd className="text-right font-medium text-slate-100">{fmt(data.waterSavedLitresPerDay)} L/day</dd>
        <dt className="text-slate-400">NRW avoided</dt>
        <dd className="text-right font-medium text-slate-100">₹{fmt(data.nrwSavedInrPerDay)}/day</dd>
        <dt className="text-slate-400">Supply interrupted</dt>
        <dd className="text-right font-medium text-slate-100">{fmt(data.interruptedSupplyLps, 1)} L/s</dd>
      </dl>
      <div className="mt-2">
        <div className="text-slate-400">Shut off (blast radius)</div>
        <div className="mt-1 flex flex-wrap gap-1">
          {data.affectedSegments.map((s) => (
            <span key={s.id} className="rounded bg-red-500/15 px-1.5 py-0.5 text-red-200">
              {s.id} {s.name}
            </span>
          ))}
        </div>
        <div className="mt-2 text-slate-400">Still supplied</div>
        <div className="mt-1 flex flex-wrap gap-1">
          {data.stillActiveSegments.map((s) => (
            <span key={s.id} className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-200">
              {s.id} {s.name}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
