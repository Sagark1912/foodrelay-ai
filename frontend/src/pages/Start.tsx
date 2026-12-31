import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { warmCity } from "../city/warm";
import { Message } from "../components/Shell";
import { server, t } from "../i18n";
import { call } from "../lib/api";

export function Start() {
  const [, go] = useLocation();
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const asked = useRef(-1);
  useEffect(() => { warmCity(); import("./Control").catch(() => undefined); }, []);
  useEffect(() => {
    if (asked.current === round) return;
    asked.current = round;
    setError("");
    const t = window.setTimeout(() => setSlow(true), 2500);
    call<{ id: string }>("/api/sessions", {}).then(({ id }) => go(`/r/${id}`, { replace: true })).catch((e) => setError(e.message)).finally(() => window.clearTimeout(t));
  }, [round, go]);
  if (error) return <Message title={t("The rescue couldn't start")}><p>{server(error)}</p><button className="btn btn-main justify-self-start" onClick={() => setRound(round + 1)}>{t("Reload")}</button></Message>;
  return <Message title={t("Setting up a rescue in Mysuru")}><p role="status">{slow ? t("The server was asleep and is waking up. This can take up to a minute the first time.") : t("This takes a moment.")}</p></Message>;
}
