# Itinerary Repair Agent

TypeScript service (Express in front of a LangGraph.js graph) that repairs an itinerary after a refinement.

## What it serves

| Operation | Purpose |
| --- | --- |
| `GET /health` | `{"status":"ok"}` |
| `POST /events/PlacesReady` | Receives the PlacesReady event `{userInput, currentPlan, refinementId, searchFailed}`; answers `{"accepted":true}` at once and processes in the background. A token that is sent must be valid. |
| `POST /api/repair/fallback` | Request `{userInput, refinementId}`; returns `{plan, message, planType: "fallback"}`, or 422 when no feasible plan exists (also for an unknown refinement id). Needs a valid bearer service token, otherwise 401. |

## What it calls

- planwithin-backend: `POST /api/refine/plan/normalize`, `/api/refine/user-input/normalize`, `/api/refine/plan/regenerate`, `/api/refine/plan/feasibility`, `/api/refine/plan/return-leg`, `/api/refine/plan/legs/recompute`
- place-discovery-agent: `GET /api/discovery/places/{refinementId}`
- intent-agent: `GET /api/intent/diffs/{refinementId}`
- refinement-orchestrator (publishes): `POST /events/PlanRegenerated`, `POST /events/PlanRepairChecked`

Every call carries a bearer service token signed with `SERVICE_TOKEN_SIGNING_SECRET`, has a short timeout, is retried exactly once on timeout or 5xx, is never retried on 4xx, and shares one refinement deadline (10 s by default). Places per refinement and route legs are cached in process for a short time.

## Graph

Nodes: `decision_001_more_than_half_of_plan_affected`, `stage_007_fully_regenerate_the_plan`, `stage_008_keep_unaffected_plan_steps`, `stage_009_replace_affected_activity_steps`, `stage_010_recompute_travel_for_neighbouring_legs`, `stage_011_re_check_time_budget_and_return_leg`, `stage_012_fall_back_to_closest_feasible_plan`.

Events enter at the decision (strictly more than half of the activity steps affected: regenerate; half or fewer: repair). The fallback request enters at stage 012. The advisor model (prompt `prompts/fallback_advisor.md`) only ranks steps to drop; fixed code drops them one at a time and takes every verdict from the feasibility operation.

## Published events

- A full regeneration publishes `PlanRegenerated` with plan type `regenerated`.
- A repair publishes `PlanRepairChecked` with plan type `repaired` and the `feasible` flag.
- When the current plan is kept (search failed, a provider failed after the retry, the deadline ran out), the current plan goes out with a clear message: as `PlanRegenerated` when the regeneration path failed, otherwise as `PlanRepairChecked` with `feasible: true`.
- A diff that needs clarification publishes nothing.

## Environment

See `.env.example`. `DRY_RUN=true` boots without credentials, answers every outbound call from a deterministic transport and uses a deterministic model. Without `DRY_RUN`, `SERVICE_TOKEN_SIGNING_SECRET` and the four `*_URL` settings are required and the service refuses to start without them. The model comes from `AGENTIFY_LLM_*`; a blank provider or model, or any failure of the configured one, uses AWS Bedrock (instance role, `us-east-1`, `anthropic.claude-sonnet-5`).

## Tests

`npm test` (jest, ts-jest, supertest) runs offline with injected transports and a scripted model. Test URLs and secrets live in `.env.test`; `DRY_RUN` is chosen per test.
