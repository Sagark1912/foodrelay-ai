import { useEffect, type ReactNode } from "react";
import { Link } from "wouter";
import { Icon } from "../components/Icons";
import { Logo } from "../components/Shell";
import { t, useLanguage } from "../i18n";

interface Stop { id: string; title: string; time: string; pic: string; alt: string; tall?: boolean; todo: string[]; see: string[]; ai: string }

const TOUR: Stop[] = [
  { id: "sign", title: "Check the food and sign it off", time: "20 seconds", pic: "1-signoff", alt: "Mission control before the start, with the food safety checks on the right",
    todo: ["Press Start a live rescue. A wedding hall in Mysuru has 500 meals of vegetable pulao left.", "Read the checks on the right: how it was packed, its temperature and its time limit.", "Press Sign off and start the rescue."],
    see: ["Each check shows a tick and the rule behind it.", "Nothing moves until a named supervisor signs."], ai: "Nothing yet. No AI can approve food here, on purpose." },
  { id: "plan", title: "Watch the AI choose a plan", time: "10 seconds", pic: "2-plan", alt: "Four delivery tickets and the agent's table of plans",
    todo: ["Wait a few seconds for the tickets to drop.", "Look at the plan table under Agent decisions. Point at a row to see its routes on the map."],
    see: ["One ticket for each delivery: how many meals, who drives, where to, and when it is due.", "The chosen plan is highlighted, with the reason in plain words."], ai: "Adaption compares up to three plans that code has already checked for safety, room and time. It picks one and explains why." },
  { id: "cancel", title: "Cancel a driver, then approve the new plan", time: "30 seconds", pic: "3-approve", alt: "The approval card with the old plan beside the new plan",
    todo: ["Press Volunteer cancels. You can also pull a ticket down until it tears off.", "Compare Before with New plan.", "Press Approve the new plan, or choose another checked plan below it."],
    see: ["180 meals lose their driver, and a new plan appears in a few seconds.", "Drivers and shelters are asked only after you approve."], ai: "Adaption sees what broke, who is free and how much time is left, then proposes a new plan. A person decides." },
  { id: "cold", title: "Let the food go cold", time: "30 seconds", pic: "4-cold", alt: "Safety rules stopping 130 meals that fell to 54 degrees",
    todo: ["Wait until a ticket says On the road.", "Press Food goes cold."],
    see: ["Rules stop that food at once, because it fell below 60 °C.", "Those meals go to composting or biogas, never to people."], ai: "It can't overrule the safety stop. It only arranges where the food goes and explains why." },
  { id: "donate", title: "Donate food in your own words", time: "30 seconds", pic: "5-donate", alt: "The donation page after Adaption filled in the form",
    todo: ["Open Donate food.", "Type a sentence such as: We have 150 plates of veg pulao, made at 1 pm, hot, in covered boxes. Then press Add.", "Or press Speak and say it. Kannada, Hindi and five more Indian languages work too."],
    see: ["The form fills itself in, and a line says which AI read it.", "It asks only for what you left out, such as the temperature."], ai: "Adaption turns the sentence into a form. Code throws away any temperature you didn't say, and never accepts silence as \"no allergens\"." },
  { id: "proof", title: "See the proof", time: "20 seconds", pic: "6-adaption", alt: "The Adaption Intelligence Center with recorded requests",
    todo: ["Open Adaption AI.", "Press Send a test request."],
    see: ["Every request made by this server: the model, the job, the time it took and whether it worked.", "How Adaption compared with fixed rules in our tests."], ai: "These are recorded from real requests. Nothing here is made up, and your words are never stored on this page." },
];

const BREAK = [["Volunteer cancels", "A driver who hasn't collected the food drops out.", "Their meals need a new driver."], ["Vehicle breaks down", "A van stops, sometimes with food on board.", "Other drivers are sent to the roadside."], ["Shelter closes", "A shelter can't take food any more.", "Meals on the way are sent somewhere else."],
  ["Traffic jam", "Press it, then click a road on the map.", "Late deliveries are planned again. If all are still on time, nothing changes."], ["No answer", "A driver's phone goes silent.", "After five minutes, silence counts as no."], ["Food goes cold", "Food on the road falls to 54 °C.", "Rules stop it at once."], ["Probe fails", "The thermometer in the box stops working.", "The shelter must measure the food by hand."]];

const SCREEN = [["Lime ticket", "Waiting for the driver or shelter to answer"], ["White ticket", "Agreed, and under way"], ["Green ticket", "Delivered and confirmed by the shelter"], ["Pink ticket", "Cancelled, with the reason"], ["Bowls on the map", "Shelters. They fill up as meals arrive"], ["Bar under the map", "Time used, each arrival, and 10 minutes kept free at the end"], ["Speed", "30× means 30 minutes pass in one. It slows down when you have something to decide"], ["Ask me before changing plans", "Untick it, and the agent acts without waiting for you"]];

const ASKED = [["The first page says the server is waking up. Is it broken?", "No. The free server sleeps when nobody visits. It takes up to a minute to wake, once."], ["Are these real people and shelters?", "No. Every person, shelter and donation is invented. The roads, driving times, safety rules and AI decisions are real."],
  ["What happens if the AI goes down?", "Fixed backup rules finish the rescue with the same limits, and the screen says that rules decided."], ["Can the AI send unsafe food to people?", "The AI can't approve food, extend a time limit or mark a delivery as done. Code refuses any plan that breaks a rule. But software can't guarantee that food is safe, so a person signs for it."],
  ["Is Adaption better than simple rules?", "At reading donations, yes: 55 of 55 details right in our invented tests, against 38 for rules. At planning, they tied, with 5,940 of 6,000 meals each."], ["Did you train a model?", "No. We ran Adaptive Data once on 60 invented examples, checked the result and didn't use it, because it was in the wrong format."],
  ["Can I break something?", "Please try. Every visitor gets a separate rescue, and Start a new rescue gives you a fresh one."]];

const Part = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => <section id={id} className="scroll-mt-28 rounded-[2rem] bg-steel p-5 sm:p-8"><h2 className="title">{title}</h2>{children}</section>;
const List = ({ rows }: { rows: string[] }) => <ul className="mt-1.5 grid list-disc gap-1.5 pl-5 leading-snug">{rows.map((r) => <li key={r}>{r}</li>)}</ul>;

/** A detailed walk through the app. In English for now; the app itself speaks eight languages. */
export function Help() {
  useLanguage();
  useEffect(() => { document.title = "Demo and help: FoodRelay AI"; return () => { document.title = "FoodRelay AI"; }; }, []);
  return (
    <div className="min-h-dvh bg-sage p-3">
      <nav aria-label={t("Main menu")} className="on-leaf sticky top-3 z-50 flex items-center justify-between gap-2 rounded-[1.6rem] bg-ink py-2 pr-2 pl-4 text-white"><Link href="/" aria-label={t("FoodRelay AI, front page")}><Logo light /></Link><Link href="/start" className="btn btn-main">{t("Start a rescue")}</Link></nav>
      <main lang="en" className="mt-3 grid gap-3">
        <header className="rounded-[2rem] bg-ink p-6 text-white sm:p-10">
          <h1 className="wide max-w-[16ch] text-[clamp(2.2rem,5vw,4.4rem)] leading-[1.04]">See the whole demo in three minutes</h1>
          <p className="mt-4 max-w-[60ch] text-lg leading-snug">FoodRelay finishes a food rescue when a driver cancels, a van breaks down or a shelter closes. Adaption plans it, code keeps it safe, and a person approves changes. Follow these six steps in the live app, or just read along.</p>
          <ol className="mt-6 flex flex-wrap gap-2">{TOUR.map((s, i) => <li key={s.id}><a href={`#${s.id}`} className="grid min-h-11 place-items-center rounded-full bg-white/12 px-4 hover:bg-white/22">{i + 1}. {s.title}</a></li>)}</ol>
          <p className="mt-6"><a href="/start" target="_blank" rel="noreferrer" className="on-leaf btn min-h-12 bg-turmeric px-6 text-lg text-ink hover:bg-white">Open the live app in a new tab<Icon name="play" size={18} /></a></p>
        </header>
        {TOUR.map((s, i) => (
          <section key={s.id} id={s.id} className="grid scroll-mt-28 items-start gap-6 rounded-[2rem] bg-steel p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            <div><p className="text-ink-soft">Step {i + 1} of {TOUR.length}, about {s.time}</p><h2 className="title mt-1">{s.title}</h2>
              <h3 className="mt-5 text-lg">Do this</h3><List rows={s.todo} /><h3 className="mt-4 text-lg">You will see</h3><List rows={s.see} />
              <div className="mt-5 rounded-xl bg-turmeric p-4"><h3 className="flex items-center gap-2 text-base"><Icon name="brain" size={20} />What the AI does here</h3><p className="mt-1 leading-snug">{s.ai}</p></div></div>
            <a href={`/help/${s.pic}.jpg`} target="_blank" rel="noreferrer" aria-label={`Open the picture larger: ${s.alt}`}><img src={`/help/${s.pic}.jpg`} alt={s.alt} width={1280} height={800} loading="lazy" className="h-auto w-full rounded-xl shadow-ticket" /></a>
          </section>))}
        <Part id="break" title="Every way to break it">
          <p className="mt-2 max-w-[65ch] leading-snug text-ink-soft">These buttons sit above the map. A grey one can't happen yet; for example, food can't go cold before it is on the road.</p>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{BREAK.map(([a, b, c]) => <div key={a} className="rounded-xl bg-white p-4 leading-snug"><h3 className="text-lg">{a}</h3><p className="mt-1">{b}</p><p className="mt-1 text-ink-soft">{c}</p></div>)}</div>
        </Part>
        <Part id="screen" title="How to read the screen">
          <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">{SCREEN.map(([a, b]) => <div key={a}><dt className="font-semibold">{a}</dt><dd className="leading-snug">{b}</dd></div>)}</dl>
        </Part>
        <section id="phone" className="grid scroll-mt-28 items-center gap-6 rounded-[2rem] bg-steel p-5 sm:p-8 md:grid-cols-[15rem_minmax(0,1fr)]">
          <img src="/help/7-phone.jpg" alt="The driver's page on a phone" width={390} height={780} loading="lazy" className="mx-auto h-auto w-full max-w-60 rounded-xl shadow-ticket" />
          <div><h2 className="title">Take over with your phone</h2>
            <List rows={["Click a ticket on the big screen. A QR code appears.", "Scan it with your phone's camera. You are now that driver, or that shelter.", "Press I can't make it, and watch the big screen plan again.", "The shelter scans the driver's code to confirm. Until then, nothing counts as delivered."]} />
            <p className="mt-3 max-w-[60ch] leading-snug text-ink-soft">Each phone can use its own language. While your phone page is open, the demo stops answering for that person.</p></div>
        </section>
        <section id="passport" className="grid scroll-mt-28 items-start gap-6 rounded-[2rem] bg-steel p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          <div><h2 className="title">Follow the food afterwards</h2><p className="mt-3 leading-snug">Food passport shows who signed, who drove, when each box was confirmed, and the twelve-entry record that India's food safety regulations ask for. You can print the label or download the record.</p><p className="mt-3 leading-snug">Shelters shows who has waited longest. Prevent waste forecasts leftovers and tells kitchens how much less to cook, using invented history.</p></div>
          <img src="/help/8-passport.jpg" alt="The food passport with the label and record" width={1280} height={800} loading="lazy" className="h-auto w-full rounded-xl shadow-ticket" />
        </section>
        <Part id="questions" title="Questions">
          <div className="mt-4 grid gap-2">{ASKED.map(([q, a]) => <details key={q} className="rounded-xl bg-white px-4 py-3"><summary className="cursor-pointer text-lg leading-snug">{q}</summary><p className="mt-2 max-w-[75ch] leading-snug">{a}</p></details>)}</div>
        </Part>
        <footer className="flex flex-wrap items-center justify-between gap-4 rounded-[2rem] bg-turmeric p-6 sm:p-8"><p className="title">Now try to stop it.</p><span className="flex flex-wrap gap-2"><a className="btn btn-plain" href="https://github.com/Sagark1912/foodrelay-ai" target="_blank" rel="noreferrer">See the code</a><Link href="/start" className="btn btn-main">{t("Start a live rescue")}</Link></span></footer>
      </main>
    </div>
  );
}
