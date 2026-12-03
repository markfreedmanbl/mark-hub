"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function RuleToggle({ id, status }: { id: string; status: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function set(next: "Active" | "Disabled") {
    setBusy(true);
    await fetch(`/api/rules/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: next }) });
    setBusy(false);
    router.refresh();
  }
  return (
    <div className="row">
      {status !== "Active" && <button className="primary" disabled={busy} onClick={() => set("Active")}>Activate</button>}
      {status !== "Disabled" && <button disabled={busy} onClick={() => set("Disabled")}>Disable</button>}
    </div>
  );
}
