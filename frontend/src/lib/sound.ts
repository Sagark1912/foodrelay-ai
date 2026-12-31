import { useSyncExternalStore } from "react";

export type Sound = "print" | "bell" | "trouble" | "tear" | "finish";
let on = false, ctx: AudioContext | undefined;
try { on = localStorage.getItem("foodrelay-sound") === "on"; } catch { /* private mode */ }
const heard = new Set<() => void>();

/** Small sounds made on the spot: a ticket printer, a kitchen bell, torn paper. Off until someone asks for them. */
export function play(name: Sound): void {
  if (!on) return;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") ctx.resume().catch(() => undefined);
  const now = ctx.currentTime + .01, out = ctx.createGain();
  out.gain.value = .22;
  out.connect(ctx.destination);
  const tone = (f: number, at: number, long: number, level: number, type: OscillatorType = "sine", to = f) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    o.type = type; o.frequency.setValueAtTime(f, now + at); o.frequency.exponentialRampToValueAtTime(to, now + at + long);
    g.gain.setValueAtTime(0, now + at); g.gain.linearRampToValueAtTime(level, now + at + .006); g.gain.exponentialRampToValueAtTime(.0001, now + at + long);
    o.connect(g).connect(out); o.start(now + at); o.stop(now + at + long + .05);
  };
  const noise = (at: number, long: number, level: number, f: number, to = f) => {
    const b = ctx!.createBuffer(1, Math.ceil(ctx!.sampleRate * long), ctx!.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx!.createBufferSource(), q = ctx!.createBiquadFilter(), g = ctx!.createGain();
    s.buffer = b; q.type = "bandpass"; q.Q.value = 1.1; q.frequency.setValueAtTime(f, now + at); q.frequency.exponentialRampToValueAtTime(to, now + at + long);
    g.gain.setValueAtTime(level, now + at); g.gain.exponentialRampToValueAtTime(.0001, now + at + long);
    s.connect(q).connect(g).connect(out); s.start(now + at);
  };
  if (name === "print") for (let i = 0; i < 7; i++) noise(i * .042, .028, .75, 3100 + (i % 2) * 700);
  if (name === "bell") { tone(1864, 0, 1.1, .5); tone(4690, 0, .5, .16); tone(2794, .002, .8, .14); }
  if (name === "trouble") { tone(196, 0, .24, .5, "triangle", 150); tone(147, .17, .38, .5, "triangle", 104); }
  if (name === "tear") noise(0, .3, 1, 900, 5200);
  if (name === "finish") [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, i * .11, 1.3, .32); tone(f * 2, i * .11, .7, .08); });
}

export function useSound(): [boolean, () => void] {
  const value = useSyncExternalStore((f) => { heard.add(f); return () => heard.delete(f); }, () => on);
  return [value, () => {
    on = !on;
    try { localStorage.setItem("foodrelay-sound", on ? "on" : "off"); } catch { /* private mode */ }
    heard.forEach((f) => f());
    if (on) play("bell");
  }];
}
