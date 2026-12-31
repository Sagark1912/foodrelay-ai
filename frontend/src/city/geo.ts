import type { Point } from "../lib/types";

/** One unit is 100 metres. The wedding hall sits near the middle of the leaf. */
const LAT = 12.309, LNG = 76.649;
const PER_LNG = 111.32 * Math.cos((LAT * Math.PI) / 180) * 10, PER_LAT = 110.57 * 10;
export const toXZ = ([lat, lng]: Point): [number, number] => [(lng - LNG) * PER_LNG, -(lat - LAT) * PER_LAT];
export const toLatLng = (x: number, z: number): Point => [LAT - z / PER_LAT, LNG + x / PER_LNG];

export const STEM = -84, TIP = 94, LENGTH = TIP - STEM;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Half the width of the leaf at a point along it, with the small ripples a real edge has. */
export function halfWidth(x: number): number {
  const t = Math.min(1, Math.max(0, (x - STEM) / LENGTH));
  const base = 60 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, .8))), .62);
  return base * (1 + .012 * Math.sin(t * 47) + .009 * Math.sin(t * 91 + 1));
}
export function onLeaf(x: number, z: number, inset = 0): boolean {
  return x > STEM + 2 && x < TIP - 2 && Math.abs(z) < halfWidth(x) - inset;
}
/** Flat where the city stands; the edge curls and ripples. */
export function leafHeight(x: number, z: number): number {
  const v = Math.abs(z) / Math.max(halfWidth(x), .001);
  const edge = smooth(.84, 1, v), end = smooth(70, TIP, x), stem = smooth(-66, STEM, x);
  return -edge * 3.4 + edge * Math.sin(x * .19 + Math.sign(z)) * 1.5 - end * end * 5 + end * edge + stem * 1.8;
}

export interface City { roads: Record<string, Point[][]>; water: Point[][]; parks: Point[][] }
let city: Promise<City> | undefined;
export const loadCity = (): Promise<City> => (city ??= fetch("/mysuru.json").then((r) => r.json()));
