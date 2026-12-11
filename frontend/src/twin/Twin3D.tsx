import { Html, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { SEVERITY } from '../severity';
import type { SegmentEval } from '../types';
import {
  BLOCKS,
  crewProgress,
  DEPOT,
  DEPOT_ROAD,
  digFraction,
  digPoint,
  labelAt,
  LEAKING,
  PIPES,
  pointAt,
  polyLength,
  RESERVOIR,
  truckRoute,
  valvePoint,
  ZONE_TINT,
  type Crew,
  type Pt,
} from './geometry';
import type { TwinViewProps } from './Twin2D';

/** 2D world units → 3D metres-ish. */
const S = 1 / 8;
const to3 = (x: number, y: number, h = 0) => new THREE.Vector3((x - 380) * S, h, (y - 210) * S);
const PIPE_Y = -0.42;
const ROAD_Y = 0;
const HOME_CAM = new THREE.Vector3(0, 40, 41);
const HOME_TARGET = new THREE.Vector3(0, 0, 4);

export default function Twin3D(props: TwinViewProps) {
  const live = useRef(props);
  live.current = props;
  return (
    <div className="relative w-full overflow-hidden rounded-xl bg-[#050b16]" style={{ aspectRatio: '760 / 330' }}>
      <Canvas camera={{ position: HOME_CAM.toArray(), fov: 42, near: 0.5, far: 400 }} dpr={[1, 2]}>
        <color attach="background" args={['#050b16']} />
        <fog attach="fog" args={['#050b16', 70, 150]} />
        <ambientLight intensity={0.35} />
        <hemisphereLight args={['#93c5fd', '#0b1220', 0.55]} />
        <directionalLight position={[30, 60, 20]} intensity={0.9} />
        <Ground />
        <Roads />
        <Buildings segments={props.segments} />
        <Reservoir />
        <Depot />
        {Object.keys(PIPES).map((id) => (
          <Pipe key={id} id={id} live={live} />
        ))}
        <LeakEffects live={live} />
        <Valves live={live} />
        <Labels segments={props.segments} />
        <Trucks live={live} />
        <CameraRig live={live} />
      </Canvas>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-slate-900/80 px-2 py-1 text-[11px] text-slate-400">
        Drag to orbit · scroll to zoom · click a pipe or valve
      </div>
    </div>
  );
}

type LiveRef = React.MutableRefObject<TwinViewProps>;

/* ------------------------------------------------------------------ scenery */

function Ground() {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, -1.2, 0]}>
      <planeGeometry args={[220, 140]} />
      <meshStandardMaterial color="#0a1222" roughness={1} />
    </mesh>
  );
}

function roadSegments(): { pos: THREE.Vector3; len: number; rot: number }[] {
  const out: { pos: THREE.Vector3; len: number; rot: number }[] = [];
  for (const pts of [...Object.values(PIPES), DEPOT_ROAD]) {
    for (let i = 1; i < pts.length; i++) {
      const a = to3(...pts[i - 1]);
      const b = to3(...pts[i]);
      out.push({ pos: a.clone().add(b).multiplyScalar(0.5), len: a.distanceTo(b) + 2.9, rot: -Math.atan2(b.z - a.z, b.x - a.x) });
    }
  }
  return out;
}

function Roads() {
  const segs = useMemo(roadSegments, []);
  return (
    <group>
      {segs.map((s, i) => (
        <group key={i} position={[s.pos.x, ROAD_Y, s.pos.z]} rotation-y={s.rot}>
          {/* translucent asphalt so the mains below stay visible (x-ray street) */}
          <mesh position-y={-0.06}>
            <boxGeometry args={[s.len, 0.12, 2.9]} />
            <meshStandardMaterial color="#1b2537" transparent opacity={0.55} roughness={0.9} />
          </mesh>
          <mesh position-y={0.01}>
            <boxGeometry args={[s.len - 2.9, 0.02, 0.07]} />
            <meshBasicMaterial color="#475569" />
          </mesh>
          {/* trench walls */}
          <mesh position={[0, -0.7, 0]}>
            <boxGeometry args={[s.len, 1.1, 2.9]} />
            <meshStandardMaterial color="#0f1a2d" transparent opacity={0.35} side={THREE.BackSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Buildings({ segments }: { segments: SegmentEval[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const zoneOf = useMemo(() => new Map(segments.map((s) => [s.id, s.zone])), [segments]);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    BLOCKS.forEach((b, i) => {
      const h = 0.5 + b.height * 0.38;
      const p = to3(b.x + b.w / 2, b.y + b.h / 2);
      m.compose(new THREE.Vector3(p.x, -1.2 + h / 2, p.z), new THREE.Quaternion(), new THREE.Vector3(b.w * S * 0.92, h, b.h * S * 0.92));
      mesh.setMatrixAt(i, m);
      c.set(ZONE_TINT[zoneOf.get(b.pipe) ?? 'Zone A']).lerp(new THREE.Color('#0d1526'), 0.84 - b.height * 0.012);
      mesh.setColorAt(i, c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [zoneOf]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, BLOCKS.length]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.85} metalness={0.1} emissive="#0b1730" emissiveIntensity={0.25} />
    </instancedMesh>
  );
}

function Reservoir() {
  const water = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (water.current) water.current.position.y = 0.9 + Math.sin(clock.elapsedTime * 1.2) * 0.08;
  });
  const p = to3(...RESERVOIR);
  return (
    <group position={[p.x, -1.2, p.z]}>
      <mesh position-y={1.6}>
        <cylinderGeometry args={[4, 4, 3.2, 40, 1, true]} />
        <meshStandardMaterial color="#38bdf8" transparent opacity={0.22} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={water} position-y={0.9}>
        <cylinderGeometry args={[3.9, 3.9, 1.8, 40]} />
        <meshStandardMaterial color="#0284c7" emissive="#0369a1" emissiveIntensity={0.5} transparent opacity={0.85} />
      </mesh>
      <Html position={[0, 4.4, 0]} center style={{ pointerEvents: 'none' }}>
        <div className="rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] tracking-widest text-sky-300">RESERVOIR</div>
      </Html>
    </group>
  );
}

function Depot() {
  const p = to3(DEPOT[0], DEPOT[1] + 12);
  return (
    <group position={[p.x, -0.05, p.z]}>
      <mesh>
        <boxGeometry args={[7.5, 0.1, 4]} />
        <meshStandardMaterial color="#292524" />
      </mesh>
      {[-2.2, 0, 2.2].map((x) => (
        <TruckModel key={x} position={[x, 0.05, 0.4]} rotationY={Math.PI / 2} beacon={false} />
      ))}
      <Html position={[0, 1.6, 2.4]} center style={{ pointerEvents: 'none' }}>
        <div className="rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] tracking-widest text-amber-300">CREW YARD</div>
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ pipes + flow */

function curveFor(pts: Pt[], y: number) {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(to3(...pts[i - 1], y), to3(...pts[i], y)));
  return path;
}

function Pipe({ id, live }: { id: string; live: LiveRef }) {
  const pts = PIPES[id];
  const geom = useMemo(() => new THREE.TubeGeometry(curveFor(pts, PIPE_Y) as unknown as THREE.Curve<THREE.Vector3>, 80, 0.34, 12, false), [pts]);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const flow = useRef<THREE.InstancedMesh>(null);
  const len = polyLength(pts);
  const n = Math.floor(len / 9);
  const flowT = useRef(0);
  const tmp = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }, dt) => {
    const p = live.current;
    const s = p.segments.find((x) => x.id === id);
    if (!s || !mat.current) return;
    const color = new THREE.Color(s.isolated ? '#475569' : SEVERITY[s.severity].color);
    mat.current.color.copy(color);
    mat.current.emissive.copy(color);
    const pulse = s.severity === 'SUDDEN_BURST' && !s.isolated ? 0.6 + 0.6 * Math.abs(Math.sin(clock.elapsedTime * 4)) : 0.55;
    mat.current.emissiveIntensity = s.isolated ? 0.05 : pulse * 1.4;
    mat.current.opacity = s.isolated ? 0.45 : 0.95;

    if (p.playing) flowT.current += Math.min(0.05, dt) * (1 + Math.log10(Math.max(1, p.speed)) * 0.9);
    const mesh = flow.current;
    if (!mesh) return;
    const ff = s.smoothed ? Math.max(0.4, Math.min(1.8, s.smoothed.flow_out / s.baseline_flow)) : 1;
    const v = (38 * ff) / len;
    const leak = LEAKING.has(s.severity);
    const dig = leak ? digFraction(s) : 2;
    const keep = 1 - Math.min(0.8, s.features.flowMismatchPct * 2.4);
    for (let i = 0; i < n; i++) {
      const t = (i / n + flowT.current * v) % 1;
      const hidden = s.isolated || (t > dig && ((i * 9301 + 49297) % 233) / 233 > keep);
      const pt = pointAt(pts, t);
      const v3 = to3(pt.x, pt.y, PIPE_Y);
      tmp.position.copy(v3);
      tmp.scale.setScalar(hidden ? 0 : 1);
      tmp.updateMatrix();
      mesh.setMatrixAt(i, tmp.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <mesh
        geometry={geom}
        onClick={(e) => {
          e.stopPropagation();
          live.current.onSelect(id);
        }}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <meshStandardMaterial ref={mat} transparent roughness={0.35} metalness={0.4} />
      </mesh>
      <SelectedHalo id={id} live={live} pts={pts} />
      <instancedMesh ref={flow} args={[undefined, undefined, n]}>
        <sphereGeometry args={[0.16, 8, 8]} />
        <meshBasicMaterial color="#e0f2fe" />
      </instancedMesh>
    </group>
  );
}

function SelectedHalo({ id, live, pts }: { id: string; live: LiveRef; pts: Pt[] }) {
  const ref = useRef<THREE.Mesh>(null);
  const geom = useMemo(() => new THREE.TubeGeometry(curveFor(pts, PIPE_Y) as unknown as THREE.Curve<THREE.Vector3>, 80, 0.62, 12, false), [pts]);
  useFrame(() => {
    if (ref.current) ref.current.visible = live.current.selectedId === id;
  });
  return (
    <mesh ref={ref} geometry={geom}>
      <meshBasicMaterial color="#f8fafc" transparent opacity={0.22} side={THREE.BackSide} depthWrite={false} />
    </mesh>
  );
}

/* ------------------------------------------------------------------ leaks */

const FOUNTAIN_N = 420;

function LeakEffects({ live }: { live: LiveRef }) {
  const ids = Object.keys(PIPES);
  return (
    <group>
      {ids.map((id) => (
        <LeakAt key={id} id={id} live={live} />
      ))}
    </group>
  );
}

function LeakAt({ id, live }: { id: string; live: LiveRef }) {
  const group = useRef<THREE.Group>(null);
  const points = useRef<THREE.Points>(null);
  const puddle = useRef<THREE.Mesh>(null);
  const ripple = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  const seeds = useMemo(() => Array.from({ length: FOUNTAIN_N }, () => ({ a: Math.random() * Math.PI * 2, s: Math.random(), o: Math.random(), u: Math.random() })), []);
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FOUNTAIN_N * 3), 3));
    return g;
  }, []);
  const tAcc = useRef(0);
  const puddleR = useRef(0);

  useFrame(({ clock }, dt) => {
    const p = live.current;
    const s = p.segments.find((x) => x.id === id);
    const g = group.current;
    if (!g || !s) return;
    const leaking = LEAKING.has(s.severity) && s.estimatedLossLph > 0;
    g.visible = leaking;
    if (!leaking) {
      puddleR.current = 0;
      return;
    }
    const at = digPoint(s);
    const pos = to3(at.x, at.y);
    g.position.set(pos.x, 0, pos.z);
    const burst = s.severity === 'SUDDEN_BURST';
    const active = !s.isolated;
    tAcc.current += Math.min(0.05, dt) * (p.playing ? 1 : 0.35);

    // Fountain: ballistic droplets, looping with per-particle phase.
    const arr = (geom.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const power = burst ? 11 : s.severity === 'CRITICAL_LEAK' ? 5 : 3;
    const spread = burst ? 1.6 : 1.1;
    const life = burst ? 1.9 : 1.1;
    const shown = active ? (burst ? FOUNTAIN_N : s.severity === 'CRITICAL_LEAK' ? 200 : 110) : 0;
    for (let i = 0; i < FOUNTAIN_N; i++) {
      const k = seeds[i];
      if (i >= shown) {
        arr[i * 3 + 1] = -50;
        continue;
      }
      const t = ((tAcc.current + k.o * life) % life) * (0.8 + k.u * 0.4);
      const vy = power * (0.7 + k.s * 0.5);
      const vr = spread * (0.3 + k.s);
      arr[i * 3] = Math.cos(k.a) * vr * t;
      arr[i * 3 + 1] = Math.max(0.02, vy * t - 0.5 * 9.8 * t * t);
      arr[i * 3 + 2] = Math.sin(k.a) * vr * t;
    }
    (geom.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    if (points.current) points.current.visible = active;

    // Puddle grows smoothly towards a size set by the water lost.
    const target = Math.max(0.6, Math.min(2.2, (Math.sqrt(s.estimatedLossLph) / 9) * S * 0.55));
    puddleR.current += (target - puddleR.current) * Math.min(1, dt * 0.8);
    puddle.current?.scale.setScalar(puddleR.current);
    if (ripple.current) {
      const ph = (clock.elapsedTime * 0.6) % 1;
      ripple.current.scale.setScalar(puddleR.current * (0.3 + ph * 0.8));
      (ripple.current.material as THREE.MeshBasicMaterial).opacity = active ? 0.5 * (1 - ph) : 0;
    }
    if (ring.current) {
      ring.current.visible = burst && active;
      const ph = (clock.elapsedTime * 0.8) % 1;
      ring.current.scale.setScalar(1 + ph * 4);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - ph);
    }
    if (light.current) light.current.intensity = burst && active ? 6 + Math.sin(clock.elapsedTime * 9) * 2.5 : 0;
  });

  return (
    <group ref={group} visible={false}>
      <points ref={points} geometry={geom}>
        <pointsMaterial color="#bae6fd" size={0.32} transparent opacity={0.9} depthWrite={false} />
      </points>
      <mesh ref={puddle} rotation-x={-Math.PI / 2} position-y={0.04}>
        <circleGeometry args={[1, 40]} />
        <meshStandardMaterial color="#0ea5e9" emissive="#0369a1" emissiveIntensity={0.35} transparent opacity={0.55} roughness={0.05} metalness={0.3} />
      </mesh>
      <mesh ref={ripple} rotation-x={-Math.PI / 2} position-y={0.06}>
        <ringGeometry args={[0.92, 1, 40]} />
        <meshBasicMaterial color="#bae6fd" transparent opacity={0.4} />
      </mesh>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.08}>
        <ringGeometry args={[0.9, 1.05, 40]} />
        <meshBasicMaterial color="#ef4444" transparent opacity={0.6} />
      </mesh>
      <pointLight ref={light} color="#ef4444" distance={14} position-y={2} />
    </group>
  );
}

/* ------------------------------------------------------------------ valves, labels */

function Valves({ live }: { live: LiveRef }) {
  return (
    <group>
      {Object.keys(PIPES).map((id) => (
        <Valve key={id} id={id} live={live} />
      ))}
    </group>
  );
}

function Valve({ id, live }: { id: string; live: LiveRef }) {
  const v = valvePoint(id);
  const p = to3(v.x, v.y);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const wheel = useRef<THREE.Mesh>(null);
  const label = useRef<HTMLDivElement>(null);
  useFrame((_, dt) => {
    const s = live.current.segments.find((x) => x.id === id);
    if (!s || !mat.current) return;
    const open = s.valveOpen;
    mat.current.color.set(open ? '#94a3b8' : '#dc2626');
    mat.current.emissive.set(open ? '#000000' : '#7f1d1d');
    if (wheel.current) wheel.current.rotation.z += open ? dt * 0.6 : 0; // open valves slowly turn
    if (label.current) {
      label.current.textContent = `${s.upstream_valve}${open ? '' : ' CLOSED'}`;
      label.current.style.color = open ? '#cbd5e1' : '#fca5a5';
      label.current.style.borderColor = open ? '#475569' : '#ef4444';
    }
  });
  return (
    <group
      position={[p.x, 0, p.z]}
      onClick={(e) => {
        e.stopPropagation();
        live.current.onToggleValve(id);
      }}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    >
      <mesh position-y={0.45}>
        <cylinderGeometry args={[0.18, 0.18, 0.9, 10]} />
        <meshStandardMaterial ref={mat} roughness={0.4} metalness={0.5} />
      </mesh>
      <mesh ref={wheel} position-y={0.95} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.45, 0.09, 8, 20]} />
        <meshStandardMaterial color="#e2e8f0" metalness={0.6} roughness={0.3} />
      </mesh>
      {/* generous invisible click target */}
      <mesh position-y={0.6} visible={false}>
        <sphereGeometry args={[1.1, 8, 8]} />
      </mesh>
      <Html position={[0, 1.9, 0]} center style={{ pointerEvents: 'none' }}>
        <div ref={label} className="whitespace-nowrap rounded border bg-slate-900/85 px-1 text-[10px] font-bold" />
      </Html>
    </group>
  );
}

function Labels({ segments }: { segments: SegmentEval[] }) {
  return (
    <group>
      {segments.map((s) => {
        const [lx, ly] = labelAt(PIPES[s.id]);
        const p = to3(lx, ly, 3);
        const sev = SEVERITY[s.severity];
        return (
          <Html key={s.id} position={p} center style={{ pointerEvents: 'none' }}>
            <div className="flex items-center gap-1 whitespace-nowrap rounded-full border bg-slate-900/90 px-2 py-0.5 text-[12px] font-bold text-slate-100" style={{ borderColor: sev.color, opacity: s.isolated ? 0.55 : 1 }}>
              <sev.Icon size={12} style={{ color: sev.color }} />
              {s.id} · {s.leakScore}
              <span className="font-normal text-slate-400">{s.smoothed ? `${s.smoothed.pressure.toFixed(2)} bar` : ''}</span>
            </div>
          </Html>
        );
      })}
    </group>
  );
}

/* ------------------------------------------------------------------ trucks */

function TruckModel({ position, rotationY, beacon }: { position: [number, number, number]; rotationY: number; beacon: boolean }) {
  const light = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (light.current) {
      const on = beacon && Math.floor(clock.elapsedTime * 4) % 2 === 0;
      light.current.emissiveIntensity = on ? 3 : 0.2;
    }
  });
  return (
    <group position={position} rotation-y={rotationY}>
      <mesh position={[-0.35, 0.45, 0]}>
        <boxGeometry args={[1.5, 0.75, 0.9]} />
        <meshStandardMaterial color="#f97316" roughness={0.5} />
      </mesh>
      <mesh position={[0.65, 0.38, 0]}>
        <boxGeometry args={[0.6, 0.62, 0.88]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.4} />
      </mesh>
      <mesh position={[0.62, 0.92, 0]}>
        <boxGeometry args={[0.22, 0.12, 0.6]} />
        <meshStandardMaterial ref={light} color="#ef4444" emissive="#ef4444" emissiveIntensity={0.2} />
      </mesh>
      {[-0.7, 0.55].map((x) =>
        [-0.42, 0.42].map((z) => (
          <mesh key={`${x}${z}`} position={[x, 0.16, z]} rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.17, 0.17, 0.1, 12]} />
            <meshStandardMaterial color="#111827" />
          </mesh>
        )),
      )}
    </group>
  );
}

function Trucks({ live }: { live: LiveRef }) {
  const crews = live.current.crews;
  return (
    <group>
      {crews.map((c) => (
        <MovingTruck key={c.id} crew={c} live={live} />
      ))}
    </group>
  );
}

function MovingTruck({ crew, live }: { crew: Crew; live: LiveRef }) {
  const g = useRef<THREE.Group>(null);
  const label = useRef<HTMLDivElement>(null);
  const beam = useRef<THREE.SpotLight>(null);
  useFrame(() => {
    const p = live.current;
    const s = p.segments.find((x) => x.id === crew.id);
    const c = p.crews.find((x) => x.id === crew.id) ?? crew;
    if (!s || !g.current) return;
    const prog = crewProgress(c, performance.now());
    let x: number;
    let y: number;
    let angle: number;
    if (prog >= 1) {
      const dp = digPoint(s);
      x = dp.x - Math.sin(dp.angle) * 14;
      y = dp.y + Math.cos(dp.angle) * 14;
      angle = dp.angle;
    } else {
      const pt = pointAt(truckRoute(s), prog);
      ({ x, y, angle } = pt);
    }
    const v = to3(x, y, 0.02);
    g.current.position.copy(v);
    g.current.rotation.y = -angle;
    if (label.current) label.current.textContent = prog >= 1 ? `🔧 Repairing ${Math.round(c.repair * 100)}%` : `🚚 En route to ${s.id}`;
    if (beam.current) beam.current.intensity = prog >= 1 ? 0 : 8;
  });
  return (
    <group ref={g}>
      <TruckModel position={[0, 0, 0]} rotationY={0} beacon />
      <spotLight ref={beam} position={[1, 0.6, 0]} angle={0.5} penumbra={0.6} distance={10} color="#fef9c3" target-position={[6, 0, 0]} />
      <Html position={[0, 2.2, 0]} center style={{ pointerEvents: 'none' }}>
        <div ref={label} className="whitespace-nowrap rounded bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-bold text-slate-900" />
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ camera */

function CameraRig({ live }: { live: LiveRef }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const mode = useRef<'idle' | 'focus' | 'home'>('idle');
  const lastFocus = useRef<string | null>(null);

  useFrame((_, dt) => {
    const p = live.current;
    const ctl = controls.current;
    if (!ctl) return;
    if (p.focusId !== lastFocus.current) {
      mode.current = p.focusId ? 'focus' : 'home';
      lastFocus.current = p.focusId;
    }
    let target: THREE.Vector3 | null = null;
    let cam: THREE.Vector3 | null = null;
    if (mode.current === 'focus' && p.focusId) {
      const s = p.segments.find((x) => x.id === p.focusId);
      if (s) {
        const at = LEAKING.has(s.severity) ? digPoint(s) : pointAt(PIPES[s.id], 0.5);
        target = to3(at.x, at.y);
        cam = target.clone().add(new THREE.Vector3(2, 24, 20));
      }
    } else if (mode.current === 'home') {
      target = HOME_TARGET;
      cam = HOME_CAM;
    }
    if (target && cam) {
      const k = 1 - Math.exp(-Math.min(0.05, dt) * 2.4);
      ctl.target.lerp(target, k);
      camera.position.lerp(cam, k);
      ctl.update();
      if (mode.current === 'home' && camera.position.distanceTo(cam) < 0.3) mode.current = 'idle';
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={HOME_TARGET}
      enableDamping
      maxPolarAngle={Math.PI / 2.15}
      minDistance={8}
      maxDistance={110}
      onStart={() => {
        if (mode.current === 'home') mode.current = 'idle';
      }}
    />
  );
}
