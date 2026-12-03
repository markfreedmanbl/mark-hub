/**
 * Creates the four Mark Hub databases under NOTION_PARENT_PAGE_ID and prints
 * the data source ids to put in your env. Safe to re-run: if a database with
 * the same title already exists under the parent page it is reused.
 *
 *   NOTION_TOKEN=... NOTION_PARENT_PAGE_ID=... pnpm setup:notion
 */
import { Client } from "@notionhq/client";
import { ITEMS, itemsProperties, rulesProperties, runLogProperties, tasksProperties } from "../src/notion/schema";

const TITLES = {
  items: "Mark Hub · Items",
  rules: "Mark Hub · Rules",
  tasks: "Mark Hub · Tasks",
  runLog: "Mark Hub · Run Log",
} as const;

function need(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing ${name}`);
    process.exit(1);
  }
  return v;
}

async function main() {
  const notion = new Client({ auth: need("NOTION_TOKEN"), notionVersion: "2025-09-03" });
  const parent = need("NOTION_PARENT_PAGE_ID");

  // Find existing child databases of the parent page so re-runs are idempotent.
  const existing = new Map<string, { databaseId: string; dataSourceId: string }>();
  let cursor: string | undefined;
  do {
    const res = await notion.blocks.children.list({ block_id: parent, start_cursor: cursor, page_size: 100 });
    for (const b of res.results) {
      if ("type" in b && b.type === "child_database") {
        const db = await notion.databases.retrieve({ database_id: b.id });
        const title = "title" in db ? db.title.map((t) => t.plain_text).join("") : "";
        const ds = "data_sources" in db ? db.data_sources[0]?.id : undefined;
        if (title && ds) existing.set(title, { databaseId: b.id, dataSourceId: ds });
      }
    }
    cursor = res.has_more && res.next_cursor ? res.next_cursor : undefined;
  } while (cursor);

  async function ensure(title: string, properties: Record<string, object>, icon: string) {
    const found = existing.get(title);
    if (found) {
      console.log(`reuse  ${title} → ${found.dataSourceId}`);
      return found;
    }
    const db = await notion.databases.create({
      parent: { type: "page_id", page_id: parent },
      title: [{ type: "text", text: { content: title } }],
      icon: { type: "emoji", emoji: icon as never },
      initial_data_source: { properties: properties as never },
    });
    const dataSourceId = "data_sources" in db ? db.data_sources[0]?.id : undefined;
    if (!dataSourceId) throw new Error(`No data source returned for ${title}`);
    console.log(`create ${title} → ${dataSourceId}`);
    return { databaseId: db.id, dataSourceId };
  }

  const items = await ensure(TITLES.items, itemsProperties(), "📥");

  // Self-relation "Related" needs the data source id, so add it after creation.
  const ds = await notion.dataSources.retrieve({ data_source_id: items.dataSourceId });
  const hasRelated = "properties" in ds && ITEMS.related in ds.properties;
  if (!hasRelated) {
    await notion.dataSources.update({
      data_source_id: items.dataSourceId,
      properties: {
        [ITEMS.related]: { relation: { data_source_id: items.dataSourceId, single_property: {} } },
      } as never,
    });
    console.log(`add    ${TITLES.items}.Related (self relation)`);
  }

  const rules = await ensure(TITLES.rules, rulesProperties(), "📏");
  const tasks = await ensure(TITLES.tasks, tasksProperties(items.dataSourceId), "✅");
  const runLog = await ensure(TITLES.runLog, runLogProperties(items.dataSourceId), "🧾");

  console.log("\nAdd these to your environment (Vercel → Settings → Environment Variables):\n");
  console.log(`NOTION_ITEMS_DS_ID=${items.dataSourceId}`);
  console.log(`NOTION_RULES_DS_ID=${rules.dataSourceId}`);
  console.log(`NOTION_TASKS_DS_ID=${tasks.dataSourceId}`);
  console.log(`NOTION_RUNLOG_DS_ID=${runLog.dataSourceId}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
