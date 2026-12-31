import { Environment, Lightformer, Line, MapControls, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { ReactNode, RefObject } from "react";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { t } from "../i18n";
import type { Point } from "../lib/types";
import type { City } from "./geo";
import { loadCity, toXZ } from "./geo";

/** Names float over the scene as ordinary text, so they stay sharp and readable at any distance. */
export interface Tag { id: string; at: () => { x: number; z: number }; high: number; node: ReactNode; front?: boolean }
const Layer = createContext<RefObject<HTMLDivElement | null> | null>(null);

export function Tags({ tags }: { tags: Tag[] }) {
  const layer = useContext(Layer), v = useMemo(() => new THREE.Vector3(), []);
  const list = useRef(tags);
  list.current = tags;
  useFrame(({ camera, size }) => {
    const box = layer?.current;
    if (!box) return;
    for (const tag of list.current) {
      const el = box.querySelector<HTMLElement>(`[data-tag="${tag.id}"]`);
      if (!el) continue;
      const p = tag.at();
      v.set(p.x, tag.high, p.z).project(camera);
      const seen = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
      el.style.opacity = seen ? "1" : "0";
      el.style.transform = `translate(-50%,-100%) translate(${((v.x + 1) / 2 * size.width).toFixed(1)}px,${((1 - v.y) / 2 * size.height).toFixed(1)}px)`;
    }
  });
  return null;
}

/** A road route lying on the leaf. The part being driven now flows towards its end. */
export function Route({ points, now, faint, color = "#e6fb8a" }: { points: Point[]; now: boolean; faint?: boolean; color?: string }) {
  const line = useRef<{ material: { dashOffset: number } }>(null);
  const path = useMemo(() => points.map((p): [number, number, number] => { const [x, z] = toXZ(p); return [x, .42, z]; }), [points]);
  const under = useMemo(() => path.map(([x, , z]): [number, number, number] => [x, .3, z]), [path]);
  useFrame((_, delta) => { if (now && line.current) line.current.material.dashOffset -= delta * 5; });
  return (
    <group>
      <Line points={under} color={now ? "#0b3322" : "#fff3c4"} lineWidth={now ? 1.7 : .95} worldUnits transparent opacity={faint ? .1 : now ? .85 : .6} depthWrite={false} />
      {now && <Line points={path} color={color} lineWidth={1.1} worldUnits transparent opacity={faint ? .2 : 1} depthWrite={false} />}
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <Line ref={line as any} points={path.map(([x, y, z]): [number, number, number] => [x, y + .03, z])} color={now ? "#fff6d2" : "#ffe9a3"} lineWidth={now ? .5 : .55} worldUnits dashed dashSize={now ? 1.1 : .8} gapSize={now ? 2.2 : 1} transparent opacity={faint ? .12 : .95} depthWrite={false} />
    </group>
  );
}

/** A raised arc, for a plan that is only being considered. */
export function Arc({ from, to, color = "#ffffff", lift = 10 }: { from: { x: number; z: number }; to: { x: number; z: number }; color?: string; lift?: number }) {
  const line = useRef<{ material: { dashOffset: number } }>(null);
  const points = useMemo(() => new THREE.QuadraticBezierCurve3(new THREE.Vector3(from.x, 1, from.z), new THREE.Vector3((from.x + to.x) / 2, lift, (from.z + to.z) / 2), new THREE.Vector3(to.x, 1.4, to.z)).getPoints(32), [from.x, from.z, to.x, to.z, lift]);
  useFrame((_, delta) => { if (line.current) line.current.material.dashOffset -= delta * 6; });
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  return <Line ref={line as any} points={points} color={color} lineWidth={1.25} worldUnits dashed dashSize={2.2} gapSize={1} />;
}

export interface Shot { x: number; z: number; reach: number; pitch?: number; turn?: number }

/** Eases the camera to a shot until the person takes over; then leaves it alone. */
function Rig({ shot, free, sway }: { shot: Shot; free: boolean; sway: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera, size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void; addEventListener: (n: string, f: () => void) => void; removeEventListener: (n: string, f: () => void) => void } | null;
  const calm = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const moving = useRef(true), first = useRef(true), aim = useRef(new THREE.Vector3()), want = useMemo(() => new THREE.Vector3(), []), look = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => { moving.current = true; }, [shot.x, shot.z, shot.reach, shot.pitch, shot.turn, size.width, size.height]);
  useEffect(() => {
    if (!controls) return;
    const stop = () => { moving.current = false; };
    controls.addEventListener("start", stop);
    return () => controls.removeEventListener("start", stop);
  }, [controls]);
  useFrame(({ pointer }, delta) => {
    if (!moving.current && !sway) return;
    const tan = Math.tan((camera.fov * Math.PI) / 360), aspect = size.width / Math.max(size.height, 1);
    const dist = Math.max(shot.reach / tan / 1.18, shot.reach * 1.06 / (tan * aspect));
    const pitch = shot.pitch ?? .92, turn = (shot.turn ?? 0) + (sway ? pointer.x * .09 : 0), tilt = pitch - (sway ? pointer.y * .05 : 0);
    look.set(shot.x, 0, shot.z);
    want.set(shot.x + Math.sin(turn) * Math.cos(tilt) * dist, Math.sin(tilt) * dist, shot.z + Math.cos(turn) * Math.cos(tilt) * dist);
    const k = first.current || calm ? 1 : 1 - Math.exp(-Math.min(delta, .1) * 2.6);
    if (first.current) aim.current.copy(look);
    first.current = false;
    if (controls && free) aim.current.copy(controls.target);
    aim.current.lerp(look, k);
    camera.position.lerp(want, k);
    if (controls && free) { controls.target.copy(aim.current); controls.update(); } else camera.lookAt(aim.current);
    if (!sway && camera.position.distanceTo(want) < .05) moving.current = false;
  });
  return null;
}

/** Prepares every material in the background first, so the page never freezes on the opening frame. */
function Ready({ then }: { then: () => void }) {
  const { gl, scene, camera, setFrameloop } = useThree(), go = useRef(then);
  go.current = then;
  useEffect(() => {
    let left = false;
    const start = () => { if (!left) { setFrameloop("always"); go.current(); } };
    gl.compileAsync(scene, camera).then(start, start);
    return () => { left = true; };
  }, [gl, scene, camera, setFrameloop]);
  return null;
}

export function Stage({ shot, free = false, sway = false, tags, label, children, onMiss, className = "", paused = false }: {
  shot: Shot; free?: boolean; sway?: boolean; tags: Tag[]; label: string; children: (city: City, detail: "high" | "low") => ReactNode; onMiss?: () => void; className?: string; paused?: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [city, setCity] = useState<City | null>(null);
  const [ready, setReady] = useState(false), [slow, setSlow] = useState(false);
  const detail = useMemo(() => (matchMedia("(max-width: 700px), (pointer: coarse)").matches ? "low" : "high"), []);
  useEffect(() => { loadCity().then(setCity).catch(() => undefined); }, []);
  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      {city && (
        <Canvas shadows="percentage" dpr={slow ? 1 : [1, detail === "high" ? 1.75 : 1.5]} camera={{ fov: 32, near: 5, far: 700, position: [0, 120, 90] }} frameloop={!ready ? "never" : paused ? "demand" : "always"}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.02 }} onPointerMissed={onMiss} role="img" aria-label={label}
          style={{ opacity: ready ? 1 : 0, transition: "opacity .7s", touchAction: free ? "none" : "pan-y" }}>
          <Layer.Provider value={layer}>
            <hemisphereLight args={["#e8fbff", "#4b7a55", .72]} />
            <directionalLight position={[-70, 74, 26]} intensity={3.3} color="#ffedc9" castShadow shadow-mapSize={detail === "high" ? [2048, 2048] : [1024, 1024]} shadow-bias={-.0006} shadow-normalBias={.05}>
              <orthographicCamera attach="shadow-camera" args={[-98, 98, 72, -72, 10, 240]} />
            </directionalLight>
            <Environment resolution={128} frames={1}>
              <color attach="background" args={["#6f8288"]} />
              <Lightformer form="rect" intensity={2.4} position={[-3, 6, 3]} scale={[7, 5, 1]} />
              <Lightformer form="rect" intensity={1.4} color="#ffe2a0" position={[5, 3, -4]} scale={[4, 3, 1]} />
            </Environment>
            <PerformanceMonitor onDecline={() => setSlow(true)} />
            {children(city, detail)}
            <Tags tags={tags} />
            {free && <MapControls makeDefault enableDamping dampingFactor={.12} minDistance={34} maxDistance={330} minPolarAngle={.1} maxPolarAngle={1.2} zoomSpeed={.7} />}
            <Rig shot={shot} free={free} sway={sway} />
            <Ready then={() => setReady(true)} />
          </Layer.Provider>
        </Canvas>
      )}
      <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" style={{ opacity: ready ? 1 : 0, transition: "opacity .7s .2s" }}>
        {tags.map((tag) => <div key={tag.id} data-tag={tag.id} className="absolute top-0 left-0 w-max will-change-transform" style={{ opacity: 0, zIndex: tag.front ? 2 : 1 }}>{tag.node}</div>)}
      </div>
      {!ready && <p role="status" className="absolute inset-0 grid place-items-center text-lg font-semibold">{t("Unrolling the leaf")}</p>}
    </div>
  );
}
