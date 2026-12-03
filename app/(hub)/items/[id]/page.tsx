import "@/src/lib/bootstrap";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isExternal } from "@/src/actions/guard";
import { getStore } from "@/src/notion";
import { ItemActions } from "./ItemActions";

export const dynamic = "force-dynamic";

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = getStore();
  const item = await store.items.get(id);
  if (!item) notFound();
  const related = (await Promise.all(item.relatedIds.map((r) => store.items.get(r)))).filter(Boolean);
  const action = item.proposedAction ?? { kind: "none" as const };
  const external = isExternal(action);
  return (
    <main>
      <h1>{item.summary ?? item.title}</h1>
      <div className="row">
        <span className={`badge u${item.urgency ?? 3}`}>U{item.urgency ?? "?"}</span>
        <span className="badge">{item.source} · {item.kind}</span>
        <span className="badge">{item.status}</span>
        {item.category && <span className="badge">{item.category}</span>}
        <span className="badge">{item.autonomy}</span>
        <span className="badge">owner: {item.ownerAgent}</span>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <div className="title">{item.title}</div>
        <div className="meta">
          {item.context?.from ? `from ${item.context.from} · ` : ""}
          created {new Date(item.created).toLocaleString()}
          {item.due ? ` · due ${new Date(item.due).toLocaleString()}` : ""}
          {item.link ? (
            <>
              {" · "}
              <a href={item.link} target="_blank" rel="noreferrer">open source</a>
            </>
          ) : null}
        </div>
        {item.context?.body ? <pre style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>{item.context.body}</pre> : null}
      </div>
      {action.kind !== "none" && (
        <div className="card">
          <div className="title">Proposed action: {action.kind.replace(/_/g, " ")} {external ? "(external, needs approval)" : "(internal)"}</div>
          <pre>{JSON.stringify(action, null, 2)}</pre>
        </div>
      )}
      {item.decision && (
        <div className="card">
          <div className="title">Decision: {item.decision}</div>
          {item.decisionNote && <div className="meta">{item.decisionNote}</div>}
        </div>
      )}
      <ItemActions itemId={item.id} draft={item.draft} hasExternalAction={external && item.status !== "done"} actionLabel={action.kind.replace(/_/g, " ")} />
      {related.length ? (
        <>
          <h2>Related</h2>
          {related.map((r) => (
            <div className="card" key={r!.id}>
              <Link href={`/items/${r!.id}`}>{r!.summary ?? r!.title}</Link> <span className="muted">({r!.status})</span>
            </div>
          ))}
        </>
      ) : null}
    </main>
  );
}
