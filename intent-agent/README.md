# Intent Agent

TypeScript + LangGraph.js service that turns a natural-language plan refinement request into a structured `userInput` diff.

## Flow

1. `POST /events/RefinementRequested` is accepted immediately (`{"accepted": true}`) and processed in the background.
2. The service calls planwithin-backend: `POST /api/refine/user-input/normalize` and `POST /api/refine/plan/normalize` (3 s timeout, one retry, signed bearer token).
3. One LangGraph graph with three LLM nodes runs: `stage_001_interpret_natural_language_refinement_re` → `stage_002_map_free_text_interest_to_category` → `stage_003_output_structured_userinput_diff`. Prompts are in `prompts/`; request text is only passed inside `<name_data>` blocks after redaction.
4. The diff is stored (PostgreSQL, or in memory when `DATABASE_URL` is blank) and served by `GET /api/intent/diffs/{refinementId}` (bearer token required).
5. `POST /events/UserInputDiffReady` is then sent to both `place-discovery-agent` and `refinement-orchestrator` (once per refinement).

Ambiguity, low confidence, unmappable interests, conflicts and constraint excess produce one combined clarifying question with suggested options and an empty diff. If the backend or the model run fails for good, an unchanged diff with `needsClarification=false` is stored and published.

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{"status": "ok"}` |
| POST | `/events/RefinementRequested` | 200 `{accepted}`; 400 for an invalid payload |
| GET | `/api/intent/diffs/{refinementId}` | 200 diff (`needsClarification` always present); 400 invalid or unknown id; 401 bad token |

## Environment variables

See `.env.example`. Key settings: `PORT`, `DRY_RUN`, `SERVICE_TOKEN_SECRET` (shared HS256 signing setting), `PLANWITHIN_BACKEND_URL`, `PLACE_DISCOVERY_AGENT_URL`, `REFINEMENT_ORCHESTRATOR_URL`, `DATABASE_URL`, `AGENTIFY_LLM_PROVIDER` / `AGENTIFY_LLM_MODEL` / `AGENTIFY_LLM_REGION`, `LLM_MAX_ATTEMPTS`, `LLM_MAX_TOKENS`, `LLM_TIMEOUT_MS`, `CONFIDENCE_THRESHOLD`, `MAX_AGENT_STEPS`.

When the provider or model is blank, or the configured model fails, AWS Bedrock (`anthropic.claude-sonnet-5`, `us-east-1`, instance role) is used.

`DRY_RUN=true` swaps the transports only: a deterministic chat model, an in-process backend answer and a no-op event delivery. Prompts, schemas, graph and diff logic run unchanged.

## Run

```
npm run build
npm start
```

## Tests

```
DRY_RUN=true npm test
```

Test URLs come from `tests/.env.test` through the config module. Dependency clients are also tested with `DRY_RUN=false` against injected fetch doubles.
