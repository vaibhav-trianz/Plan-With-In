import {
  InMemoryDiffRepository,
  PostgresDiffRepository,
  runMigrations,
  type Queryable,
} from "../src/repository";
import type { UserInputDiff } from "../src/schemas";

const diff: UserInputDiff = {
  refinementId: "repo-1",
  affectedSteps: [{ stepIndex: 1, preference: "Shopping", change: "remove" }],
  budget: 750.5,
  clarifyingQuestion: "",
  confidence: 0.85,
  needsClarification: false,
  preferencesAdded: ["Games"],
  preferencesRemoved: ["Shopping"],
  returnToHub: true,
  searchTags: { Games: "arcade" },
  suggestedOptions: [],
  totalTime: 300,
};

class FakeDb implements Queryable {
  readonly calls: { text: string; params: unknown[] | undefined }[] = [];
  constructor(private readonly responses: Record<string, unknown>[][] = []) {}
  async query(text: string, params?: unknown[]) {
    this.calls.push({ text, params });
    return { rows: this.responses.shift() ?? [] };
  }
}

describe("InMemoryDiffRepository", () => {
  it("stores, reads back copies and marks the event published", async () => {
    const repo = new InMemoryDiffRepository();
    expect(await repo.get("repo-1")).toBeNull();
    await repo.save(diff, "k1");
    const stored = await repo.get("repo-1");
    expect(stored).toEqual({ diff, clarificationKey: "k1", eventPublished: false });
    stored?.diff.preferencesAdded.push("mutated");
    expect((await repo.get("repo-1"))?.diff.preferencesAdded).toEqual(["Games"]);
    await repo.markPublished("repo-1");
    expect((await repo.get("repo-1"))?.eventPublished).toBe(true);
    await repo.markPublished("missing");
  });

  it("resets the published flag when a new diff is saved for the same refinement", async () => {
    const repo = new InMemoryDiffRepository();
    await repo.save(diff, "");
    await repo.markPublished("repo-1");
    await repo.save({ ...diff, needsClarification: true }, "k2");
    expect(await repo.get("repo-1")).toMatchObject({ clarificationKey: "k2", eventPublished: false });
  });
});

describe("PostgresDiffRepository", () => {
  it("saves with a parameterised statement that carries every field", async () => {
    const db = new FakeDb();
    await new PostgresDiffRepository(db).save(diff, "key");
    expect(db.calls).toHaveLength(1);
    const { text, params } = db.calls[0];
    expect(text).toContain("INSERT INTO user_input_diffs");
    expect(text).toContain("ON CONFLICT (refinement_id)");
    expect(text).not.toContain("repo-1");
    expect(params).toEqual([
      "repo-1",
      JSON.stringify(diff.affectedSteps),
      750.5,
      "",
      0.85,
      false,
      JSON.stringify(["Games"]),
      JSON.stringify(["Shopping"]),
      true,
      JSON.stringify({ Games: "arcade" }),
      JSON.stringify([]),
      300,
      "key",
    ]);
  });

  it("reads a row back into a UserInputDiff", async () => {
    const db = new FakeDb([
      [
        {
          refinement_id: "repo-1",
          affected_steps: diff.affectedSteps,
          budget: "750.5",
          clarifying_question: "",
          confidence: "0.85",
          needs_clarification: false,
          preferences_added: ["Games"],
          preferences_removed: ["Shopping"],
          return_to_hub: true,
          search_tags: { Games: "arcade" },
          suggested_options: [],
          total_time: 300,
          clarification_key: "key",
          event_published: true,
        },
      ],
    ]);
    const stored = await new PostgresDiffRepository(db).get("repo-1");
    expect(stored).toEqual({ diff, clarificationKey: "key", eventPublished: true });
    expect(db.calls[0].params).toEqual(["repo-1"]);
    expect(db.calls[0].text).toContain("WHERE refinement_id = $1");
  });

  it("returns null for an unknown id and tolerates null columns", async () => {
    const empty = new FakeDb([[]]);
    expect(await new PostgresDiffRepository(empty).get("none")).toBeNull();
    const sparse = new FakeDb([
      [{ refinement_id: "x", budget: 0, confidence: 0, total_time: 0, search_tags: null, preferences_added: null }],
    ]);
    const stored = await new PostgresDiffRepository(sparse).get("x");
    expect(stored?.diff.searchTags).toEqual({});
    expect(stored?.diff.preferencesAdded).toEqual([]);
    expect(stored?.diff.clarifyingQuestion).toBe("");
  });

  it("marks the event as published with a parameterised update", async () => {
    const db = new FakeDb();
    await new PostgresDiffRepository(db).markPublished("repo-1");
    expect(db.calls[0].text).toContain("UPDATE user_input_diffs SET event_published = TRUE");
    expect(db.calls[0].params).toEqual(["repo-1"]);
  });
});

describe("runMigrations", () => {
  it("applies the versioned migration once and records it", async () => {
    const db = new FakeDb([[], []]);
    const ran = await runMigrations(db);
    expect(ran).toEqual(["001_create_user_input_diffs.sql"]);
    const create = db.calls.find((c) => c.text.includes("CREATE TABLE IF NOT EXISTS user_input_diffs"));
    expect(create?.text).toMatch(/refinement_id\s+TEXT PRIMARY KEY/);
    const record = db.calls[db.calls.length - 1];
    expect(record.text).toContain("INSERT INTO schema_migrations");
    expect(record.params).toEqual(["001_create_user_input_diffs.sql"]);
  });

  it("skips migrations that were already applied", async () => {
    const db = new FakeDb([[], [{ version: "001_create_user_input_diffs.sql" }]]);
    expect(await runMigrations(db)).toEqual([]);
    expect(db.calls).toHaveLength(2);
  });
});
