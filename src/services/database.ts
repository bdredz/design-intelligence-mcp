// =============================================================================
// design-intelligence-mcp-server/src/services/database.ts
// SQLite database service using built-in node:sqlite (Node.js 22.5+)
// =============================================================================

import { DatabaseSync } from "node:sqlite";
import { DEFAULT_DB_PATH } from "../constants.js";
import type {
  CatalogEntry,
  ExtractedComponent,
  ComponentRatings,
  LibrarySearchParams,
  LibrarySearchResult,
} from "../types.js";

let db: DatabaseSync | null = null;

export function initDatabase(dbPath: string = DEFAULT_DB_PATH): DatabaseSync {
  db = new DatabaseSync(dbPath);

  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS components (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      root_selector TEXT,
      html TEXT,
      css TEXT,
      js TEXT,
      library TEXT NOT NULL,
      category TEXT NOT NULL,
      trigger_type TEXT,
      behavior_json TEXT NOT NULL,
      ratings_json TEXT NOT NULL,
      markdown TEXT NOT NULL,
      screenshot_base64 TEXT,
      notes TEXT,
      captured_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS component_tags (
      component_id TEXT NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (component_id, tag_id),
      FOREIGN KEY (component_id) REFERENCES components(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_components_category ON components(category);
    CREATE INDEX IF NOT EXISTS idx_components_library ON components(library);
    CREATE INDEX IF NOT EXISTS idx_components_trigger ON components(trigger_type);
    CREATE INDEX IF NOT EXISTS idx_components_source ON components(source_url);
    CREATE INDEX IF NOT EXISTS idx_tags_name ON tags(name);
  `);

  return db;
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error("Database not initialized. Call initDatabase() first.");
  return db;
}

export function saveComponent(entry: CatalogEntry): void {
  const d = getDb();
  const { component, markdown, ratings, id, capturedAt, updatedAt } = entry;

  const upsertComponent = d.prepare(`
    INSERT INTO components (
      id, name, source_url, root_selector, html, css, js,
      library, category, trigger_type, behavior_json, ratings_json,
      markdown, screenshot_base64, notes, captured_at, updated_at
    ) VALUES (
      @id, @name, @sourceUrl, @rootSelector, @html, @css, @js,
      @library, @category, @triggerType, @behaviorJson, @ratingsJson,
      @markdown, @screenshot, @notes, @capturedAt, @updatedAt
    ) ON CONFLICT(id) DO UPDATE SET
      name = @name,
      html = @html, css = @css, js = @js,
      behavior_json = @behaviorJson, ratings_json = @ratingsJson,
      markdown = @markdown, screenshot_base64 = @screenshot,
      notes = @notes, updated_at = @updatedAt
  `);

  const upsertTag = d.prepare(`INSERT OR IGNORE INTO tags (name) VALUES (@name)`);
  const getTagId = d.prepare(`SELECT id FROM tags WHERE name = @name`);
  const linkTag = d.prepare(`INSERT OR IGNORE INTO component_tags (component_id, tag_id) VALUES (@componentId, @tagId)`);
  const clearTags = d.prepare(`DELETE FROM component_tags WHERE component_id = @componentId`);

  d.exec("BEGIN");
  try {
    upsertComponent.run({
      id,
      name: component.name,
      sourceUrl: component.sourceUrl,
      rootSelector: component.rootSelector,
      html: component.html,
      css: component.css,
      js: component.js,
      library: component.library,
      category: component.category,
      triggerType: component.behavior.trigger,
      behaviorJson: JSON.stringify(component.behavior),
      ratingsJson: JSON.stringify(ratings),
      markdown,
      screenshot: component.screenshot ?? null,
      notes: null,
      capturedAt,
      updatedAt,
    });

    clearTags.run({ componentId: id });
    for (const tag of component.tags) {
      upsertTag.run({ name: tag });
      const row = getTagId.get({ name: tag }) as { id: number } | undefined;
      if (row) {
        linkTag.run({ componentId: id, tagId: row.id });
      }
    }

    d.exec("COMMIT");
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  }
}

export function searchComponents(params: LibrarySearchParams): LibrarySearchResult {
  const d = getDb();

  const conditions: string[] = [];
  const bindings: Record<string, string | number> = {};

  if (params.query) {
    conditions.push(`(
      c.name LIKE @query OR
      c.markdown LIKE @query OR
      c.source_url LIKE @query OR
      EXISTS (
        SELECT 1 FROM component_tags ct
        JOIN tags t ON ct.tag_id = t.id
        WHERE ct.component_id = c.id AND t.name LIKE @query
      )
    )`);
    bindings.query = `%${params.query}%`;
  }

  if (params.category) { conditions.push("c.category = @category"); bindings.category = params.category; }
  if (params.library) { conditions.push("c.library = @library"); bindings.library = params.library; }
  if (params.trigger) { conditions.push("c.trigger_type = @trigger"); bindings.trigger = params.trigger; }
  if (params.minReusability) { conditions.push("json_extract(c.ratings_json, '$.reusability') >= @minReusability"); bindings.minReusability = params.minReusability; }
  if (params.minPremiumFeel) { conditions.push("json_extract(c.ratings_json, '$.premiumFeel') >= @minPremiumFeel"); bindings.minPremiumFeel = params.minPremiumFeel; }
  if (params.maxComplexity) { conditions.push("json_extract(c.ratings_json, '$.complexity') <= @maxComplexity"); bindings.maxComplexity = params.maxComplexity; }

  if (params.tags && params.tags.length > 0) {
    for (let i = 0; i < params.tags.length; i++) {
      const paramName = `tag_${i}`;
      conditions.push(`EXISTS (SELECT 1 FROM component_tags ct JOIN tags t ON ct.tag_id = t.id WHERE ct.component_id = c.id AND t.name = @${paramName})`);
      bindings[paramName] = params.tags[i];
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = params.limit ?? 10;
  const offset = params.offset ?? 0;

  const totalRow = d.prepare(`SELECT COUNT(*) as total FROM components c ${whereClause}`).get(bindings) as { total: number } | undefined;
  const total = (totalRow?.total ?? 0) as number;

  const rows = d.prepare(`
    SELECT c.*, GROUP_CONCAT(t.name, ',') as tag_list
    FROM components c
    LEFT JOIN component_tags ct ON c.id = ct.component_id
    LEFT JOIN tags t ON ct.tag_id = t.id
    ${whereClause}
    GROUP BY c.id
    ORDER BY c.updated_at DESC
    LIMIT @limit OFFSET @offset
  `).all({ ...bindings, limit, offset }) as Array<Record<string, unknown>>;

  const entries: CatalogEntry[] = rows.map((row) => rowToCatalogEntry(row));

  return {
    total,
    count: entries.length,
    offset,
    entries,
    hasMore: total > offset + entries.length,
    ...(total > offset + entries.length ? { nextOffset: offset + entries.length } : {}),
  };
}

export function getComponentById(id: string): CatalogEntry | null {
  const d = getDb();
  const row = d.prepare(`
    SELECT c.*, GROUP_CONCAT(t.name, ',') as tag_list
    FROM components c
    LEFT JOIN component_tags ct ON c.id = ct.component_id
    LEFT JOIN tags t ON ct.tag_id = t.id
    WHERE c.id = @id
    GROUP BY c.id
  `).get({ id }) as Record<string, unknown> | undefined;

  return row ? rowToCatalogEntry(row) : null;
}

export function deleteComponent(id: string): boolean {
  const d = getDb();
  const result = d.prepare("DELETE FROM components WHERE id = @id").run({ id });
  return (result.changes as number) > 0;
}

export function getLibraryStats(): Record<string, unknown> {
  const d = getDb();
  const total = (d.prepare("SELECT COUNT(*) as c FROM components").get() as { c: number }).c;
  const byCategory = d.prepare("SELECT category, COUNT(*) as c FROM components GROUP BY category ORDER BY c DESC").all();
  const byLibrary = d.prepare("SELECT library, COUNT(*) as c FROM components GROUP BY library ORDER BY c DESC").all();
  const bySource = d.prepare("SELECT source_url, COUNT(*) as c FROM components GROUP BY source_url ORDER BY c DESC LIMIT 10").all();
  const topTags = d.prepare(`
    SELECT t.name, COUNT(*) as c FROM tags t
    JOIN component_tags ct ON t.id = ct.tag_id
    GROUP BY t.name ORDER BY c DESC LIMIT 20
  `).all();

  return { total, byCategory, byLibrary, bySource, topTags };
}

function rowToCatalogEntry(row: Record<string, unknown>): CatalogEntry {
  const tags = typeof row.tag_list === "string" ? (row.tag_list as string).split(",").filter(Boolean) : [];
  const behavior = JSON.parse(row.behavior_json as string);
  const ratings = JSON.parse(row.ratings_json as string) as ComponentRatings;

  const component: ExtractedComponent = {
    id: row.id as string,
    name: row.name as string,
    sourceUrl: row.source_url as string,
    rootSelector: row.root_selector as string,
    html: (row.html as string) || "",
    css: (row.css as string) || "",
    js: (row.js as string) || "",
    library: row.library as ExtractedComponent["library"],
    category: row.category as ExtractedComponent["category"],
    behavior,
    tags,
    screenshot: row.screenshot_base64 as string | undefined,
  };

  return {
    id: row.id as string,
    component,
    markdown: row.markdown as string,
    ratings,
    capturedAt: row.captured_at as string,
    updatedAt: row.updated_at as string,
  };
}
