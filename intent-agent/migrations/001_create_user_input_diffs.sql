CREATE TABLE IF NOT EXISTS user_input_diffs (
    refinement_id         TEXT PRIMARY KEY,
    affected_steps        JSONB       NOT NULL DEFAULT '[]'::jsonb,
    budget                NUMERIC     NOT NULL DEFAULT 0,
    clarifying_question   TEXT        NOT NULL DEFAULT '',
    confidence            NUMERIC     NOT NULL DEFAULT 0,
    needs_clarification   BOOLEAN     NOT NULL DEFAULT FALSE,
    preferences_added     JSONB       NOT NULL DEFAULT '[]'::jsonb,
    preferences_removed   JSONB       NOT NULL DEFAULT '[]'::jsonb,
    return_to_hub         BOOLEAN     NOT NULL DEFAULT FALSE,
    search_tags           JSONB       NOT NULL DEFAULT '{}'::jsonb,
    suggested_options     JSONB       NOT NULL DEFAULT '[]'::jsonb,
    total_time            INTEGER     NOT NULL DEFAULT 0,
    clarification_key     TEXT        NOT NULL DEFAULT '',
    event_published       BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
