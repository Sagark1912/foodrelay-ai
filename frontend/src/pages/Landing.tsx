import { AnimatePresence, animate, motion, useInView, useMotionValue, useReducedMotion, useScroll, useTransform } from "motion/react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { has3D } from "../city/warm";
import { Logo } from "../components/Shell";
import { LANGUAGES, LanguagePicker, language, server, t, useLanguage } from "../i18n";
import { call } from "../lib/api";
import { span, time } from "../lib/format";
import { play, useSound } from "../lib/sound";

const HeroCity = lazy(() => import("../city/HeroCity").then((m) => ({ default: m.HeroCity })));
const Start = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <Link href="/start" className={`btn btn-main min-h-14 px-6 text-xl ${className}`}>{children}</Link>;

function Hero() {
  const box = useRef<HTMLElement>(null), still = useReducedMotion() ?? false;
  const { scrollYProgress } = useScroll({ target: box, offset: ["start start", "end start"] });
  const lift = useTransform(scrollYProgress, [0, 1], [0, -120]), fade = useTransform(scrollYProgress, [0, .55], [1, 0]);
  const visible = useInView(box, { margin: "120px" });
  const [three, setThree] = useState(false);
  const [poke, setPoke] = useState(0);
  const [story, setStory] = useState({ text: "", delivered: 0, n: 0 });
  useEffect(() => { setThree(has3D()); }, []);
  const onStory = useCallback((text: string, delivered: number, kind?: "trouble") => {
    if (kind) play("trouble"); else if (text) play("print"); else play("bell");
    setStory((s) => ({ text: text || s.text, delivered, n: s.n + (text ? 1 : 0) }));
  }, []);
  return (
    <header ref={box} className="relative h-[calc(100svh-1.5rem)] min-h-[38rem] overflow-hidden rounded-[2rem] bg-linear-to-b from-[#d3dfd7] via-[#e6ece7] to-steel">
      <div className="absolute inset-0">{three && <Suspense fallback={null}><HeroCity onStory={onStory} poke={poke} scroll={scrollYProgress} still={still || !visible} /></Suspense>}</div>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-3/5 bg-linear-to-b from-[#d9e3dc] from-45% to-transparent md:hidden" />
      <motion.div style={still ? undefined : { y: lift, opacity: fade }} className="pointer-events-none relative z-10 mx-auto flex h-full max-w-[92rem] flex-col px-5 pt-24 pb-6 md:px-10 md:pt-32">
        <h1 className="wide hero max-w-[11ch] text-[clamp(2.6rem,min(5vw,8.6vh),5rem)] leading-[1.02]">{t("The driver just cancelled. 500 meals are still warm.")}</h1>
        <p className="lead mt-5 max-w-[30ch] text-xl leading-snug lg:text-2xl">{t("FoodRelay is an AI agent that finishes a food rescue when people and vehicles can't.")}</p>
        <div className="pointer-events-auto mt-7 flex flex-wrap gap-3"><Start>{t("Start a live rescue")}</Start>{three && <button className="btn btn-bar min-h-14 px-6 text-xl" onClick={() => setPoke((n) => n + 1)}>{t("Break a van")}</button>}<Link href="/help" className="btn btn-bar min-h-14 px-6 text-xl">{t("Step-by-step demo")}</Link></div>
        <div className="mt-auto flex flex-wrap items-end justify-between gap-3">
          <div aria-live="polite" className="min-h-14 max-w-[25rem]">
            <AnimatePresence mode="wait">{story.text && <motion.p key={story.n} initial={{ y: 26, rotate: -1.5, opacity: 0 }} animate={{ y: 0, rotate: 0, opacity: 1 }} exit={{ opacity: 0, y: -10 }} className="rounded-lg bg-ink px-5 py-3 text-lg leading-snug text-white shadow-ticket">{story.text}</motion.p>}</AnimatePresence>
          </div>
          {three && <p className="rounded-full bg-white px-5 py-3 leading-snug shadow-ticket">{story.delivered ? t("{n} meals dropped off since you arrived", { n: story.delivered }) : t("Click any moving van to break it down")}</p>}
        </div>
      </motion.div>
    </header>
  );
}

const fails = () => [
  { title: t("The driver cancels"), note: t("180 meals, still at the hall"), then: t("The meals move to whoever can still make it, and everyone is asked again.") },
  { title: t("The van breaks down"), note: t("130 meals, on the roadside"), then: t("Other drivers go to the roadside and take the food on from there.") },
  { title: t("The shelter closes"), note: t("150 meals, already on the way"), then: t("The same driver turns towards a new shelter. If it's too small, others are asked to make room.") },
  { title: t("Nobody answers"), note: t("5 minutes of silence"), then: t("Silence counts as no. The agent asks the next person.") },
  { title: t("Traffic stops"), note: t("Now due too late"), then: t("The delivery is planned again. If it's still on time, nothing changes, and it says so.") },
  { title: t("The food cools"), note: t("Below 60 °C"), then: t("Rules stop it at once. It goes to composting or biogas, never to people or animals.") },
  { title: t("The AI goes down"), note: t("No model answers"), then: t("Backup rules finish the job with the same tools, and the screen says who decided.") },
];

function Tear({ f, i }: { f: { title: string; note: string; then: string }; i: number }) {
  const [torn, setTorn] = useState(false);
  const y = useMotionValue(0), tilt = useTransform(y, [0, 120], [0, i % 2 ? 9 : -9]), still = useReducedMotion();
  const tear = () => { play("tear"); setTorn(true); };
  return (
    <li className="relative w-56 shrink-0 snap-start">
      <div className="ticket" aria-hidden={!torn}><div className="ticket-paper min-h-64 px-4 pt-7 pb-8" style={{ ["--paper" as string]: "var(--color-turmeric)" }}><p className="text-lg leading-snug">{f.then}</p></div></div>
      <AnimatePresence>
        {!torn && (
          <motion.button type="button" onClick={tear} aria-label={f.title} drag={still ? false : "y"} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: .7 }} style={{ y, rotate: tilt, transformOrigin: i % 2 ? "0 0" : "100% 0" }}
            onDragEnd={(_, d) => d.offset.y > 70 && tear()} whileHover={still ? undefined : { rotate: i % 2 ? 1.5 : -1.5 }}
            exit={still ? { opacity: 0 } : { y: 620, rotate: i % 2 ? 38 : -34, opacity: [1, 1, 0], transition: { duration: .8, ease: [.5, 0, .9, .5] } }}
            className="ticket absolute inset-0 cursor-grab touch-pan-x text-left active:cursor-grabbing">
            <span className="ticket-paper flex min-h-64 flex-col px-4 pt-7 pb-8"><span className="narrow figure text-[2rem] leading-[1.05]">{f.title}</span><span className="dash my-3" /><span className="text-lg leading-snug">{f.note}</span></span>
          </motion.button>
        )}
      </AnimatePresence>
    </li>
  );
}

function Failures() {
  const [round, setRound] = useState(0);
  return (
    <section className="overflow-hidden rounded-[2rem] bg-steel pt-20 pb-20">
      <div className="mx-auto max-w-[92rem] px-5 md:px-10">
        <h2 className="wide max-w-[17ch] text-[clamp(2.1rem,4.4vw,4.2rem)] leading-none">{t("Seven ways a rescue falls apart")}</h2>
        <p className="mt-4 max-w-[52ch] text-xl leading-snug">{t("Finding a shelter is the easy part. Tear a ticket off the rail to see what the agent does when the plan breaks.")}</p>
      </div>
      <div className="relative mx-auto mt-10 max-w-[104rem]">
        <div className="rail relative z-10 mx-3" />
        <ul key={round} className="-mt-3 flex snap-x scroll-px-8 gap-4 overflow-x-auto px-8 pb-96 -mb-80 [scrollbar-width:none]">{fails().map((f, i) => <Tear key={i} f={f} i={i} />)}</ul>
      </div>
      <p className="relative z-10 mx-auto max-w-[92rem] px-5 md:px-10"><button className="btn btn-bar" onClick={() => setRound(round + 1)}>{t("Hang the tickets back up")}</button></p>
    </section>
  );
}

const plans = () => [
  { id: "need", title: t("Imran makes a second trip"), rows: [[t("All 180 meals"), t("Gokulam, 9 days since its last delivery")], [t("Last drop"), time(893)], [t("To spare"), span(35)]] },
  { id: "fast", title: t("Divya and Kiran leave now"), rows: [[t("90 meals each"), t("Gokulam, and Vidyaranyapuram, fed yesterday")], [t("Last drop"), time(872)], [t("To spare"), span(56)]] },
];

function Decide() {
  const [mine, setMine] = useState<string | null>(null);
  return (
    <section className="on-leaf rounded-[2rem] bg-ink py-20 text-white">
      <div className="mx-auto max-w-[78rem] px-5 md:px-10">
        <h2 className="wide max-w-[16ch] text-[clamp(2.1rem,4.4vw,4.2rem)] leading-none">{t("You're the dispatcher. It's {time}.", { time: time(844) })}</h2>
        <p className="mt-4 max-w-[58ch] text-xl leading-snug">{t("Ravi has cancelled, and 180 meals must be handed over by {time}. The rules allow two plans. Which would you choose?", { time: time(930) })}</p>
        <div className="mt-9 grid gap-6 md:grid-cols-2" role="group" aria-label={t("Plans")}>
          {plans().map((p) => {
            const chosen = mine === p.id, agent = p.id === "need";
            return (
              <motion.button key={p.id} type="button" onClick={() => { play("print"); setMine(p.id); }} aria-pressed={chosen} whileHover={{ y: -5 }} whileTap={{ scale: .985 }} animate={{ opacity: mine && !chosen && !agent ? .6 : 1 }} className="ticket text-left text-ink">
                <span className="ticket-paper block px-6 pt-6 pb-9" style={{ ["--paper" as string]: mine && agent ? "var(--color-turmeric)" : mine && chosen ? "var(--color-sky)" : "#fff" }}>
                  <span className="block text-3xl leading-tight font-normal tracking-tight">{p.title}</span>
                  <span className="mt-4 grid gap-2">{p.rows.map(([k, v]) => <span key={k} className="grid grid-cols-[7.5rem_1fr] text-lg leading-snug"><span>{k}</span><b className="font-semibold">{v}</b></span>)}</span>
                  <span className="mt-4 block min-h-7 text-lg font-bold">{mine ? [chosen && t("Your choice"), agent && t("The agent's choice")].filter(Boolean).join(". ") : ""}</span>
                </span>
              </motion.button>
            );
          })}
        </div>
        <div aria-live="polite" className="mt-6 min-h-28">
          {mine && (
            <motion.div key={mine} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}>
              <p className="max-w-[40ch] text-2xl leading-snug">“{t("{who} has waited longest, and this still leaves {n} minutes.", { who: server("Gokulam"), n: 34 })}”</p>
              <p className="mt-2 max-w-[62ch] text-lg leading-snug">{t("That was the AI's reason in a real run.")} {mine === "need" ? t("You both chose the shelter that had waited longest.") : t("Yours arrives sooner and is just as safe. Weighing the two is the agent's job; keeping both inside the rules is the code's.")}</p>
            </motion.div>
          )}
        </div>
      </div>
    </section>
  );
}

function Pot({ temp, ok }: { temp: number; ok: boolean }) {
  const steam = Math.max(0, (temp - 38) / 45);
  return (
    <svg viewBox="0 0 320 300" className="w-full max-w-sm" role="img" aria-label={ok ? t("Vegetable pulao") : t("Food for Disposal")}>
      <g fill="none" stroke="#8d9a92" strokeWidth="9" strokeLinecap="round">{[105, 160, 215].map((x, i) => <path key={x} d={`M${x} 118c-16-20 16-34 0-56s14-30 2-46`} opacity={ok ? steam : 0} style={{ transition: "opacity .3s" }}><animateTransform attributeName="transform" type="translate" values="0 8;0 -8;0 8" dur={`${2.4 + i * .5}s`} repeatCount="indefinite" /></path>)}</g>
      <motion.g animate={{ y: ok ? -170 : 0, opacity: ok ? 0 : 1 }} transition={{ type: "spring", stiffness: 210, damping: 17 }}><path d="M52 142c6-34 50-50 108-50s102 16 108 50z" fill="#5a655f" /><path d="M150 92a10 10 0 0 1 20 0" fill="none" stroke="#17191c" strokeWidth="8" /></motion.g>
      <path d="M62 142c14-26 60-34 98-34s84 8 98 34z" fill={ok ? "#e6fb8a" : "#c9cfb6"} />
      <path d="M44 142h232l-16 118a26 26 0 0 1-26 22H86a26 26 0 0 1-26-22z" fill="#3a4043" /><path d="M44 142h232l-3 22H47z" fill="#17191c" /><path d="M76 176l9 84" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
      <motion.g initial={false} animate={{ scale: ok ? 0 : 1, rotate: ok ? 20 : -8 }} transition={{ type: "spring", stiffness: 420, damping: 16 }} style={{ originX: "160px", originY: "216px" }}><rect x="72" y="188" width="176" height="56" rx="6" fill="#fff" stroke="#b3341f" strokeWidth="5" /><text x="160" y="223" textAnchor="middle" fontSize="17" fontWeight="800" fill="#b3341f">{t("Food for Disposal")}</text></motion.g>
    </svg>
  );
}

function Safety() {
  const [temp, setTemp] = useState(72), ok = temp >= 60, was = useRef(ok);
  useEffect(() => { if (was.current !== ok) { play(ok ? "bell" : "trouble"); was.current = ok; } }, [ok]);
  return (
    <motion.section animate={{ backgroundColor: ok ? "#e6ece7" : "#b3341f", color: ok ? "#17191c" : "#ffffff" }} transition={{ duration: .35 }} className="rounded-[2rem] py-20">
      <div className="mx-auto grid max-w-[78rem] items-center gap-10 px-5 md:grid-cols-[1fr_24rem] md:px-10">
        <div>
          <h2 className="wide max-w-[15ch] text-[clamp(2.1rem,4.4vw,4.2rem)] leading-none">{t("Safety isn't up to the AI")}</h2>
          <p className="mt-4 max-w-[52ch] text-xl leading-snug">{t("Let the food cool. At one point the rules take over, and nothing the AI says can change it.")}</p>
          <p className={`wide figures mt-8 text-[clamp(4rem,11vw,9rem)] leading-none`}>{temp} °C</p>
          <label className="mt-4 block max-w-xl font-semibold"><span className="sr-only">{t("Temperature, °C")}</span>
            <input type="range" min={30} max={85} value={temp} onChange={(e) => setTemp(Number(e.target.value))} aria-valuetext={`${temp} °C`} className="heat w-full" style={{ ["--at" as string]: `${((temp - 30) / 55) * 100}%` }} />
            <span className="figures relative mt-1 block h-6 text-base"><span className="absolute -translate-x-1/2" style={{ left: `${(30 / 55) * 100}%` }}>60 °C</span></span>
          </label>
          <p aria-live="polite" className="mt-3 min-h-16 max-w-[46ch] text-xl leading-snug font-semibold">{ok ? t("Safe to deliver. A named supervisor has signed for it, and a probe watches it on the way.") : t("Stopped. The delivery is cancelled, the shelter is told, and the food is sent to composting or biogas.")}</p>
        </div>
        <Pot temp={temp} ok={ok} />
      </div>
    </motion.section>
  );
}

const SAID: Record<string, string> = {
  en: "We have about a hundred and fifty plates of veg pulao left at our hotel. Made at one, hot, in covered boxes",
  hi: "हमारे होटल में लगभग डेढ़ सौ प्लेट वेज पुलाव बचा है, दोपहर एक बजे बनाया था, ढके हुए डिब्बे में गर्म है",
  kn: "ನಮ್ಮ ಹೋಟೆಲ್‌ನಲ್ಲಿ ಸುಮಾರು ನೂರಾ ಐವತ್ತು ಪ್ಲೇಟ್ ವೆಜ್ ಪಲಾವ್ ಉಳಿದಿದೆ, ಮಧ್ಯಾಹ್ನ ಒಂದು ಗಂಟೆಗೆ ಮಾಡಿದ್ದು, ಮುಚ್ಚಿದ ಡಬ್ಬದಲ್ಲಿ ಬಿಸಿಯಾಗಿದೆ",
  ta: "எங்க ஹோட்டலில் சுமார் நூற்றைம்பது தட்டு வெஜ் புலாவ் மீதம் இருக்கு, மதியம் ஒரு மணிக்கு செய்தது, மூடிய டப்பாவில் சூடாக இருக்கு",
  te: "మా హోటల్‌లో సుమారు నూట యాభై ప్లేట్ల వెజ్ పులావ్ మిగిలింది, మధ్యాహ్నం ఒంటి గంటకు చేశాం, మూత పెట్టిన డబ్బాల్లో వేడిగా ఉంది",
  ml: "ഞങ്ങളുടെ ഹോട്ടലിൽ ഏകദേശം നൂറ്റമ്പത് പ്ലേറ്റ് വെജ് പുലാവ് ബാക്കിയുണ്ട്, ഉച്ചയ്ക്ക് ഒരു മണിക്ക് ഉണ്ടാക്കിയത്, അടച്ച പാത്രത്തിൽ ചൂടോടെ ഇരിക്കുന്നു",
  mr: "आमच्या हॉटेलमध्ये सुमारे दीडशे प्लेट व्हेज पुलाव उरला आहे, दुपारी एक वाजता बनवला, झाकलेल्या डब्यात गरम आहे",
  bn: "আমাদের হোটেলে প্রায় দেড়শো প্লেট ভেজ পোলাও বেঁচে আছে, দুপুর একটায় বানানো, ঢাকা দেওয়া বাক্সে গরম আছে",
};
const label = () => [[t("Food"), t("Vegetable pulao")], [t("Meals"), "150"], [t("Cooked at"), time(780)], [t("Kept"), t("Hot, covered")], [t("Type"), t("Vegetarian")]];

function Speak() {
  const site = language(), [picked, setPicked] = useState<string | null>(null), lang = picked ?? (site === "en" ? "kn" : site), [done, setDone] = useState(0), box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true, amount: .4 }), still = useReducedMotion(), said = SAID[lang];
  const glyphs = useMemo(() => ("Segmenter" in Intl ? Array.from(new Intl.Segmenter(lang, { granularity: "grapheme" }).segment(said), (x) => x.segment) : said.split(/(?<= )/)), [lang, said]);
  useEffect(() => {
    if (!seen) return;
    if (still) { setDone(1); return; }
    const run = animate(0, 1, { duration: 3.4, ease: "linear", onUpdate: setDone });
    return () => run.stop();
  }, [seen, still, lang]);
  return (
    <section className="rounded-[2rem] bg-turmeric py-20">
      <div ref={box} className="mx-auto grid max-w-[78rem] gap-10 px-5 md:grid-cols-[1.25fr_1fr] md:px-10">
        <div>
          <h2 className="wide max-w-[14ch] text-[clamp(2.1rem,4.4vw,4.2rem)] leading-none">{t("Say it the way you'd say it")}</h2>
          <p className="mt-4 max-w-[46ch] text-xl leading-snug">{t("A cook with full hands can just talk. FoodRelay fills in the label, and asks only for what's missing.")}</p>
          <div className="mt-7 flex flex-wrap gap-2" role="group" aria-label={t("Language")}>{LANGUAGES.map((x) => <button key={x.code} lang={x.code} aria-pressed={x.code === lang} onClick={() => { setDone(0); setPicked(x.code); }} className={`min-h-11 rounded-full px-4 text-lg ${x.code === lang ? "bg-brinjal text-white" : "bg-white/60 hover:bg-white"}`}>{x.name}</button>)}</div>
          <p lang={lang} className="mt-6 min-h-[7.5em] max-w-[24ch] text-[clamp(1.6rem,2.7vw,2.4rem)] leading-tight">{glyphs.slice(0, Math.round(done * glyphs.length)).join("")}</p>
        </div>
        <div className="ticket self-center"><div className="ticket-paper px-7 pt-8 pb-12">
          <dl className="grid gap-4">{label().map(([k, v], i) => { const on = done > .16 + i * .17; return <div key={k} className="grid grid-cols-[6.5rem_1fr] items-baseline border-b-[1.5px] border-dashed border-ink/25 pb-2 text-lg"><dt>{k}</dt><dd className="min-h-8 text-2xl leading-tight font-medium"><AnimatePresence>{on && <motion.span key={v} initial={{ opacity: 0, scale: 1.25 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 380, damping: 20 }} className="inline-block origin-left">{v}</motion.span>}</AnimatePresence></dd></div>; })}</dl>
          <p className={`mt-5 text-lg leading-snug font-semibold transition-opacity ${done >= 1 ? "" : "opacity-0"}`}>{t("Next question: what temperature is it now?")}</p>
        </div></div>
      </div>
    </section>
  );
}

function Finish() {
  return (
    <section className="on-leaf rounded-[2rem] bg-ink py-24 text-white">
      <div className="mx-auto max-w-[78rem] px-5 md:px-10">
        <h2 className="wide max-w-[14ch] text-[clamp(2.4rem,6vw,5.6rem)] leading-[1.02]">{t("Now try to stop it.")}</h2>
        <p className="mt-5 max-w-[50ch] text-xl leading-snug">{t("You get a wedding hall in Mysuru, six drivers, six shelters and 90 minutes. Cancel people, close shelters, block roads. See how many of the 500 meals still arrive.")}</p>
        <Start className="mt-8">{t("Start a live rescue")}</Start>
        <p className="mt-16 max-w-[68ch] leading-snug text-white/80">{t("The world wasted 1.05 billion tonnes of food in 2022, while 783 million people went hungry")} (<a className="underline underline-offset-2" href="https://www.unep.org/en/news-and-stories/press-release/world-squanders-over-1-billion-meals-day-un-report" target="_blank" rel="noreferrer">UNEP, 2024</a>). {t("The van scene at the top of this page is scripted; the live rescue is where the AI decides. Every person and organisation is invented.")} © <a className="underline underline-offset-2" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</p>
      </div>
    </section>
  );
}

export function SoundButton({ bar = false }: { bar?: boolean }) {
  const [on, toggle] = useSound();
  return (
    <button onClick={toggle} aria-pressed={on} aria-label={on ? t("Turn sound off") : t("Turn sound on")} title={on ? t("Turn sound off") : t("Turn sound on")} className={`btn px-3 ${bar ? "btn-bar" : "btn-plain"}`}>
      <svg width="20" height="18" viewBox="0 0 20 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 6.5h3L9.5 3v12L5 11.5H2z" fill="currentColor" />{on ? <path d="M13 6a4 4 0 0 1 0 6M15.5 3.5a7.5 7.5 0 0 1 0 11" /> : <path d="M13.5 6.5l5 5M18.5 6.5l-5 5" />}</svg>
    </button>
  );
}

export function Landing() {
  useLanguage();
  useEffect(() => { call("/api/health").catch(() => undefined); }, []); // wakes a sleeping free server while people read
  return (
    <div className="bg-sage p-3">
      <nav aria-label={t("Main menu")} className="on-leaf fixed inset-x-5 top-5 z-50 mx-auto flex max-w-[90rem] items-center justify-between gap-2 rounded-[1.6rem] bg-ink py-2 pr-2 pl-4"><Logo light /><div className="flex items-center gap-2"><LanguagePicker dark /><SoundButton bar /><Link href="/help" className="btn btn-bar max-md:hidden">{t("Step-by-step demo")}</Link><Link href="/start" className="btn btn-main max-sm:hidden">{t("Start a rescue")}</Link></div></nav>
      <main className="grid gap-3 [&>*]:min-w-0"><Hero /><Failures /><Decide /><Safety /><Speak /><Finish /></main>
    </div>
  );
}
