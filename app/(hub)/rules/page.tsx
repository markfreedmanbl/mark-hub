import "@/src/lib/bootstrap";
import { getStore } from "@/src/notion";
import { RuleToggle } from "./RuleToggle";

export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const rules = await getStore().rules.listAll();
  const groups = ["Proposed", "Active", "Disabled"] as const;
  return (
    <main>
      <h1>Rules</h1>
      <p className="muted">Proposed rules come from the weekly learning job. Nothing takes effect until you activate it.</p>
      {groups.map((g) => (
        <section key={g}>
          <h2>{g}</h2>
          {rules.filter((r) => r.status === g).map((r) => (
            <div className="card" key={r.id}>
              <div className="title">{r.name}</div>
              <div className="meta">when {JSON.stringify(r.condition)} → {JSON.stringify(r.effect)}</div>
              {r.evidence && <div className="meta">evidence: {r.evidence}</div>}
              <div style={{ marginTop: 8 }}><RuleToggle id={r.id} status={r.status} /></div>
            </div>
          ))}
          {!rules.some((r) => r.status === g) && <div className="muted">none</div>}
        </section>
      ))}
    </main>
  );
}
