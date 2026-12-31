/** One small set of line icons, all drawn on the same 24-unit grid. */
const PATHS = {
  control: "M4 11.5 12 5l8 6.5M6.5 10v9h11v-9M10 19v-5h4v5",
  donate: "M12 5v14M5 12h14",
  shelters: "M4 20v-9l8-6 8 6v9M4 20h16M12 16.5s-3-1.7-3-3.8a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2.1-3 3.8-3 3.800z",
  prevent: "M5 19V11M12 19V5M19 19v-6",
  passport: "M6 4h12v16H6zM9.5 8.500h5M9.5 12h5M9.5 15.500h3",
  again: "M19 12a7 7 0 1 1-2.2-5.100M19 4v4h-4",
  meal: "M4 11h16a8 8 0 0 1-16 0zM9 7.500c-1-1.2 1-1.8 0-3.500M14 7.500c-1-1.2 1-1.8 0-3.5",
  time: "M12 8v4.500l3 1.800M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z",
  spark: "M11 4c.8 4.8 2.2 6.2 7 7-4.8.8-6.2 2.2-7 7-.8-4.8-2.2-6.2-7-7 4.8-.8 6.2-2.2 7-7zM18.5 16v4M16.5 18h4",
  van: "M3 7h11v9H3zM14 10h4l3 3v3h-7M7 18.500a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.600zM17 18.500a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.600z",
  brain: "M12 6.5a3 3 0 0 0-5.6-1 3 3 0 0 0-1.9 4.5 3 3 0 0 0 .5 5 3 3 0 0 0 4.5 3.5 2.5 2.5 0 0 0 2.5-1.500M12 6.500a3 3 0 0 1 5.6-1 3 3 0 0 1 1.9 4.5 3 3 0 0 1-.5 5 3 3 0 0 1-4.5 3.5 2.5 2.5 0 0 1-2.5-1.500M12 6.500V17",
  play: "M8 6l10 6-10 6z", pause: "M9 6v12M15 6v12",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={PATHS[name]} /></svg>;
}

/** An icon in a round white tile, as used at the corner of every card. */
export const Tile = ({ name }: { name: IconName }) => <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-ink"><Icon name={name} size={20} /></span>;
