"use client";

import { useEffect, useRef, useState } from "react";

type Result = { ok: boolean; message: string; needsConfirm?: boolean; itemId?: string };

/**
 * Push-to-talk → Web Speech API transcript → /api/commands → spoken + text reply.
 * External actions come back with needsConfirm; saying or tapping "confirm"
 * re-sends the same text with confirmed: true. Typed input uses the same path.
 */
export function VoiceConsole() {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [pending, setPending] = useState<string | undefined>();
  const recRef = useRef<SpeechRecognition | null>(null);

  useEffect(() => {
    const Ctor = (window as unknown as { SpeechRecognition?: typeof SpeechRecognition; webkitSpeechRecognition?: typeof SpeechRecognition }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: typeof SpeechRecognition }).webkitSpeechRecognition;
    if (!Ctor) {
      setSupported(false);
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-GB";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e: SpeechRecognitionEvent) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i]?.[0]?.transcript ?? "";
      setTranscript(text);
      if (e.results[e.results.length - 1]?.isFinal) void send(text);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    return () => rec.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function speak(text: string) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB";
    window.speechSynthesis.speak(u);
  }

  async function send(text: string, confirmed = false) {
    const t = text.trim();
    if (!t) return;
    const isConfirm = /^(confirm|yes,? confirm|confirmed|do it)$/i.test(t);
    const body = isConfirm && pending ? { text: pending, source: "voice", confirmed: true } : { text: t, source: "voice", confirmed };
    setLog((l) => [...l, `You: ${isConfirm && pending ? `confirm (${pending})` : t}`]);
    const res = await fetch("/api/commands", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json()) as { results?: Result[]; spoken?: string; unparsed?: string; error?: string };
    const needs = data.results?.find((r) => r.needsConfirm);
    setPending(needs ? body.text : undefined);
    const reply = data.spoken ?? data.error ?? "No reply";
    setLog((l) => [...l, `Hub: ${reply}`]);
    speak(reply);
  }

  function toggle() {
    const rec = recRef.current;
    if (!rec) return;
    if (listening) {
      rec.stop();
      return;
    }
    setTranscript("");
    rec.start();
    setListening(true);
  }

  return (
    <div>
      {!supported && <p className="muted">Speech recognition is not available in this browser. Typing still works.</p>}
      <button className={`ptt ${listening ? "listening" : ""}`} onClick={toggle} disabled={!supported}>
        {listening ? "Listening… tap to stop" : "Hold on. Tap to talk"}
      </button>
      <form
        className="row"
        style={{ marginTop: 10 }}
        onSubmit={(e) => {
          e.preventDefault();
          void send(transcript);
          setTranscript("");
        }}
      >
        <input type="text" value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder='e.g. "approve 2, snooze 3 till 4pm"' />
        <button type="submit">Send</button>
        {pending && <button type="button" className="primary" onClick={() => void send("confirm")}>Confirm</button>}
      </form>
      <pre style={{ marginTop: 12, minHeight: 120 }}>{log.join("\n") || "Say or type a command. External actions ask you to confirm."}</pre>
    </div>
  );
}
