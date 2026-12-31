import { useEffect, useState } from "react";
import { Qr } from "../components/Qr";
import { clock, language, server, t } from "../i18n";
import { call, useRescue } from "../lib/api";
import { time } from "../lib/format";

interface Data {
  donation: { id: string; status: string; signed_by: string; signed_at: number | null; deadline: number | null; temp_c: number | null; storage: string | null };
  label: [string, string][]; record: [string, string][]; readings: { at: number; lot_id: string; temp_c: number | null; source: string }[];
  journey: { meals: number; to: string; by: string; status: string; reason: string; picked_up_at: number | null; delivered_at: number | null; received: number | null; temp: number | null }[];
  disposals: { meals: number; to: string; reason: string; at: number }[];
}

export function Passport({ id }: { id: string }) {
  const { sid, state } = useRescue();
  const [data, setData] = useState<Data | null>(null);
  const [bad, setBad] = useState("");
  const stamp = state.drops.map((d) => d.status).join() + state.donations.map((d) => d.status).join() + state.disposals.length;
  useEffect(() => { call<Data>(`/api/s/${sid}/passport/${id}`).then(setData).catch((e) => setBad(e.message)); }, [sid, id, stamp]);
  if (!data) return <main className="p-6 text-lg" role="status">{server(bad) || t("This takes a moment.")}</main>;
  const url = `${location.origin}/r/${sid}/passport/${id}`;
  const save = () => {
    const rows = [["Field", "Value"], ...data.record].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["\ufeff" + rows], { type: "text/csv" })), download: `${id}-schedule-2-record.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const temps = data.readings.filter((r) => r.temp_c != null).map((r) => r.temp_c!);
  return (
    <main className="grid gap-5 pb-6 lg:grid-cols-[24rem_1fr]">
      <section>
        <h2 className="mb-3 hidden text-2xl print:block">{t("Food passport")} {id}</h2>
        <div className="ticket"><div className="ticket-paper px-5 pt-5 pb-8">
          <dl className="grid gap-2">{data.label.map(([k, v]) => <div key={k} className="grid grid-cols-[6.5rem_1fr] leading-snug"><dt className="text-ink-soft">{t(k)}</dt><dd className="font-semibold">{clock(v).split(", ").map(server).join(", ")}</dd></div>)}</dl>
          <div className="dash mt-4 flex items-center gap-4 pt-4"><Qr text={url} size={120} label={t("Food passport")} /><p className="leading-snug">{t("Scan to see where this food has been and who signed for it.")}</p></div>
        </div></div>
        <p className="mt-3 text-sm leading-snug text-ink-soft">{t("Food name, source, dates and vegetarian mark are the label fields in FSSAI regulation 6(3). Allergens are this network's own addition.")}</p>
        <div className="no-print mt-3 flex flex-wrap gap-2"><button className="btn btn-leaf" onClick={() => window.print()}>{t("Print the label")}</button><button className="btn btn-plain" onClick={save}>{t("Download the record")}</button></div>
      </section>
      <div className="grid content-start gap-8">
        <section><h2 className="mb-2 text-2xl">{t("Where it went")}</h2>
          <ol className="grid gap-3">
            <li className="leading-snug">{data.donation.signed_by ? `${time(data.donation.signed_at)}: ${data.donation.status === "blocked" ? t("Stopped") : t("Signed off by {name}", { name: data.donation.signed_by })}` : t("Not signed off yet")}</li>
            {data.journey.map((j, i) => <li key={i} className={`leading-snug ${j.status === "cancelled" ? "text-ink-soft" : ""}`}><b>{t("{who} takes {n} to {place}", { who: server(j.by), n: j.received ?? j.meals, place: server(j.to) })}.</b> {j.status === "cancelled" ? `${server(j.reason)}.` : [j.picked_up_at ? t("Collected at {time}.", { time: time(j.picked_up_at) }) : t("Not collected yet."), j.delivered_at && t("Confirmed by QR code at {time}.", { time: time(j.delivered_at) }), j.temp && `${j.temp.toFixed(1)} °C.`].filter(Boolean).join(" ")}</li>)}
            {data.disposals.map((d, i) => <li key={`d${i}`} className="leading-snug font-semibold text-kumkum">{time(d.at)}: {t("{n} meals marked Food for Disposal and sent to {place}", { n: d.meals, place: server(d.to) })}. {server(d.reason)}.</li>)}
          </ol>
          {temps.length > 0 && <p className="mt-3 leading-snug">{t("{n} temperature readings on the way, from {high} °C down to {low} °C.", { n: data.readings.length, high: Math.max(...temps), low: Math.min(...temps) })}</p>}
        </section>
        <section><h2 className="mb-2 text-2xl">{t("Surplus food record")}</h2>
          <p className="mb-3 leading-snug text-ink-soft">{t("The twelve entries FSSAI's Schedule II asks donors and distributors to keep.")}{language() !== "en" && ` ${t("Kept in English, to match the official form.")}`}</p>
          <table lang="en" className="w-full border-collapse text-left leading-snug"><tbody>{data.record.map(([k, v], i) => <tr key={k} className="border-t border-steel-dark/60 align-top"><td className="figures w-8 py-2 text-ink-soft">{i + 1}</td><th className="w-2/5 py-2 pr-4 font-medium">{k}</th><td className="py-2 font-semibold">{v}</td></tr>)}</tbody></table>
        </section>
      </div>
    </main>
  );
}
