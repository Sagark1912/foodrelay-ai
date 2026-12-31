import type { ReactNode } from "react";
import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { LanguagePicker, language, server, t } from "../i18n";
import { Icon, type IconName } from "./Icons";
import { RescueContext, call, useLive } from "../lib/api";

export function Logo({ light = false }: { light?: boolean }) {
  return <span className={`flex items-center gap-2 ${light ? "text-white" : ""}`}><img src="/leaf.svg" alt="" width="28" height="28" /><span className="latin text-xl leading-none font-semibold whitespace-nowrap">FoodRelay AI</span></span>;
}

export function Notice({ text }: { text: string }) {
  return <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[2000] flex justify-center px-4">
    {text && <p className="pointer-events-auto max-w-lg rounded-lg bg-ink px-4 py-3 leading-snug font-medium text-white shadow-ticket">{server(text)}</p>}
  </div>;
}

/** A headline with small icons set into the line, where {a} and {b} stand in the sentence. */
function Headline({ text, icons }: { text: string; icons: [IconName, IconName] }) {
  return <>{text.split(/([\u0001\u0002])/).map((part, i) => part === "\u0001" || part === "\u0002"
    ? <span key={i} className={`mx-1 inline-grid h-[.8em] w-[1.3em] place-items-center rounded-full align-[-.06em] ${part === "\u0002" ? "bg-turmeric" : "bg-white"}`}><Icon name={icons[part === "\u0001" ? 0 : 1]} size={20} /></span> : part)}</>;
}

export function Message({ title, children }: { title: string; children: ReactNode }) {
  return <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6"><Logo /><h1 className="text-3xl">{title}</h1><div className="grid gap-4 text-lg leading-snug">{children}</div></main>;
}

export function Provide({ sid, nav, right, children }: { sid: string; nav?: boolean; right?: ReactNode; children: ReactNode }) {
  const live = useLive(sid), [where] = useLocation(), now = language(), theirs = live.state?.language;
  // the AI writes its reasons in the language of the big screen
  useEffect(() => { if (nav && theirs && theirs !== now) call(`/api/s/${sid}/language`, { language: now }).catch(() => undefined); }, [nav, sid, now, theirs]);
  if (live.gone) return <Message title={t("This rescue has ended")}><p>{t("Demo rescues are kept for 30 days. Start a new one to continue.")}</p><Link href="/start" className="btn btn-main justify-self-start">{t("Start a new rescue")}</Link></Message>;
  if (!live.state) return <Message title={live.offline ? t("Can't reach the server") : t("Opening the rescue")}><p>{live.offline ? t("Check your connection, then reload the page.") : t("This takes a moment.")}</p>{live.offline && <button className="btn btn-main justify-self-start" onClick={() => location.reload()}>{t("Reload")}</button>}</Message>;
  const base = `/r/${sid}`, donations = live.state.donations, food = donations[donations.length - 1]?.id;
  const links: [string, string, IconName][] = [["", t("Mission control"), "control"], ["/donate", t("Donate food"), "donate"], ["/shelters", t("Shelters"), "shelters"], ["/prevent", t("Prevent waste"), "prevent"]];
  if (food) links.push([`/passport/${food}`, t("Food passport"), "passport"]);
  links.push(["/adaption", t("Adaption AI"), "brain"]);
  const is = (path: string) => where === base + path || (path.startsWith("/passport") && where.startsWith(`${base}/passport`));
  const page = links.find(([path]) => is(path));
  const title = where === base ? <Headline text={t("Getting good {a} food to {b} people in time", { a: "\u0001", b: "\u0002" })} icons={["meal", "spark"]} />
    : where.startsWith(`${base}/shelters`) ? t("Who needs food most") : where.startsWith(`${base}/prevent`) ? t("Surplus expected soon") : where.startsWith(`${base}/adaption`) ? t("Adaption Intelligence Center") : where.startsWith(`${base}/passport`) ? `${t("Food passport")} ${where.split("/").pop()}` : page?.[1] ?? t("This page doesn't exist");
  if (!nav) return (
    <RescueContext.Provider value={live}>
      <header className="on-leaf m-2.5 flex items-center justify-between gap-2 rounded-xl bg-brinjal px-4 py-2.5"><Logo light /><LanguagePicker dark /></header>
      {live.offline && <Offline />}
      {children}
      <Notice text={live.notice} />
    </RescueContext.Provider>
  );
  return (
    <RescueContext.Provider value={live}>
      <div className="min-h-dvh bg-sage p-2 sm:p-3 lg:p-4 print:bg-white print:p-0">
        <div className="flex min-h-[calc(100dvh-1rem)] gap-4 rounded-[2rem] bg-steel p-3 sm:min-h-[calc(100dvh-1.5rem)] lg:min-h-[calc(100dvh-2rem)] print:bg-white">
          {/* The same links as the tabs, for the mouse only, so keyboards and screen readers meet each one once. */}
          <div aria-hidden="true" className="no-print sticky top-3 hidden h-[calc(100dvh-3.5rem)] min-h-[30rem] w-[4.75rem] shrink-0 flex-col items-center gap-2 rounded-[1.6rem] bg-ink py-4 text-white lg:flex">
            <Link href="/" tabIndex={-1} title={t("FoodRelay AI, front page")} className="mb-5 rounded-2xl bg-white/12 p-1.5"><img src="/leaf.svg" alt="" width="36" height="36" /></Link>
            {links.map(([path, label, icon]) => (
              <Link key={path} href={base + path} tabIndex={-1} className={`group relative grid h-12 w-12 place-items-center rounded-full transition-colors ${is(path) ? "bg-turmeric text-ink" : "text-white/80 hover:bg-white/14 hover:text-white"}`}>
                <Icon name={icon} /><span className="pointer-events-none absolute left-14 z-[1200] hidden rounded-full bg-ink px-3.5 py-2 text-sm leading-none font-medium whitespace-nowrap text-white shadow-ticket group-hover:block">{label}</span>
              </Link>
            ))}
            <span className="latin mt-auto rotate-180 text-sm font-medium tracking-wide text-white/70 [writing-mode:vertical-rl]">FoodRelay AI</span>
          </div>
          <div className="min-w-0 flex-1">
            <header className="no-print grid gap-3 pt-1 pb-3">
              <div className="on-leaf -mt-1 flex items-center justify-between rounded-xl bg-ink py-2 pr-2 pl-4 lg:hidden"><Link href="/" aria-label={t("FoodRelay AI, front page")}><Logo light /></Link><LanguagePicker dark /></div>
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <h1 className={`title min-w-[min(100%,18rem)] flex-1 lg:pl-1 ${where === base && live.state.started ? "brief" : ""}`}>{title}</h1>
                <div className="flex flex-wrap items-center gap-2 lg:ml-auto">{right}<LanguagePicker className="max-lg:hidden" />{!is("/donate") && <Link href={`${base}/donate`} className="btn btn-main max-sm:hidden"><Icon name="donate" size={18} />{t("Donate food")}</Link>}</div>
              </div>
              <nav aria-label={t("Main menu")} className="flex w-full gap-1.5 overflow-x-auto [scrollbar-width:none]">
                {links.map(([path, label]) => <Link key={path} href={base + path} aria-current={is(path) ? "page" : undefined} className={`grid min-h-11 shrink-0 place-items-center rounded-full px-5 text-[.95rem] leading-tight whitespace-nowrap transition-colors ${is(path) ? "bg-ink text-white" : "bg-white hover:bg-steel-light"}`}>{label}</Link>)}
              </nav>
            </header>
            {live.offline && <Offline />}
            {children}
          </div>
        </div>
      </div>
      <Notice text={live.notice} />
    </RescueContext.Provider>
  );
}

const Offline = () => <p role="status" className="mb-3 rounded-full bg-turmeric px-4 py-2 text-center font-medium">{t("Connection lost. Reconnecting; what you see may be out of date.")}</p>;
