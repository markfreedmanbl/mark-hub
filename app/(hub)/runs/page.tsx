import "@/src/lib/bootstrap";
import Link from "next/link";
import { getStore } from "@/src/notion";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  const since = new Date(Date.now() - 3 * 86400_000).toISOString();
  const rows = await getStore().runLog.query({ since, limit: 200 });
  return (
    <main>
      <h1>Run log (last 3 days)</h1>
      <table>
        <thead><tr><th>Started</th><th>Agent</th><th>Outcome</th><th>Item</th><th>Tokens</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id ?? r.runId}>
              <td className="muted">{r.started.slice(0, 19).replace("T", " ")}</td>
              <td>{r.agent}</td>
              <td style={{ color: r.error ? "var(--danger)" : undefined }}>{r.outcome}{r.error ? ` — ${r.error}` : ""}</td>
              <td>{r.itemId ? <Link href={`/items/${r.itemId}`}>item</Link> : ""}</td>
              <td className="muted">{r.tokens ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <div className="empty">No runs yet.</div>}
    </main>
  );
}
