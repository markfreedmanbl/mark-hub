"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ItemActions({ itemId, draft, hasExternalAction, actionLabel }: { itemId: string; draft?: string; hasExternalAction: boolean; actionLabel: string }) {
  const [text, setText] = useState(draft ?? "");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function call(body: Record<string, unknown>) {
    setBusy(true);
    setStatus("…");
    try {
      const res = await fetch(`/api/items/${itemId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      setStatus(data.message ?? data.error ?? (res.ok ? "Done" : "Failed"));
      router.refresh();
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  }

  function approve() {
    if (hasExternalAction && !window.confirm(`This will ${actionLabel} outside Mark Hub. Confirm?`)) return;
    void call({ action: "approve", draft: draft !== undefined ? text : undefined });
  }

  return (
    <div>
      {draft !== undefined && (
        <>
          <h2>Draft</h2>
          <textarea value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row" style={{ marginTop: 8 }}>
            <button disabled={busy} onClick={() => call({ action: "save_draft", draft: text })}>Save draft</button>
          </div>
        </>
      )}
      <h2>Decide</h2>
      <div className="row">
        <button className="primary" disabled={busy} onClick={approve}>{hasExternalAction ? `Approve and ${actionLabel}` : "Approve / done"}</button>
        <button className="danger" disabled={busy} onClick={() => call({ action: "reject", note: window.prompt("Reason (optional)") ?? undefined })}>Reject</button>
        <button disabled={busy} onClick={() => call({ action: "snooze", until: "1h" })}>Snooze 1h</button>
        <button disabled={busy} onClick={() => call({ action: "snooze", until: "tomorrow" })}>Snooze tomorrow</button>
        <button disabled={busy} onClick={() => call({ action: "done" })}>Mark done</button>
      </div>
      <div className="status muted">{status}</div>
    </div>
  );
}
