import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import type { Point } from "../lib/types";
import type { City } from "./geo";
import { LENGTH, STEM, TIP, halfWidth, leafHeight, onLeaf, toXZ } from "./geo";

const DEPTH = 124;

function paint(city: City, width: number): { color: HTMLCanvasElement; busy: ImageData; scale: number } {
  const scale = width / LENGTH, height = Math.round(DEPTH * scale);
  const c = Object.assign(document.createElement("canvas"), { width, height });
  const g = c.getContext("2d", { willReadFrequently: false })!;
  const X = (x: number) => (x - STEM) * scale, Z = (z: number) => (z + DEPTH / 2) * scale;
  const trace = (pts: Point[]) => { g.beginPath(); pts.forEach((p, i) => { const [x, z] = toXZ(p); if (i) g.lineTo(X(x), Z(z)); else g.moveTo(X(x), Z(z)); }); };

  const base = g.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, "#0c4a2c"); base.addColorStop(.26, "#15663d"); base.addColorStop(.5, "#22804d"); base.addColorStop(.74, "#15663d"); base.addColorStop(1, "#0c4a2c");
  g.fillStyle = base; g.fillRect(0, 0, width, height);

  // the leaf's own fine veins, running out from the midrib
  for (let i = 0, x = STEM - 30; x < TIP; x += .62, i++) {
    g.strokeStyle = i % 9 === 0 ? "rgba(190,226,170,.20)" : i % 2 ? "rgba(4,40,24,.16)" : "rgba(170,215,160,.055)";
    g.lineWidth = (i % 9 === 0 ? .16 : .1) * scale;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(x), Z(0)); g.quadraticCurveTo(X(x + 9), Z(s * 26), X(x + 26), Z(s * 64)); g.stroke(); }
  }
  const rib = g.createLinearGradient(X(STEM), 0, X(TIP), 0);
  rib.addColorStop(0, "rgba(206,226,160,.75)"); rib.addColorStop(.35, "rgba(176,212,150,.24)"); rib.addColorStop(1, "rgba(176,212,150,.04)");
  g.strokeStyle = rib; g.lineWidth = 1.5 * scale; g.beginPath(); g.moveTo(X(STEM), Z(0)); g.lineTo(X(TIP), Z(0)); g.stroke();

  // stay clear of the curled edge
  g.save();
  g.beginPath();
  for (let x = STEM + 8; x <= TIP - 12; x += 1) g.lineTo(X(x), Z(-halfWidth(x) * .9));
  for (let x = TIP - 12; x >= STEM + 8; x -= 1) g.lineTo(X(x), Z(halfWidth(x) * .9));
  g.closePath(); g.clip();
  g.fillStyle = "#4aa660"; city.parks.forEach((p) => { trace(p); g.fill(); });
  g.lineJoin = g.lineCap = "round";
  g.strokeStyle = "#07505c"; g.lineWidth = .5 * scale; g.fillStyle = "#17a0b4"; city.water.forEach((p) => { trace(p); g.closePath(); g.stroke(); g.fill(); });
  const stroke = (rank: string, color: string, w: number) => { g.strokeStyle = color; g.lineWidth = w * scale; city.roads[rank].forEach((p) => { trace(p); g.stroke(); }); };
  stroke("3", "#0f5232", .5); stroke("2", "#0f5232", .8); stroke("1", "#0f5232", 1.25);
  stroke("3", "#5fae74", .24); stroke("2", "#a5d69b", .42); stroke("1", "#f0f6d2", .74);
  g.restore();

  // a small copy that says where buildings may not stand
  const small = Object.assign(document.createElement("canvas"), { width: LENGTH * 4, height: DEPTH * 4 });
  const s = small.getContext("2d", { willReadFrequently: true })!;
  s.scale(4, 4); s.translate(-STEM, DEPTH / 2); s.lineCap = "round"; s.lineJoin = "round";
  const mark = (pts: Point[]) => { s.beginPath(); pts.forEach((p, i) => { const [x, z] = toXZ(p); if (i) s.lineTo(x, z); else s.moveTo(x, z); }); };
  s.strokeStyle = s.fillStyle = "#f00";
  ([["1", 1.7], ["2", 1.2], ["3", .9]] as const).forEach(([rank, w]) => { s.lineWidth = w; city.roads[rank].forEach((p) => { mark(p); s.stroke(); }); });
  [...city.water, ...city.parks].forEach((p) => { mark(p); s.fill(); });
  return { color: c, busy: s.getImageData(0, 0, small.width, small.height), scale };
}

function leafGeometry(): THREE.BufferGeometry {
  const along = 150, across = 44, pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i <= along; i++) {
    const x = STEM + (LENGTH * i) / along, w = halfWidth(x);
    for (let j = 0; j <= across; j++) {
      const k = (j / across) * 2 - 1, v = Math.sign(k) * Math.pow(Math.abs(k), .72), z = v * w;
      pos.push(x, leafHeight(x, z), z);
      uv.push((x - STEM) / LENGTH, 1 - (z + DEPTH / 2) / DEPTH);
    }
  }
  const row = across + 1;
  for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) { const a = i * row + j; index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function rng(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

function placeHouses(city: City, busy: ImageData, most: number, keepClear: [number, number][]) {
  const rand = rng(77), spots: { x: number; z: number; w: number; d: number; h: number; turn: number; tint: number }[] = [];
  const free = (x: number, z: number) => { const i = (Math.round((z + DEPTH / 2) * 4) * busy.width + Math.round((x - STEM) * 4)) * 4; return busy.data[i + 3] === 0; };
  const taken = new Set<string>();
  const lines = [...city.roads["1"], ...city.roads["2"], ...city.roads["3"]];
  for (let n = 0; n < most * 14 && spots.length < most; n++) {
    const line = lines[Math.floor(rand() * lines.length)], i = Math.floor(rand() * (line.length - 1));
    const [ax, az] = toXZ(line[i]), [bx, bz] = toXZ(line[i + 1]), t = rand(), len = Math.hypot(bx - ax, bz - az);
    if (len < .4) continue;
    const side = rand() < .5 ? -1 : 1, off = 1.25 + rand() * rand() * 5, turn = Math.atan2(bz - az, bx - ax);
    const x = ax + (bx - ax) * t - Math.sin(turn) * off * side, z = az + (bz - az) * t + Math.cos(turn) * off * side;
    const middle = Math.exp(-(x * x + z * z) / 900);
    if (!onLeaf(x, z, halfWidth(x) * .14) || rand() > .3 + middle * .9) continue;
    const cell = `${Math.round(x / 1.25)},${Math.round(z / 1.25)}`;
    if (taken.has(cell) || keepClear.some(([a, b]) => Math.hypot(a - x, b - z) < 5)) continue;
    const w = .55 + rand() * .7, d = .55 + rand() * .7;
    if (![[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].every(([dx, dz]) => free(x + dx, z + dz))) continue;
    taken.add(cell);
    spots.push({ x, z, w, d, h: .3 + rand() * .7 + middle * rand() * 1.7, turn: -turn, tint: rand() });
  }
  return spots;
}

export function Leaf({ city, detail, keepClear, onGround }: {
  city: City; detail: "high" | "low"; keepClear: [number, number][];
  onGround?: { move?: (e: ThreeEvent<PointerEvent>) => void; click?: (e: ThreeEvent<MouseEvent>) => void; out?: () => void };
}) {
  const made = useMemo(() => {
    performance.mark("leaf-a");
    const art = paint(city, detail === "high" ? 3584 : 2048);
    const map = new THREE.CanvasTexture(art.color);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const spots = placeHouses(city, art.busy, detail === "high" ? 2300 : 1000, keepClear);
    const trees = spots.filter((h) => h.tint > .74), houses = spots.filter((h) => h.tint <= .74), tiled = houses.filter((h) => h.tint < .4 && h.h < 1.25);
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), new THREE.MeshStandardMaterial({ roughness: .85 }), houses.length);
    const o = new THREE.Object3D(), color = new THREE.Color();
    const tints = ["#fff3d6", "#f7e3c0", "#fdf8ec", "#f2d4a8", "#fbd9d9", "#dcebe4"];
    houses.forEach((h, i) => {
      o.position.set(h.x, .02, h.z); o.rotation.y = h.turn; o.scale.set(h.w, h.h, h.d); o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, color.set(tints[i % tints.length]));
    });
    // Mangalore tiles on the low houses, and rain trees between them
    const roofs = new THREE.InstancedMesh(new THREE.ConeGeometry(.82, 1, 4).rotateY(Math.PI / 4).translate(0, .5, 0), new THREE.MeshStandardMaterial({ roughness: .9, flatShading: true }), tiled.length);
    tiled.forEach((h, i) => {
      o.position.set(h.x, h.h, h.z); o.rotation.y = h.turn; o.scale.set(h.w * 1.02, .34, h.d * 1.02); o.updateMatrix();
      roofs.setMatrixAt(i, o.matrix); roofs.setColorAt(i, color.set(["#d9632f", "#c24f2a", "#e88143"][i % 3]));
    });
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.62, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), trees.length);
    trees.forEach((t, i) => {
      o.position.set(t.x, .55 + t.h * .22, t.z); o.rotation.y = i; o.scale.set(t.w, .7 + t.h * .28, t.d); o.updateMatrix();
      crowns.setMatrixAt(i, o.matrix); crowns.setColorAt(i, color.set(["#2f8f52", "#3da35f", "#1f7442", "#6fae4a"][i % 4]));
    });
    const things = [mesh, roofs, crowns];
    things.forEach((t) => { t.castShadow = t.receiveShadow = true; t.matrixAutoUpdate = false; });
    performance.measure("leaf", "leaf-a");
    return { map, geometry: leafGeometry(), things };
    // keepClear is fixed for the life of a scene
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, detail]);
  useEffect(() => () => { made.map.dispose(); made.geometry.dispose(); made.things.forEach((t) => { t.geometry.dispose(); (t.material as THREE.Material).dispose(); t.dispose(); }); }, [made]);
  return (
    <group>
      <mesh geometry={made.geometry} receiveShadow castShadow onPointerMove={onGround?.move} onClick={onGround?.click} onPointerOut={onGround?.out}>
        <meshStandardMaterial map={made.map} roughness={.55} side={THREE.DoubleSide} envMapIntensity={.5} />
      </mesh>
      <mesh position={[STEM - 9, 1.6, 0]} rotation={[0, 0, Math.PI / 2 - .06]} castShadow>
        <cylinderGeometry args={[1.5, 2, 24, 14]} />
        <meshStandardMaterial color="#8fb56a" roughness={.6} />
      </mesh>
      {made.things.map((t, i) => <primitive key={i} object={t} />)}
      <mesh rotation-x={-Math.PI / 2} position-y={-6} receiveShadow>
        <planeGeometry args={[700, 700]} />
        <shadowMaterial opacity={.3} color="#17191c" />
      </mesh>
    </group>
  );
}
