# Place Discovery Agent

TypeScript + LangGraph.js service that searches places only for new or changed interests, reuses already-fetched places for unchanged ones, stores one entry per preference per refinement, and publishes `PlacesReady`.

## HTTP contract (v4)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health` | `{ "status": "ok" }` |
| POST | `/events/UserInputDiffReady` | Bearer service token. Returns `{ "accepted": true }` |
| GET | `/api/discovery/places/{refinementId}` | Bearer service token. Returns `{ searchFailed, placesByPreference, noPlacesFound }`, 404 when unknown |

Calls made: `GET /api/intent/diffs/{refinementId}` (intent-agent), `GET /api/refine/places/search` (planwithin-backend), and `POST /events/PlacesReady` to refinement-orchestrator and itinerary-repair-agent. Every call carries a signed HS256 service token as a bearer token.

## Graph

`plan_search_scope` -> `scope_guard` -> `stage_004_search_new_or_changed_interests` -> `stage_005_reuse_fetched_placesbypreference_for_unc` -> `stage_006_return_normalized_places`. The model proposes; the code-derived scope decides which interests are searched.

## Environment

| Variable | Purpose |
| --- | --- |
| `DRY_RUN` | `true` swaps the outbound transport and the model for deterministic ones |
| `PORT` | listen port (default 8080) |
| `DATABASE_URL` | Postgres; blank keeps results in memory |
| `SERVICE_SIGNING_SECRET` | HMAC secret to sign and verify service tokens (required unless `DRY_RUN=true`) |
| `PLANWITHIN_BACKEND_URL`, `INTENT_AGENT_URL`, `REFINEMENT_ORCHESTRATOR_URL`, `ITINERARY_REPAIR_AGENT_URL` | dependency base URLs (required unless `DRY_RUN=true`) |
| `SEARCH_TIMEOUT_MS`, `REFINEMENT_DEADLINE_MS`, `INFRA_TIMEOUT_MS`, `RETRY_BASE_MS` | timeouts and backoff |
| `AGENTIFY_LLM_*` | model settings; blank or failing falls back to Bedrock in us-east-1 |

## Tests

`npm test` runs jest with ts-jest and supertest. Test URLs and the signing secret come from `.env.test` through the config module.
