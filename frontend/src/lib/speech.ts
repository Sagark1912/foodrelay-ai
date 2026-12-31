import { useEffect, useRef, useState } from "react";
import { call } from "./api";

type Recogniser = { lang: string; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onerror: (e: { error: string }) => void; onend: () => void };

/** Browser speech recognition where it exists; otherwise a short recording that the server transcribes. */
export function useSpeech(sid: string, language: string, onText: (text: string) => void, onError: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState("");
  const stopper = useRef<() => void>(() => undefined);
  useEffect(() => () => stopper.current(), []);

  const w = window as unknown as Record<string, new () => Recogniser>;
  const Native = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  const supported = !!Native || !!navigator.mediaDevices?.getUserMedia;

  async function start() {
    setPartial("");
    if (Native) {
      const r = new Native();
      r.lang = language;
      r.interimResults = true;
      let finished = "";
      r.onresult = (e) => {
        const all = Array.from(e.results);
        finished = all.filter((x) => x.isFinal).map((x) => x[0].transcript).join(" ");
        setPartial(all.map((x) => x[0].transcript).join(" "));
      };
      r.onerror = (e) => onError(e.error === "not-allowed" ? "Microphone access is off. Allow it in the browser, or type instead."
        : e.error === "no-speech" ? "Nothing was heard. Try again, closer to the microphone." : "Speech isn't working here. Type instead.");
      r.onend = () => { setListening(false); setPartial(""); if (finished.trim()) onText(finished.trim()); };
      stopper.current = () => r.abort();
      r.start();
      setListening(true);
      return () => r.stop();
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onError("Microphone access is off. Allow it in the browser, or type instead.");
      return;
    }
    const rec = new MediaRecorder(stream);
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setListening(false);
      const form = new FormData();
      form.append("audio", new Blob(parts, { type: rec.mimeType }), "speech.webm");
      try {
        const { text } = await call<{ text: string }>(`/api/s/${sid}/transcribe?language=${language}`, form, "POST");
        if (text) onText(text); else onError("Nothing was heard. Try again, closer to the microphone.");
      } catch (e) { onError((e as Error).message); }
    };
    rec.start();
    setListening(true);
    const limit = window.setTimeout(() => rec.state === "recording" && rec.stop(), 30000);
    stopper.current = () => { window.clearTimeout(limit); stream.getTracks().forEach((t) => t.stop()); };
    return () => rec.state === "recording" && rec.stop();
  }

  const end = useRef<(() => void) | undefined>(undefined);
  return {
    listening, partial, supported,
    toggle: async () => { if (listening) end.current?.(); else end.current = (await start()) as (() => void) | undefined; },
  };
}

export function speak(text: string, language: string): void {
  const s = window.speechSynthesis;
  if (!s) return;
  s.cancel();
  const voice = s.getVoices().find((v) => v.lang.replace("_", "-").startsWith(language.slice(0, 2)));
  if (!voice && !language.startsWith("en")) return; // reading Kannada with an English voice helps nobody
  const u = new SpeechSynthesisUtterance(text);
  u.lang = language;
  if (voice) u.voice = voice;
  s.speak(u);
}
