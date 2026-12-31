import { loadCity } from "./geo";

export function has3D(): boolean {
  try {
    const c = document.createElement("canvas"), gl = c.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch { return false; }
}

/** Fetch the 3D city while someone is still reading or signing, so it is ready the moment it is needed. */
export function warmCity(): void {
  if (!has3D()) return;
  loadCity().catch(() => undefined);
  import("./CityMap").catch(() => undefined);
}
