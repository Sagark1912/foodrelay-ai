import { MotionConfig } from "motion/react";
import { Component, StrictMode, lazy, Suspense, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Link, Route, Switch } from "wouter";
import { Message, Provide } from "./components/Shell";
import { startLanguage, t, useLanguage } from "./i18n";
import "./index.css";
import { Landing } from "./pages/Landing";
import { Start } from "./pages/Start";

const Control = lazy(() => import("./pages/Control").then((m) => ({ default: m.Control })));
const Clock = lazy(() => import("./pages/Control").then((m) => ({ default: m.Clock })));
const Donate = lazy(() => import("./pages/Donate").then((m) => ({ default: m.Donate })));
const Shelters = lazy(() => import("./pages/Shelters").then((m) => ({ default: m.Shelters })));
const Prevent = lazy(() => import("./pages/Prevent").then((m) => ({ default: m.Prevent })));
const AdaptionCenter = lazy(() => import("./pages/AdaptionCenter").then((m) => ({ default: m.AdaptionCenter })));
const Help = lazy(() => import("./pages/Help").then((m) => ({ default: m.Help })));
const Passport = lazy(() => import("./pages/Passport").then((m) => ({ default: m.Passport })));
const VolunteerPhone = lazy(() => import("./pages/Phone").then((m) => ({ default: m.VolunteerPhone })));
const ShelterPhone = lazy(() => import("./pages/Phone").then((m) => ({ default: m.ShelterPhone })));
const Box = lazy(() => import("./pages/Phone").then((m) => ({ default: m.Box })));

/** If something breaks, say so and offer a way on, instead of leaving a blank page. */
class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return <Message title={t("Something went wrong on this page")}><button className="btn btn-main justify-self-start" onClick={() => location.reload()}>{t("Reload")}</button></Message>;
  }
}

function App() {
  useLanguage(); // redraws every page when the language changes
  return (
    <Suspense fallback={null}>
      <Switch>
        <Route path="/"><Landing /></Route>
        <Route path="/help"><Help /></Route>
        <Route path="/start"><Start /></Route>
        <Route path="/r/:sid/volunteer/:id">{(p) => <Provide sid={p.sid}><VolunteerPhone id={p.id} /></Provide>}</Route>
        <Route path="/r/:sid/shelter/:id">{(p) => <Provide sid={p.sid}><ShelterPhone id={p.id} /></Provide>}</Route>
        <Route path="/r/:sid/box/:token">{(p) => <Provide sid={p.sid}><Box token={p.token} /></Provide>}</Route>
        <Route path="/r/:sid/*?">{(p) => (
          <Provide sid={p.sid} nav right={<Clock />}>
            <Suspense fallback={null}>
              <Switch>
                <Route path="/r/:sid"><Control /></Route>
                <Route path="/r/:sid/donate"><Donate /></Route>
                <Route path="/r/:sid/shelters"><Shelters /></Route>
                <Route path="/r/:sid/prevent"><Prevent /></Route>
                <Route path="/r/:sid/adaption"><AdaptionCenter /></Route>
                <Route path="/r/:sid/passport/:id">{(q) => <Passport id={q.id} />}</Route>
                <Route><main /></Route>
              </Switch>
            </Suspense>
          </Provide>
        )}</Route>
        <Route><Message title={t("This page doesn't exist")}><Link href="/start" className="btn btn-main justify-self-start">{t("Start a rescue")}</Link></Message></Route>
      </Switch>
    </Suspense>
  );
}

startLanguage().finally(() => createRoot(document.getElementById("root")!).render(<StrictMode><MotionConfig reducedMotion="user"><Safe><App /></Safe></MotionConfig></StrictMode>));
