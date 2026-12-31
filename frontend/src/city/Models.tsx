import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

export const INK = "#2a1238", TURMERIC = "#e6fb8a", KUMKUM = "#d3155a", LEAF = "#0f5b3a", STEEL = "#e6edf0", BRASS = "#e2a53a";

const metal = { color: STEEL, metalness: .85, roughness: .24, envMapIntensity: 1.2 } as const;
const brass = { color: BRASS, metalness: .9, roughness: .26, envMapIntensity: 1.35 } as const;
const Wheel = ({ at }: { at: [number, number, number] }) => (
  <mesh position={at} rotation-x={Math.PI / 2} castShadow><cylinderGeometry args={[.42, .42, .3, 14]} /><meshStandardMaterial color="#1b2521" roughness={.8} /></mesh>
);

/** A steel vessel of rice, with a lid when it travels. */
export function Vessel({ lid = false, scale = 1, ...p }: { lid?: boolean; scale?: number; position?: [number, number, number] }) {
  return (
    <group {...p} scale={scale}>
      <mesh castShadow position-y={.45}><cylinderGeometry args={[.72, .62, .9, 20]} /><meshStandardMaterial {...brass} /></mesh>
      <mesh position-y={.92}><cylinderGeometry args={[.8, .8, .08, 20]} /><meshStandardMaterial {...brass} /></mesh>
      {lid ? <mesh position-y={1.02}><sphereGeometry args={[.2, 10, 8]} /><meshStandardMaterial color={TURMERIC} /></mesh>
        : <mesh position-y={.9} scale={[1, .5, 1]}><sphereGeometry args={[.66, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={TURMERIC} roughness={.9} /></mesh>}
    </group>
  );
}

/** Soft puffs that rise and fade: steam from food, or smoke from a broken engine. */
export function Puffs({ color, count = 5, size = .5, rise = 3.2, speed = .5, opacity = .6 }: { color: string; count?: number; size?: number; rise?: number; speed?: number; opacity?: number }) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => refs.current.forEach((m, i) => {
    if (!m) return;
    const t = (clock.elapsedTime * speed + i / count) % 1;
    m.position.set(Math.sin(i * 2.4 + t * 3) * .3 * (1 + t), t * rise, Math.cos(i * 1.7 + t * 2) * .3);
    m.scale.setScalar(size * (.4 + t));
    (m.material as THREE.MeshBasicMaterial).opacity = opacity * Math.sin(Math.PI * t);
  }));
  return <>{Array.from({ length: count }, (_, i) => <mesh key={i} ref={(m) => { refs.current[i] = m; }}><sphereGeometry args={[1, 10, 8]} /><meshBasicMaterial color={color} transparent depthWrite={false} /></mesh>)}</>;
}

export type VehicleKind = "Van" | "Auto" | "Car" | "Scooter";
export type VehicleState = "idle" | "going" | "loaded" | "broken";
/** A spot that moves; the scene eases towards it so two updates a second still look smooth. */
export interface Track { x: number; z: number }

function Body({ kind, loaded }: { kind: VehicleKind; loaded: boolean }) {
  if (kind === "Auto") return (
    <group>
      <mesh castShadow position={[-.1, .95, 0]}><boxGeometry args={[2.5, .85, 1.5]} /><meshStandardMaterial color="#1d7a4c" roughness={.45} /></mesh>
      <mesh castShadow position={[1.3, .8, 0]} rotation-z={-.35}><boxGeometry args={[.7, .8, 1.1]} /><meshStandardMaterial color="#1d7a4c" roughness={.45} /></mesh>
      <mesh castShadow position={[-.15, 2.05, 0]}><boxGeometry args={[2.3, .32, 1.62]} /><meshStandardMaterial color={TURMERIC} roughness={.5} /></mesh>
      <mesh position={[.85, 1.62, 0]} rotation-z={-.3}><boxGeometry args={[.08, .8, 1.35]} /><meshStandardMaterial color="#a9d3dc" metalness={.3} roughness={.1} /></mesh>
      <mesh position={[-1.2, 1.6, 0]}><boxGeometry args={[.1, .8, 1.5]} /><meshStandardMaterial color={TURMERIC} /></mesh>
      <Wheel at={[1.35, .4, 0]} /><Wheel at={[-.9, .42, .72]} /><Wheel at={[-.9, .42, -.72]} />
      {loaded && <Vessel lid position={[-.55, 1.3, 0]} scale={.62} />}
    </group>
  );
  const van = kind === "Van";
  return (
    <group>
      <mesh castShadow position={[van ? -.35 : 0, van ? 1.35 : .85, 0]}><boxGeometry args={[van ? 3 : 3.3, van ? 1.75 : .75, 1.65]} /><meshStandardMaterial color={van ? "#fbfcfa" : "#e9eef0"} roughness={.35} /></mesh>
      {van ? <mesh castShadow position={[1.5, 1, 0]}><boxGeometry args={[.9, 1.05, 1.6]} /><meshStandardMaterial color="#fbfcfa" roughness={.35} /></mesh>
        : <mesh castShadow position={[-.15, 1.5, 0]}><boxGeometry args={[1.7, .7, 1.45]} /><meshStandardMaterial color="#2a3f45" roughness={.15} metalness={.3} /></mesh>}
      {van && <><mesh position={[1.35, 1.75, 0]} rotation-z={.5}><boxGeometry args={[.1, .85, 1.4]} /><meshStandardMaterial color="#2a3f45" roughness={.12} metalness={.3} /></mesh>
        <mesh position={[-.35, 1.15, 0]}><boxGeometry args={[3.04, .36, 1.69]} /><meshStandardMaterial color={LEAF} /></mesh></>}
      <Wheel at={[1.1, .42, .8]} /><Wheel at={[1.1, .42, -.8]} /><Wheel at={[-1.15, .42, .8]} /><Wheel at={[-1.15, .42, -.8]} />
      {loaded && <Vessel lid position={[-.35, van ? 2.22 : 1.84, 0]} scale={van ? .85 : .62} />}
    </group>
  );
}

export function Vehicle({ kind, state, track, snap = 5, size = 1, glow, onPick, onHover }: {
  kind: VehicleKind; state: VehicleState; track: Track; snap?: number; size?: number; glow?: boolean; onPick?: () => void; onHover?: (on: boolean) => void;
}) {
  const root = useRef<THREE.Group>(null), body = useRef<THREE.Group>(null), ring = useRef<THREE.Mesh>(null);
  const face = useRef(0), over = useRef(false);
  const at = useMemo(() => ({ x: track.x, z: track.z }), [track]);
  useFrame(({ clock }, delta) => {
    const g = root.current, b = body.current;
    if (!g || !b) return;
    const k = 1 - Math.exp(-Math.min(delta, .1) * snap), dx = (track.x - at.x) * k, dz = (track.z - at.z) * k;
    at.x += dx; at.z += dz;
    g.position.set(at.x, .12, at.z);
    if (Math.hypot(dx, dz) > .0025) {
      let turn = Math.atan2(-dz, dx) - face.current;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      face.current += turn * Math.min(1, delta * 7);
    }
    g.rotation.y = face.current;
    const broken = state === "broken";
    b.rotation.z += ((broken ? -.09 : 0) - b.rotation.z) * .1;
    b.rotation.x += ((broken ? .16 : 0) - b.rotation.x) * .1;
    b.position.y = state === "going" || state === "loaded" ? Math.abs(Math.sin(clock.elapsedTime * 11 + at.x)) * .07 : 0;
    const want = size * (state === "idle" ? .82 : 1.12) * (over.current ? 1.22 : 1);
    g.scale.setScalar(g.scale.x + (want - g.scale.x) * .15);
    if (ring.current) { const t = (clock.elapsedTime * 1.1) % 1; ring.current.scale.setScalar(1 + t * 1.6); (ring.current.material as THREE.MeshBasicMaterial).opacity = .85 * (1 - t); }
  });
  return (
    <group ref={root}>
      <group ref={body}><Body kind={kind} loaded={state === "loaded" || state === "broken"} /></group>
      {state === "broken" && <><group position={[1.3, 1.6, 0]}><Puffs color="#3a4540" size={.75} rise={5} opacity={.7} count={7} /></group>
        <mesh position={[-1.6, .5, 1.6]}><coneGeometry args={[.45, .9, 3]} /><meshStandardMaterial color={KUMKUM} emissive={KUMKUM} emissiveIntensity={.6} /></mesh></>}
      {state === "loaded" && <group position={[-.4, 3, 0]}><Puffs color="#ffffff" size={.32} rise={2.2} opacity={.5} count={3} /></group>}
      {(glow || state === "broken") && <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={.05}><ringGeometry args={[2, 2.25, 40]} /><meshBasicMaterial color={state === "broken" ? "#ff8a98" : TURMERIC} transparent depthWrite={false} /></mesh>}
      <mesh visible={false} position-y={1.4}
        onClick={onPick && ((e) => { e.stopPropagation(); onPick(); })}
        onPointerOver={onPick && ((e) => { e.stopPropagation(); over.current = true; document.body.style.cursor = "pointer"; onHover?.(true); })}
        onPointerOut={onPick && (() => { over.current = false; document.body.style.cursor = ""; onHover?.(false); })}>
        <sphereGeometry args={[3.4, 10, 8]} />
      </mesh>
    </group>
  );
}

const bowl = new THREE.LatheGeometry([[0, 0], [1.1, .02], [1.9, .5], [2.5, 1.35], [2.72, 2], [2.6, 2], [2.36, 1.35], [1.75, .6], [1, .2], [0, .18]].map(([x, y]) => new THREE.Vector2(x, y)), 36);

/** A shelter is a bowl. It fills as meals are confirmed, and turns over when the shelter closes. */
export function Bowl({ at, part, open, coming, size = 1, onPick }: { at: [number, number]; part: number; open: boolean; coming: boolean; size?: number; onPick?: () => void }) {
  const tip = useRef<THREE.Group>(null), rice = useRef<THREE.Mesh>(null), root = useRef<THREE.Group>(null), over = useRef(false);
  useFrame((_, delta) => {
    const k = 1 - Math.exp(-delta * 5);
    if (tip.current) { tip.current.rotation.z += ((open ? 0 : Math.PI) - tip.current.rotation.z) * k; tip.current.position.y = Math.sin(tip.current.rotation.z) * 2.6 + (tip.current.rotation.z / Math.PI) * 2; }
    if (rice.current) { const s = rice.current.scale; const y = Math.max(.001, part); s.y += (y * 1.25 - s.y) * k; const w = .55 + .45 * Math.min(1, part * 1.4); s.x += ((part ? w : .001) - s.x) * k; s.z = s.x; rice.current.position.y = .55 + s.x * .75; }
    if (root.current) root.current.scale.setScalar(root.current.scale.x + ((over.current ? 1.14 : 1) * size - root.current.scale.x) * k);
  });
  return (
    <group position={[at[0], .1, at[1]]} ref={root}
      onClick={onPick && ((e) => { e.stopPropagation(); onPick(); })}
      onPointerOver={onPick && ((e) => { e.stopPropagation(); over.current = true; document.body.style.cursor = "pointer"; })}
      onPointerOut={onPick && (() => { over.current = false; document.body.style.cursor = ""; })}>
      <mesh receiveShadow position-y={.06}><cylinderGeometry args={[3.5, 3.7, .24, 36]} /><meshStandardMaterial color={open ? (coming ? TURMERIC : "#fbfdf7") : "#f3a3be"} roughness={.7} /></mesh>
      <group ref={tip} position-y={0}>
        <mesh geometry={bowl} castShadow position-y={.18}><meshStandardMaterial {...metal} side={THREE.DoubleSide} /></mesh>
        <mesh ref={rice} scale={[.001, .001, .001]} castShadow><sphereGeometry args={[2.1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={TURMERIC} roughness={.95} /></mesh>
      </group>
      {open && part > 0 && <group position-y={3}><Puffs color="#fff" size={.4} rise={2.6} opacity={.5} count={4} speed={.35} /></group>}
    </group>
  );
}

/** The wedding tent, with one steel vessel for every hundred meals still waiting. */
export function Tent({ at, meals, size = 1, onPick }: { at: [number, number]; meals: number; size?: number; onPick?: () => void }) {
  const roof = useMemo(() => {
    const c = Object.assign(document.createElement("canvas"), { width: 256, height: 8 }), g = c.getContext("2d")!;
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? "#d3155a" : "#fff6dd"; g.fillRect(i * 16, 0, 16, 8); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }, []);
  const pots = Math.min(6, Math.ceil(meals / 100));
  return (
    <group position={[at[0], .1, at[1]]} scale={size} onClick={onPick && ((e) => { e.stopPropagation(); onPick(); })}>
      <mesh receiveShadow position-y={.05}><cylinderGeometry args={[5.4, 5.6, .2, 8]} /><meshStandardMaterial color="#f7ecc8" roughness={.9} /></mesh>
      <mesh castShadow position={[0, 4.7, -.6]} rotation-y={Math.PI / 8}><coneGeometry args={[4.6, 2.6, 8, 1, true]} /><meshStandardMaterial map={roof} side={THREE.DoubleSide} roughness={.8} /></mesh>
      <mesh castShadow position={[0, 3.2, -.6]} rotation-y={Math.PI / 8}><cylinderGeometry args={[4.6, 4.6, .5, 8, 1, true]} /><meshStandardMaterial color={TURMERIC} side={THREE.DoubleSide} /></mesh>
      <mesh position={[0, 6.3, -.6]}><sphereGeometry args={[.36, 12, 10]} /><meshStandardMaterial color={TURMERIC} metalness={.5} roughness={.3} /></mesh>
      {Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; return <mesh key={i} castShadow position={[Math.cos(a) * 4.2, 1.6, Math.sin(a) * 4.2 - .6]}><cylinderGeometry args={[.1, .1, 3.2, 6]} /><meshStandardMaterial color="#fff6dd" /></mesh>; })}
      {Array.from({ length: pots }, (_, i) => <Vessel key={i} position={[-2.4 + (i % 3) * 2.4, .15, 2.7 + Math.floor(i / 3) * 1.9]} scale={1.15} />)}
      {pots > 0 && <group position={[0, 1.8, 3]}><Puffs color="#fff" size={.7} rise={4} opacity={.55} count={6} speed={.3} /></group>}
    </group>
  );
}

/** Chamundi Hill: a rough low cone, with the temple on top. */
const hill = (() => {
  const g = new THREE.ConeGeometry(10.5, 6.6, 26, 9, false).translate(0, 3.1, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), up = Math.min(1, Math.max(0, y / 6.4));
    const bulge = 1 + Math.sin(up * Math.PI) * .32 + Math.sin(a * 3 + 1) * .1 + Math.sin(a * 7 + y * 2) * .06;
    p.setXYZ(i, x * bulge * 1.12, Math.min(5.6, y), z * bulge * .82);
  }
  g.computeVertexNormals();
  return g;
})();

/** Two places everyone in Mysuru would look for. */
export function Landmarks() {
  const cream = <meshStandardMaterial color="#f6ecd2" roughness={.8} />, dome = <meshStandardMaterial color="#e0457a" roughness={.5} />;
  return (
    <group>
      <group position={[11, .05, -1]} scale={1.5}>
        <mesh castShadow position-y={.8}><boxGeometry args={[5.4, 1.6, 2]} />{cream}</mesh>
        <mesh castShadow position={[0, 2, 0]}><boxGeometry args={[2.2, 1, 1.7]} />{cream}</mesh>
        {[-2.5, -1.25, 1.25, 2.5].map((x) => <group key={x} position={[x, 1.6, 0]}><mesh castShadow position-y={.3}><cylinderGeometry args={[.42, .46, .7, 12]} />{cream}</mesh><mesh castShadow position-y={.65}><sphereGeometry args={[.5, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />{dome}</mesh></group>)}
        <mesh castShadow position={[0, 3.1, 0]}><cylinderGeometry args={[.62, .7, 1.4, 12]} />{cream}</mesh>
        <mesh castShadow position={[0, 3.8, 0]} scale={[1, 1.25, 1]}><sphereGeometry args={[.78, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={TURMERIC} metalness={.6} roughness={.28} /></mesh>
      </group>
      <group position={[24, 0, 40]}>
        <mesh castShadow receiveShadow geometry={hill}><meshStandardMaterial color="#2c7a45" roughness={1} flatShading /></mesh>
        <group position-y={5.6} scale={1.35}>{[1.5, 1.2, .9, .6].map((w, i) => <mesh key={w} castShadow position-y={.3 + i * .55}><boxGeometry args={[w, .56, w * .7]} />{cream}</mesh>)}<mesh position-y={2.4}><sphereGeometry args={[.24, 8, 8]} /><meshStandardMaterial color={TURMERIC} metalness={.6} roughness={.3} /></mesh></group>
      </group>
    </group>
  );
}

export function Jam({ at, radius, ghost = false }: { at: [number, number]; radius: number; ghost?: boolean }) {
  const disc = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => { if (disc.current) (disc.current.material as THREE.MeshBasicMaterial).opacity = ghost ? .55 : .5 + Math.sin(clock.elapsedTime * 3) * .14; });
  const cars = useMemo(() => Array.from({ length: 11 }, (_, i) => { const a = i * 2.4, r = Math.sqrt(i / 11) * radius * .75; return { x: Math.cos(a) * r, z: Math.sin(a) * r, turn: i * 1.3, color: ["#e8edef", "#b8c6cb", "#0a6e80", "#2a3f45"][i % 4] }; }), [radius]);
  return (
    <group position={[at[0], .2, at[1]]}>
      <mesh ref={disc} rotation-x={-Math.PI / 2}><circleGeometry args={[radius, 48]} /><meshBasicMaterial color="#ff3b57" transparent depthWrite={false} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={.02}><ringGeometry args={[radius - .5, radius, 60]} /><meshBasicMaterial color="#ffffff" /></mesh>
      {!ghost && cars.map((c, i) => <mesh key={i} position={[c.x, .5, c.z]} rotation-y={c.turn} castShadow><boxGeometry args={[2.3, 1.1, 1.25]} /><meshStandardMaterial color={c.color} roughness={.4} /></mesh>)}
    </group>
  );
}

/** Marigold petals, for the moment a rescue finishes. */
export function Petals({ count = 260 }: { count?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null), born = useRef(-1);
  const seeds = useMemo(() => Array.from({ length: count }, (_, i) => ({ x: Math.sin(i * 12.9898) * 55, z: Math.cos(i * 78.233) * 42, y: 32 + ((i * 7919) % 100) * .42, s: .5 + ((i * 31) % 10) * .06, w: 1 + (i % 7) * .3 })), [count]);
  const o = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    if (born.current < 0) { born.current = clock.elapsedTime; seeds.forEach((_, i) => m.setColorAt(i, new THREE.Color(["#e6fb8a", "#ff8a1f", "#ffd76a", "#e8326f"][i % 4]))); if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    const t = clock.elapsedTime - born.current;
    seeds.forEach((p, i) => {
      const y = Math.max(.35, p.y - t * (5 + p.w));
      o.position.set(p.x + (y > .4 ? Math.sin(t * p.w + i) * 2 : 0), y, p.z);
      o.rotation.set(y > .4 ? t * p.w * 1.6 : -Math.PI / 2, i, y > .4 ? t * p.w : 0);
      o.scale.setScalar(p.s * Math.max(0, Math.min(1, 11 - t)));
      o.updateMatrix(); m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}><circleGeometry args={[1, 7]} /><meshStandardMaterial side={THREE.DoubleSide} roughness={.7} /></instancedMesh>;
}
