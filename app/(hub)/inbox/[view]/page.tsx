import "@/src/lib/bootstrap";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore } from "@/src/notion";
import type { Item } from "@/src/types/item";

export const dynamic = "force-dynamic";

const VIEWS: Record<string, { title: string; filter: (i: Item) => boolean; statuses: Item["status"][] }> = {
  "needs-me": { title: "Needs me", statuses: ["awaiting_mark", "drafted"], filter: (i) => i.category !== "fyi" && i.category !== "agent_waiting" && i.category !== "ignore" },
  agents: { title: "Waiting agents (Claude / Popper)", statuses: ["awaiting_mark"], filter: (i) => i.category === "agent_waiting" },
  drafts: { title: "Drafts", statuses: ["awaiting_mark", "drafted"], filter: (i) => !!i.draft },
  fyi: { title: "FYI", statuses: ["awaiting_mark", "routed"], filter: (i) => i.category === "fyi" },
  snoozed: { title: "Snoozed", statuses: ["snoozed"], filter: () => true },
};

function ItemCard({ item }: { item: Item }) {
  return (
    <div className="card">
      <div className="row">
        <span className={`badge u${item.urgency ?? 3}`}>U{item.urgency ?? "?"}</span>
        <span className="badge">{item.source}</span>
        {item.category && <span className="badge">{item.category.replace(/_/g, " ")}</span>}
        <span className="badge">{item.autonomy}</span>
      </div>
      <div className="title" style={{ marginTop: 6 }}>
        <Link href={`/items/${item.id}`}>{item.summary ?? item.title}</Link>
      </div>
      <div className="meta">
        {item.context?.from ? `from ${item.context.from} · ` : ""}
        {new Date(item.created).toLocaleString()}
        {item.due ? ` · due ${new Date(item.due).toLocaleString()}` : ""}
        {item.link ? (
          <>
            {" · "}
            <a href={item.link} target="_blank" rel="noreferrer">open source</a>
          </>
        ) : null}
      </div>
      {item.draft ? <div className="meta" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{item.draft.slice(0, 280)}{item.draft.length > 280 ? "…" : ""}</div> : null}
    </div>
  );
}

export default async function InboxPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  const v = VIEWS[view];
  if (!v) notFound();
  const items = (await getStore().items.query({ status: v.statuses, limit: 200 })).filter(v.filter).sort((a, b) => (b.urgency ?? 0) - (a.urgency ?? 0));
  return (
    <main>
      <h1>{v.title}</h1>
      {items.length ? items.map((i) => <ItemCard key={i.id} item={i} />) : <div className="empty">Nothing here.</div>}
    </main>
  );
}
