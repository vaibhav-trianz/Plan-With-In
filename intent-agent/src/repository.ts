import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Pool } from "pg";
import type { UserInputDiff } from "./schemas";

export interface StoredDiff {
  diff: UserInputDiff;
  /** Identifies the clarification answer the diff was produced with; "" for a first turn. */
  clarificationKey: string;
  eventPublished: boolean;
}

export interface DiffRepository {
  get(refinementId: string): Promise<StoredDiff | null>;
  save(diff: UserInputDiff, clarificationKey: string): Promise<void>;
  markPublished(refinementId: string): Promise<void>;
}

export class InMemoryDiffRepository implements DiffRepository {
  private readonly rows = new Map<string, StoredDiff>();

  async get(refinementId: string): Promise<StoredDiff | null> {
    const row = this.rows.get(refinementId);
    return row ? structuredClone(row) : null;
  }

  async save(diff: UserInputDiff, clarificationKey: string): Promise<void> {
    this.rows.set(diff.refinementId, { diff: structuredClone(diff), clarificationKey, eventPublished: false });
  }

  async markPublished(refinementId: string): Promise<void> {
    const row = this.rows.get(refinementId);
    if (row) row.eventPublished = true;
  }
}

export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/** Adapts a pg Pool to the Queryable surface the repository uses. */
export function poolQueryable(pool: Pool): Queryable {
  return {
    async query(text: string, params?: unknown[]) {
      const result = await pool.query(text, params);
      return { rows: result.rows as Record<string, unknown>[] };
    },
  };
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Postgres-backed repository; every statement is parameterised. */
export class PostgresDiffRepository implements DiffRepository {
  constructor(private readonly db: Queryable) {}

  async get(refinementId: string): Promise<StoredDiff | null> {
    const res = await this.db.query(
      `SELECT refinement_id, affected_steps, budget, clarifying_question, confidence, needs_clarification,
              preferences_added, preferences_removed, return_to_hub, search_tags, suggested_options,
              total_time, clarification_key, event_published
         FROM user_input_diffs WHERE refinement_id = $1`,
      [refinementId],
    );
    const row = res.rows[0];
    if (!row) return null;
    const tags = row.search_tags;
    return {
      clarificationKey: String(row.clarification_key ?? ""),
      eventPublished: Boolean(row.event_published),
      diff: {
        refinementId: String(row.refinement_id),
        affectedSteps: asArray(row.affected_steps),
        budget: Number(row.budget),
        clarifyingQuestion: String(row.clarifying_question ?? ""),
        confidence: Number(row.confidence),
        needsClarification: Boolean(row.needs_clarification),
        preferencesAdded: asArray<string>(row.preferences_added),
        preferencesRemoved: asArray<string>(row.preferences_removed),
        returnToHub: Boolean(row.return_to_hub),
        searchTags: typeof tags === "object" && tags !== null ? (tags as Record<string, string>) : {},
        suggestedOptions: asArray<string>(row.suggested_options),
        totalTime: Number(row.total_time),
      },
    };
  }

  async save(diff: UserInputDiff, clarificationKey: string): Promise<void> {
    await this.db.query(
      `INSERT INTO user_input_diffs
         (refinement_id, affected_steps, budget, clarifying_question, confidence, needs_clarification,
          preferences_added, preferences_removed, return_to_hub, search_tags, suggested_options,
          total_time, clarification_key, event_published)
       VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10::jsonb, $11::jsonb, $12, $13, FALSE)
       ON CONFLICT (refinement_id) DO UPDATE SET
         affected_steps = EXCLUDED.affected_steps, budget = EXCLUDED.budget,
         clarifying_question = EXCLUDED.clarifying_question, confidence = EXCLUDED.confidence,
         needs_clarification = EXCLUDED.needs_clarification, preferences_added = EXCLUDED.preferences_added,
         preferences_removed = EXCLUDED.preferences_removed, return_to_hub = EXCLUDED.return_to_hub,
         search_tags = EXCLUDED.search_tags, suggested_options = EXCLUDED.suggested_options,
         total_time = EXCLUDED.total_time, clarification_key = EXCLUDED.clarification_key,
         event_published = FALSE, updated_at = NOW()`,
      [
        diff.refinementId,
        JSON.stringify(diff.affectedSteps),
        diff.budget,
        diff.clarifyingQuestion,
        diff.confidence,
        diff.needsClarification,
        JSON.stringify(diff.preferencesAdded),
        JSON.stringify(diff.preferencesRemoved),
        diff.returnToHub,
        JSON.stringify(diff.searchTags),
        JSON.stringify(diff.suggestedOptions),
        Math.round(diff.totalTime),
        clarificationKey,
      ],
    );
  }

  async markPublished(refinementId: string): Promise<void> {
    await this.db.query(
      "UPDATE user_input_diffs SET event_published = TRUE, updated_at = NOW() WHERE refinement_id = $1",
      [refinementId],
    );
  }
}

/** Applies every versioned .sql file in the migrations directory that has not been applied yet. */
export async function runMigrations(db: Queryable, dir = resolve(__dirname, "..", "migrations")): Promise<string[]> {
  await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY)");
  const done = await db.query("SELECT version FROM schema_migrations");
  const applied = new Set(done.rows.map((r) => String(r.version)));
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    await db.query(readFileSync(resolve(dir, file), "utf8"));
    await db.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
    ran.push(file);
  }
  return ran;
}
