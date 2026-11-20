---

## Service: planwithin-backend

- kind: backend
- title: PlanWithIn Backend
- origin: extend
- tech_stack: language=typescript, framework=express, frontend_framework=react
- plan_status: approved
- assigned stack skill(s): `stack.react` (`.ccode/skills/stack-react/SKILL.md`), `stack.node-express` (`.ccode/skills/stack-node-express/SKILL.md`), `stack.ts-contracts` (`.ccode/skills/stack-ts-contracts/SKILL.md`) — open the path in brackets for the FULL body; the
  non-negotiable subset is inlined below so you cannot miss it

## Planned service (extend)
- origin: `extend`
- service_key: `planwithin-backend`
- kind: `backend`
- display_name: PlanWithIn Backend
- responsibility: After this change, the Node/Express backend remains the system of record for places, plans (itineraries), user input and accounts, keeps existing routes such as POST /api/plans/generate unchanged, adds the refine route, and exposes mapsService, placeDiscovery, routingService, transportHubService and the extracted generatePlan logic as reusable in-process tools. Does NOT own flow sequencing (the orchestrator) or the cognitive steps (the three agents).

### Observed stack (`planned_services.observed_stack`) — locked; do not replatform
- language: typescript
- framework: express
- mixed: False
- evidence: `[{"kind":"frameworks_detected","path":"node_orm","detail":"typescript/?"},{"kind":"package","path":"backend/package.json","detail":"npm express \u2192 framework=express"},{"kind":"frameworks_detected","path":"ts_routes","detail":"typescript/express"},{"kind":"package","path":"frontend/package.json","detail":"npm react \u2192 frontend=react"}]`
- frontend: react
- db_engine: postgresql
- catalog_mapped: True
- migration_convention: prisma
- tech_stack (plan): language=typescript, framework=express, frontend_framework=react

### Baseline (bound repo)
- repo_url: https://github.com/bindusri2605/PlanWithIn.git
- repo_slug: planwithin
- commit_sha: abe69929c8ca2b57dbf07df68e253871ed273f59
- sha_source: resolved_at_build
- repo_id: 73363689-49c1-4928-a89b-e437848d9582

## Hard rules from your assigned skills — these are NOT optional reading

## Code Quality Standards (TypeScript - NON-NEGOTIABLE)

**Type Safety - No `any` Type:**
```typescript
// ❌ WRONG: using any
function processData(data: any): any {
  return data.result;
}

// ✅ RIGHT: explicit types
interface ProcessInput {
  id: number;
  data: Record<string, unknown>;
}

interface ProcessOutput {
  status: 'success' | 'error';
  result?: string;
}

function processData(input: ProcessInput): ProcessOutput {
  return { status: 'success', result: input.data.toString() };
}
```

**Request Validation - Zod or class-validator Required:**
```typescript
import { z } from 'zod';

const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  age: z.number().positive().optional(),
});

type CreateUserRequest = z.infer<typeof CreateUserSchema>;

router.post('/users', async (req, res) => {
  const parsed = CreateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error });
  }
  // parsed.data is validated and typed
});
```

**Async/Await - Always Handle Promises:**
```typescript
// ❌ WRONG: missing await
async function getUser(id: number) {
  const user = userService.findById(id);  // Returns Promise, not User!
  return user.email;  // Crashes at runtime
}

// ✅ RIGHT: await async calls
async function getUser(id: number): Promise<User> {
  const user = await userService.findById(id);
  return user;
}

// ✅ RIGHT: use Promise.all for parallel
async function getUsers(ids: number[]): Promise<User[]> {
  return Promise.all(ids.map(id => userService.findById(id)));
}
```

**Error Handling - Custom Exception Classes:**
```typescript
class NotFoundError extends Error {
  constructor(resource: string, id: any) {
    super(`${resource} with id ${id} not found`);
  }
}

try {
  const user = await userService.getUser(id);
} catch (error) {
  if (error instanceof NotFoundError) {
    return res.status(404).json({ error: error.message });
  }
  throw error;
}
```

**Testing - Vitest + Supertest Required:**
```typescript
describe('POST /users', () => {
  it('should create user', async () => {
    const res = await request(app)
      .post('/users')
      .send({ email: 'test@example.com', name: 'Test' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('id');
  });

  it('should reject invalid email', async () => {
    const res = await request(app)
      .post('/users')
      .send({ email: 'not-an-email', name: 'Test' });
    expect(res.status).toBe(400);
  });
});
```

**Coverage Requirement - 85%+ enforced:**
- `npm test -- --coverage`
- Line + branch coverage >= 85%
- All async paths tested
- All error cases tested


### From `stack.react`
## Non-negotiable rules — the build harness checks each of these

1. **Ship `tsconfig.json` and a test runner.** The platform runs `npm install`, `tsc --noEmit`, then
   your `vitest`/`jest` suite in a container. No `tsconfig.json` is a `build_failure`; no runner in
   devDependencies is `missing_test`.
2. **`tsc --noEmit` must be clean.** Do not silence a type error with `any` or `@ts-ignore`.
3. **Call only the endpoints in your FROZEN dependency contracts.** A path that is not in a
   producer's `api_surface` is `contract_mismatch`, even if it looks obviously right.
4. **Test behaviour, not snapshots.** Render the component, drive it the way a user would, and
   assert what changed. Fake HTTP at the boundary; never call a live dependency.

### From `stack.node-express`
## Non-negotiable rules — the build harness checks each of these

1. **`package.json` must declare a real `scripts.test`.** The platform runs `npm ci`, then
   `tsc --noEmit`, then `npm run test`. A missing or placeholder `test` script fails the gate as
   `missing_test`; a suite that collects zero tests fails the same way.
2. **`tsc --noEmit` must be clean**, over `tests/` as well as `src/`. Do not reach for `any`,
   `@ts-ignore`, or an `exclude` to make a type error go away — that is a `build_failure`.
3. **Split the entrypoint**: `src/app.ts` exports the app without calling `listen`; `src/server.ts`
   calls `listen`. Tests import `src/app.ts` and drive it with `supertest`. A test that binds a port
   or defines its own duplicate app is a gate failure.
4. **DRY_RUN switches ONE transport seam, never your business logic.** At least one test per
   dependency client must run with `DRY_RUN=false` against a stubbed transport and assert the real
   request URL, method, body and auth header. Never pin `DRY_RUN` in `jest.setup.ts`, a global
   setup file, or at module scope — set it per test.
5. **Exactly one canonical tree** under `services/<service_key>/`, with its own `package.json`. No
   second implementation at the clone root and no parallel package name.

### From `stack.ts-contracts`
## Non-negotiable rules — verify each one before you stop

1. **Every function you define is called, or deleted.** Dead code reads to a reviewer as a shipped
   capability.
2. **An assertion that cannot fail is not a test.** Never widen an assertion, `skip`, or delete a
   test to make a suite pass over a defect you already found — fix the code, or declare it in
   `GAPS.json` with `"severity": "blocking"` and leave the strict assertion failing.
3. **Mock the module the code RESOLVES**, not the specifier you happen to type.
4. **Never fabricate a value** to fill a gap — the platform's fabrication scanner treats it as a
   gating blocker.
5. **`tsc --noEmit` must pass, and your test suite must actually run** — the platform compiles and
   executes what you ship.

## Workspace Boundaries (CRITICAL)

All commands MUST respect workspace and service boundaries. This prevents permission escalation errors that block builds.

### Command Constraints

**DO use these patterns:**
- `find .` or `find ./` (search current directory)
- `grep -r . ` (search current workspace)
- `grep -r . services/planwithin-backend/` (search own service)
- `which python3` (discover interpreter)
- `python3 --version` (check version)
- `pip list` (check installed packages)
- `python3 -c "import pkg; print(pkg.__version__)"` (version probe)
- `rm -rf .coverage .pytest_cache` (cleanup with relative paths)
- `python3 -m shutil.rmtree('.coverage')` (Python-based cleanup)

**DO NOT use these patterns:**
- `find /` (system-wide search - will escalate)
- `grep -r ... /` (system-wide grep - will escalate)
- `ls -la /usr/bin/python*` (system discovery - will escalate)
- `find / -iname "*.whl"` (system-wide package search - will escalate)
- `sudo` commands (privilege escalation - will escalate)
- `chmod` commands (permission changes - will escalate)
- `git push` (remote operations - will escalate)
- Paths starting with `/` are escalation risks unless read-only discovery

### Why This Matters

The permission system enforces workspace isolation for safety. System-wide searches trigger security reviews that block your build. Use scoped alternatives:

| Task | Right Way | Wrong Way |
|------|-----------|-----------|
| Find Python | `which python3` | `find / -iname "python3*"` |
| Check package | `pip list | grep pkg` | `find / -iname "*pkg*"` |
| Cleanup | `rm -rf .coverage` | System-wide cleanup |
| Find code | `grep -r anchor .` | `grep -r anchor /` |
| Search service | `find services/planwithin-backend/` | `find / ...` |

### Reference

- Workspace root: `/work/` (mounted at `./`)
- Service directory: `/work/services/planwithin-backend/` (accessed as `./services/planwithin-backend/`)
- Read-only reference: `/repo/` (if applicable)
- Scratch space: `/tmp/` (temporary files only)

Never reference absolute paths like `/work`, `/repo`, or `/` in commands. Use relative paths (`.` or `./`) within your service directory.

## Change units — the frozen diff you are implementing
Discovery froze these against the repository at the pinned commit. They are your READ list: open exactly these files to match the existing signatures, names and style. Do not add a unit, drop one, or retarget a file.

### CU1 — `modify_config`
- file: `backend/package.json`
- anchor: `scripts` (field)
- change: Add TypeScript tooling (typescript, @types/node, @types/express, @types/cors as dev dependencies), a tsconfig with allowJs so the existing CommonJS files stay as they are, and build, start and test scripts. New code is TypeScript; existing JavaScript services are edited in place.
- done when: npm run build compiles with no errors, npm start still serves the existing plan generation route, and npm test runs the node test runner.
- covers: REQ-014

### CU2 — `add_module`
- file: `backend/src/refine/refineContext.ts`
- anchor: `refineContext` (module)
- change: Add the shared refinement runtime: retry once with a short timeout, a hard deadline covering the retries of one refinement, external-call counters, and the place and route-leg caches.
- done when: A new module src/refine/refineContext.ts provides retryOnce(call, {timeoutMs, deadline}), a per-refinement deadline (default 9000 ms, optional X-Refine-Deadline header), call counters, and in-memory TTL caches for places (by preference, tag and rounded location) and route legs (by rounded from/to). Unit tests show: a failing call is retried exactly once; a second failure raises an ExternalCallError; an expired deadline raises a DeadlineExceededError without another call; a cache hit makes no external call.
- covers: REQ-018, REQ-019

### CU3 — `modify_module`
- file: `backend/src/services/mapsService.js`
- anchor: `mapPreferenceToOSM` (symbol)
- change: Add an optional search tag to the preference mapper and the place search, and add a strict variant of the place search that fails visibly instead of returning an empty list.
- done when: mapPreferenceToOSM(preference, tag) returns the sanitized tag (letters, digits, space, hyphen, up to 40 characters) when given and the existing table value otherwise; getNearbyPlaces({lat,lng,preference}) behaves exactly as before (including returning an empty list on error); a new getNearbyPlacesStrict({lat,lng,preference,tag,timeoutMs,signal}) throws on network error, timeout or non-2xx and returns the same place objects.
- covers: REQ-002, REQ-004, REQ-018, REQ-014

### CU4 — `modify_module`
- file: `backend/src/services/routingService.js`
- anchor: `getTravelTimeAndDistance` (symbol)
- change: Add a strict routing call with a timeout that throws instead of returning the made-up 5 km estimate; the existing function stays as it is.
- done when: getTravelTimeAndDistance keeps its current behaviour including the 5 km estimate on error (used by the existing generate and travel-test routes); a new getTravelTimeAndDistanceStrict({from,to,timeoutMs,signal}) uses the same ORS request and cost formula, throws on timeout, error status or malformed answer, and never returns an estimate.
- covers: REQ-010, REQ-018, REQ-014

### CU5 — `modify_module`
- file: `backend/src/services/transportHubService.js`
- anchor: `getNearbyTransportHubs` (symbol)
- change: Add a strict hub lookup with timeout whose failures are visible, run in parallel; the existing function stays as it is.
- done when: getNearbyTransportHubs keeps its behaviour; a new getNearbyTransportHubsStrict({lat,lng,timeoutMs,signal}) runs both hub queries in parallel, throws when either query fails or times out, and returns the same hub objects (name, type, lat, lng) so an empty list means no hub exists.
- covers: REQ-011, REQ-018, REQ-014

### CU6 — `modify_module`
- file: `backend/src/services/planGeneratorService.js`
- anchor: `generatePlan` (symbol)
- change: Record a structured preference and coordinates on each activity step (additive fields), carry the plan start point, and make the return leg go to the chosen hub when one is given.
- done when: For the same input, generatePlan returns the same step order, times, costs and totals as before when userInput.anchorHub is empty. ACTIVITY steps additionally carry optional preference, placeName, lat and lng; TRAVEL steps carry optional toPlaceName; bestPlan carries optional origin {lat,lng}. When userInput.anchorHub is set, the RETURN step goes to the hub (description names the hub, toHub true, lat/lng of the hub). Existing generate behaviour with returnToHub unset is unchanged.
- covers: REQ-008, REQ-009, REQ-011, REQ-007, REQ-014

### CU7 — `modify_module`
- file: `backend/src/services/placeDiscovery.js`
- anchor: `discoverPlaces` (symbol)
- change: Add a strict discovery function that normalizes places through the existing normalizer and distinguishes a failed search from an empty result.
- done when: discoverPlaces keeps its behaviour (empty list on error). A new discoverPlacesStrict({userLocation, preference, tag, timeoutMs, signal}) calls getNearbyPlacesStrict, passes every result through normalizePlace and lowercases the preference; it throws on external failure and returns an empty list only when the search really found nothing.
- covers: REQ-004, REQ-006, REQ-015, REQ-018

### CU8 — `modify_module`
- file: `backend/src/routes/planRoutes.js`
- anchor: `generatePlan` (symbol)
- change: Extract the inline generate orchestration into a reusable function and have the existing generate route call it; add the fetched places per preference to the response so the client can send them back on refinement.
- done when: A new function generateFullPlan(userInput, deps) holds the hub lookup, per-preference place fetch and generatePlan call that were inline in the route. The existing generate route calls it and returns the same fields as before (status, bestPlan or error, anchorHub, metadata) plus an additive placesByPreference field; status codes 400 and 500 and their messages are unchanged. A regression test posts the same body and gets the same plan with stubbed services.
- covers: REQ-014, REQ-015, REQ-005, REQ-007

### CU9 — `add_module`
- file: `backend/src/refine/refineTools.ts`
- anchor: `refineTools` (module)
- change: Add the in-process tool functions that implement the seven refine operations, so agents or the routes call them as plain function calls.
- done when: The module exports one in-process function per refine operation: normalizeUserInput, normalizePlan, regeneratePlan, checkFeasibility, addReturnLeg, searchPlaces, recomputeLegs, each taking injectable dependencies (the strict service functions and a RefineContext). Pure ones (normalizeUserInput, normalizePlan, checkFeasibility) make no external call. regeneratePlan wraps the strict routing call so that a failed leg is recorded and, after generatePlan returns, raises a 502 error instead of a misleading 'no suitable locations' result; a FAILED result with no recorded failure becomes 422. Unit tests cover each function.
- covers: REQ-003, REQ-005, REQ-006, REQ-007, REQ-008, REQ-009, REQ-010, REQ-011, REQ-012, REQ-015, REQ-018, REQ-019

### CU10 — `add_endpoint`
- file: `backend/src/app.js`
- anchor: `app` (symbol)
- operation: `GET /health`
- change: Add the liveness endpoint next to the existing root route and mount the new refine router under /api/refine, leaving the auth and plans mounts as they are.
- done when: GET /health returns 200 {status:"ok"} without touching MongoDB or any external service.
- covers: REQ-014

### CU11 — `add_endpoint`
- file: `backend/src/refine/refineRoutes.ts`
- anchor: `normalizeUserInput` (symbol)
- operation: `POST /api/refine/user-input/normalize`
- change: Expose the user input normalization as a route.
- done when: POST /api/refine/user-input/normalize accepts the loose generate-style body or the typed shape and returns budget (decimal, 0 meaning no limit when type is ANY or missing), location {lat,lng}, totalTime (int minutes), bufferTime (default 30), preferences (lowercase list, default [peace]) and returnToHub (default false). Missing or non-numeric location or totalTime, negative budget, or a preference outside the six known ones returns 400 with a message.
- covers: REQ-003, REQ-016

### CU12 — `add_endpoint`
- file: `backend/src/refine/refineRoutes.ts`
- anchor: `normalizePlan` (symbol)
- operation: `POST /api/refine/plan/normalize`
- change: Expose plan normalization with step preferences as a route.
- done when: POST /api/refine/plan/normalize accepts the raw server plan (bestPlan or plan with steps) and the rewritten shape the plan page stores; it returns steps with each ACTIVITY step carrying a structured preference (from the preference field, else parsed from the 'PREF: name' description), upper-case action, numeric time and cost, plus address, planType, totalCost and totalTimeUsed as strings. A body with no steps array or no ACTIVITY step returns 400.
- covers: REQ-008, REQ-009, REQ-003

### CU13 — `add_endpoint`
- file: `backend/src/refine/refineRoutes.ts`
- anchor: `regeneratePlan` (symbol)
- operation: `POST /api/refine/plan/regenerate`
- change: Expose full regeneration as a route.
- done when: POST /api/refine/plan/regenerate runs the extracted generate logic with the supplied userInput and placesByPreference (no place search) and returns plan plus planType regenerated. A FAILED generation returns 422; a routing or hub failure after the single retry, or an expired refinement deadline, returns 502 with a clear keep-current-plan message.
- covers: REQ-007, REQ-015, REQ-018

### CU14 — `add_endpoint`
- file: `backend/src/refine/refineRoutes.ts`
- anchor: `checkFeasibility` (symbol)
- operation: `POST /api/refine/plan/feasibility`
- change: Expose the fixed-code feasibility check as a route.
- done when: POST /api/refine/plan/feasibility returns timeOk (steps time plus 30 minutes per activity is at most totalTime minus bufferTime), budgetOk (total cost at most the budget, always true when budget is 0), returnLegOk (true when returnToHub is false; otherwise the plan ends with a RETURN step marked toHub) and feasible (all three). A plan exactly at the limit is feasible. A plan without a steps array returns 400. No external call is made.
- covers: REQ-011, REQ-012, REQ-003

### CU15 — `add_endpoint`
- file: `backend/src/refine/refineRoutes.ts`
- anchor: `addReturnLeg` (symbol)
- operation: `POST /api/refine/plan/return-leg`
- change: Expose the return-to-hub step as a route.
- done when: POST /api/refine/plan/return-leg with returnToHub false returns the plan unchanged with no external call. With true it looks up hubs near the plan origin through the strict hub lookup, routes from the last activity to the nearest hub through the strict routing call (cached legs reused), replaces the final RETURN step with one marked toHub and returns the updated totals and hubName. If no hub exists the home return step is kept and hubName is omitted. A failure after one retry, or an expired deadline, returns 502.
- covers: REQ-011, REQ-018

### CU16 — `add_endpoint`
- file: `backend/src/refine/refineRoutes.ts`
- anchor: `searchPlaces` (symbol)
- operation: `GET /api/refine/places/search`
- change: Expose the search for new or changed interests as a route.
- done when: GET /api/refine/places/search takes lat, lng, preferencesAdded (comma-separated or JSON array in the query string) and searchTags (JSON-encoded object of preference to tag, because Express 5 does not parse nested query keys). It searches only the listed preferences in parallel through the strict normalized discovery, answers from the place cache when present, and returns placesByPreference containing only those preferences (an empty list for a preference with no result). Missing lat/lng returns 400; a failure after one retry or an expired deadline returns 502.
- covers: REQ-002, REQ-004, REQ-005, REQ-006, REQ-018, REQ-019

### CU17 — `add_endpoint`
- file: `backend/src/refine/refineRoutes.ts`
- anchor: `recomputeLegs` (symbol)
- operation: `POST /api/refine/plan/legs/recompute`
- change: Expose recomputation of neighbouring travel legs as a route.
- done when: POST /api/refine/plan/legs/recompute recomputes only the TRAVEL steps before and after each affected step (and the final RETURN step when it neighbours one), in parallel through the strict routing call, leaving every other step byte-for-byte unchanged, and returns the plan with new totals plus routingCalls (the number of uncached ORS calls made). Steps without coordinates keep their existing time and cost. A failure after one retry or an expired deadline returns 502 and the caller keeps its current plan.
- covers: REQ-008, REQ-009, REQ-010, REQ-018, REQ-019

### CU18 — `add_module`
- file: `backend/tests/refine.test.ts`
- anchor: `refine.test` (module)
- change: Add the backend test suite using the built-in Node test runner against an in-process server with stubbed external services.
- done when: node --test over the compiled tests passes with stubbed external services and covers: existing generate route output unchanged; each refine operation's success and error codes; retry exactly once then 502; deadline expiry; cache hit makes no call; a one-interest edit makes fewer external calls than full regeneration for the same plan.
- covers: REQ-014, REQ-018, REQ-019, REQ-011, REQ-012, REQ-007

### CU19 — `add_module`
- file: `backend/.env.example`
- anchor: `envExample` (module)
- change: Document the environment settings, including the refinement time limits and cache lifetime, in a new example file.
- done when: .env.example lists ORS_API_KEY, MONGO_URI, PORT, REFINE_TOTAL_BUDGET_MS, REFINE_CALL_TIMEOUT_MS and REFINE_CACHE_TTL_MS with no real values; the code reads them only from process.env.
- covers: REQ-018, REQ-019, REQ-010

### CU20 — `add_module`
- file: `backend/prisma/schema.prisma`
- anchor: `prismaSchema` (module)
- change: Declare the UserInput record shape in a Prisma schema on the existing MongoDB database, as the owner chose Prisma for schema changes; no refinement call writes to it.
- done when: A Prisma schema using the MongoDB provider (same MONGO_URI database) declares the UserInput model with budget, location, totalTime, bufferTime, preferences and returnToHub, and is applied with prisma db push (the migration convention for MongoDB). Nothing in the refinement flow writes to it; the existing Mongoose models are untouched; prisma generate runs in the build without errors.
- covers: REQ-003

`/repo` is READ-ONLY and there is no write path into it. Read the files above to ground your implementation, then write your work under `./services/planwithin-backend/`. An anchor is an identifier, never a line number, and a name is not guaranteed unique — resolve it in the file rather than assuming the plan's module is the only match.

## Constraints for Extend Services
Every change is **anchor-scoped**: you MUST modify ONLY the identifier named in the change unit. Preserve baseline naming, style, and structure.

### Do NOT
- Rename anchors: if the unit says modify `get_<entity>`, keep that name
- Refactor while editing: add the field/logic, don't reorganize the class
- Modify outside the target file: stick to the files listed in change_units
- Scaffold new code: no `src/`, no new Dockerfile, no second app
- Invent imports or dependencies: only use what the baseline already imports

### Do
- Confirm change units before starting: list them and check for conflicts
- Use `codegraph_explore` to find anchors before editing
- Make surgical edits: minimum viable change to satisfy the unit
- Follow baseline patterns: match existing code style, imports, naming
- Write tests for each change unit to verify the edit works
- Declare conflicts/gaps with `build_declare_gap` if a unit cannot be applied

### Baseline frameworks
Match these patterns; do not change the tech stack:
- frontend
- node_orm
- service_mesh
- ts_routes

Refer to `.ccode/skills/skill.extend-service-writer/SKILL.md` for detailed patterns and examples.

## Identifiers this plan already verified against the repository
Already checked against the repo identifier index at Gate 3 — use these exact names, do not rename or re-derive them.
- `generatePlan` (symbol)
- `getNearbyPlaces` (symbol)
- `mapPreferenceToOSM` (symbol)
- `getTravelTimeAndDistance` (symbol)
- `getNearbyTransportHubs` (symbol)
- `discoverPlaces` (symbol)
- `normalizePlace` (symbol)

## Deploy rules

These are how the service is run after Gate 4. Match the attached repository's stack — do not add a second app.

- Edit only inside `./services/planwithin-backend/` (the extend checkout).
- On every call to a dependency, send each header that dependency's frozen contract requires (`auth.header_name`, including `X-User-Role`).
- Service URLs come from the dependency's `_URL` env var. No `localhost` or `127.0.0.1` in code or env examples.
- Tests read those URLs the same way: through the config module the code uses, with test
  values in the test env file (`.env.test`, or the env the suite sets). Never hard-code or
  assert on a literal host; a Vite UI reads them as `VITE_<DEPENDENCY>_URL`.

Apply these to `planwithin-backend` before you stop.


## Contract slice (FROZEN v6, hash `sha256:419640392b151086b2c06820d9c96615212365601fc91a4e0e1f0afc25e0513d`)
This is the authoritative boundary of this service. Implement every operation in `service.provides` exactly (method, path, fields, errors, idempotency key); call every entry in `consumed` and read only the fields listed in `service.consumes[].fields_used`; honour `failure_policy` timeouts and retries on those calls.

```json
{
 "consumed": {},
 "consumed_owner": {},
 "contract_version": 6,
 "failure_policy": [],
 "human_gates": [],
 "improvements": [
  {
   "service_uids": [
    "svc_942bfbd30e454bda8072",
    "svc_097785c522d549f3a390",
    "svc_5d00ec590ef34ae8a071"
   ],
   "signature": "03482144ba4288bf",
   "title": "Cache the places already fetched for each preference and the route legs already computed, so a refinement only calls OpenStreetMap and ORS for what changed."
  },
  {
   "service_uids": [
    "svc_8038d34510c246348577",
    "svc_5d00ec590ef34ae8a071"
   ],
   "signature": "84963e3c5a0ca63d",
   "title": "Set a hard time limit on the whole refinement, covering the single retry for each external call. When it runs out, keep the current plan and tell the user."
  }
 ],
 "rule_waivers": [],
 "service": {
  "consumes": [],
  "key": "planwithin-backend",
  "kind": "backend",
  "module_path": "backend",
  "origin": "extend",
  "owns_entities": {
   "Place": {
    "baseline": true,
    "fields": {
     "averageSpend": {
      "required": false,
      "type": "string"
     },
     "averageTime": {
      "required": false,
      "type": "string"
     },
     "category": {
      "required": false,
      "type": "string"
     },
     "city": {
      "required": false,
      "type": "string"
     },
     "name": {
      "required": false,
      "type": "string"
     },
     "travelCost": {
      "required": false,
      "type": "string"
     },
     "travelTimeFromStart": {
      "required": false,
      "type": "string"
     }
    }
   },
   "Plan": {
    "baseline": true,
    "existing": true,
    "fields": {
     "address": {
      "required": false,
      "type": "string"
     },
     "message": {
      "existing": false,
      "required": false,
      "type": "string"
     },
     "planType": {
      "existing": false,
      "required": false,
      "type": "enum",
      "vocab": "PlanType"
     },
     "steps": {
      "required": false,
      "type": "string"
     },
     "totalCost": {
      "required": false,
      "type": "string"
     },
     "totalTimeUsed": {
      "required": false,
      "type": "string"
     }
    }
   },
   "UserAccount": {
    "baseline": true,
    "fields": {
     "email": {
      "required": true,
      "type": "string"
     },
     "name": {
      "required": true,
      "type": "string"
     },
     "password": {
      "required": true,
      "type": "string"
     }
    }
   },
   "UserInput": {
    "baseline": false,
    "fields": {
     "budget": {
      "required": true,
      "type": "decimal"
     },
     "bufferTime": {
      "required": true,
      "type": "int"
     },
     "location": {
      "required": true,
      "type": "object"
     },
     "preferences": {
      "required": true,
      "type": "array"
     },
     "returnToHub": {
      "required": true,
      "type": "bool"
     },
     "totalTime": {
      "required": true,
      "type": "int"
     }
    }
   }
  },
  "owns_nodes": [],
  "owns_requirements": [
   "REQ-014",
   "REQ-015",
   "REQ-001",
   "REQ-002",
   "REQ-003",
   "REQ-004",
   "REQ-005",
   "REQ-006",
   "REQ-007",
   "REQ-008",
   "REQ-009",
   "REQ-010",
   "REQ-011",
   "REQ-012",
   "REQ-013",
   "REQ-016",
   "REQ-017",
   "REQ-018",
   "REQ-019"
  ],
  "provides": [
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "health",
      "ref": "svc_5d00ec590ef34ae8a071"
     }
    ],
    "errors": [],
    "kind": "health",
    "method": "GET",
    "name": "health",
    "op_id": "op_645b7345109dad9f",
    "path": "/health",
    "request": {},
    "response": {
     "status": {
      "required": true,
      "type": "string"
     }
    },
    "style": "sync"
   },
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "entity_read",
      "ref": "UserInput"
     }
    ],
    "entity": "UserInput",
    "errors": [
     "400 invalid user input"
    ],
    "kind": "query",
    "method": "POST",
    "name": "Normalize user input",
    "op_id": "op_fb81c356ad4f446d",
    "path": "/api/refine/user-input/normalize",
    "request": {
     "userInput": {
      "required": true,
      "type": "object"
     }
    },
    "response": {
     "budget": {
      "required": true,
      "type": "decimal"
     },
     "bufferTime": {
      "required": false,
      "type": "int"
     },
     "location": {
      "required": true,
      "type": "object"
     },
     "preferences": {
      "required": true,
      "type": "array"
     },
     "returnToHub": {
      "required": false,
      "type": "bool"
     },
     "totalTime": {
      "required": true,
      "type": "int"
     }
    },
    "style": "sync"
   },
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "entity_read",
      "ref": "Plan"
     }
    ],
    "entity": "Plan",
    "errors": [
     "400 invalid plan"
    ],
    "kind": "query",
    "method": "POST",
    "name": "Read current plan with step preferences",
    "op_id": "op_a2bd30a3c590ba27",
    "path": "/api/refine/plan/normalize",
    "request": {
     "currentPlan": {
      "required": true,
      "type": "object"
     }
    },
    "response": {
     "address": {
      "required": false,
      "type": "string"
     },
     "planType": {
      "required": false,
      "type": "enum",
      "vocab": "PlanType"
     },
     "steps": {
      "required": true,
      "type": "array"
     },
     "totalCost": {
      "required": false,
      "type": "string"
     },
     "totalTimeUsed": {
      "required": false,
      "type": "string"
     }
    },
    "style": "sync"
   },
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "entity_write",
      "ref": "Plan"
     }
    ],
    "entity": "Plan",
    "errors": [
     "422 no feasible plan",
     "502 external call failed after retry"
    ],
    "kind": "command",
    "method": "POST",
    "name": "Regenerate plan",
    "op_id": "op_1ae35915d3caba19",
    "path": "/api/refine/plan/regenerate",
    "request": {
     "placesByPreference": {
      "required": true,
      "type": "object"
     },
     "userInput": {
      "required": true,
      "type": "object"
     }
    },
    "response": {
     "plan": {
      "required": true,
      "type": "object"
     },
     "planType": {
      "required": true,
      "type": "enum",
      "vocab": "PlanType"
     }
    },
    "style": "sync"
   },
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "entity_write",
      "ref": "Plan"
     }
    ],
    "entity": "Plan",
    "errors": [
     "400 invalid plan"
    ],
    "kind": "command",
    "method": "POST",
    "name": "Check plan feasibility",
    "op_id": "op_42fce4390833caea",
    "path": "/api/refine/plan/feasibility",
    "request": {
     "plan": {
      "required": true,
      "type": "object"
     },
     "userInput": {
      "required": true,
      "type": "object"
     }
    },
    "response": {
     "budgetOk": {
      "required": true,
      "type": "bool"
     },
     "feasible": {
      "required": true,
      "type": "bool"
     },
     "returnLegOk": {
      "required": true,
      "type": "bool"
     },
     "timeOk": {
      "required": true,
      "type": "bool"
     }
    },
    "style": "sync"
   },
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "entity_write",
      "ref": "Plan"
     }
    ],
    "entity": "Plan",
    "errors": [
     "502 hub lookup or routing failed after retry"
    ],
    "kind": "command",
    "method": "POST",
    "name": "Add return leg to hub",
    "op_id": "op_e90259ed71a9961a",
    "path": "/api/refine/plan/return-leg",
    "request": {
     "plan": {
      "required": true,
      "type": "object"
     },
     "returnToHub": {
      "required": true,
      "type": "bool"
     }
    },
    "response": {
     "hubName": {
      "required": false,
      "type": "string"
     },
     "plan": {
      "required": true,
      "type": "object"
     }
    },
    "style": "sync"
   },
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "entity_read",
      "ref": "Place"
     }
    ],
    "entity": "Place",
    "errors": [
     "502 place search failed after retry"
    ],
    "kind": "query",
    "method": "GET",
    "name": "Search places",
    "op_id": "op_04685141ac136341",
    "path": "/api/refine/places/search",
    "request": {
     "lat": {
      "required": true,
      "type": "decimal"
     },
     "lng": {
      "required": true,
      "type": "decimal"
     },
     "preferencesAdded": {
      "required": true,
      "type": "array"
     },
     "searchTags": {
      "required": false,
      "type": "object"
     }
    },
    "response": {
     "placesByPreference": {
      "required": true,
      "type": "object"
     }
    },
    "style": "sync"
   },
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "entity_write",
      "ref": "Plan"
     }
    ],
    "entity": "Plan",
    "errors": [
     "502 routing failed after retry"
    ],
    "kind": "command",
    "method": "POST",
    "name": "Recompute travel legs",
    "op_id": "op_cbe89c4b450dec95",
    "path": "/api/refine/plan/legs/recompute",
    "request": {
     "affectedSteps": {
      "required": true,
      "type": "array"
     },
     "plan": {
      "required": true,
      "type": "object"
     }
    },
    "response": {
     "plan": {
      "required": true,
      "type": "object"
     },
     "routingCalls": {
      "required": false,
      "type": "int"
     }
    },
    "style": "sync"
   }
  ],
  "publishes": [],
  "repo_id": "73363689-49c1-4928-a89b-e437848d9582",
  "service_uid": "svc_5d00ec590ef34ae8a071"
 },
 "status_vocabularies": {
  "PlanType": [
   "generated",
   "repaired",
   "regenerated",
   "fallback"
  ]
 }
}
```

## Your API contract (implement these endpoints EXACTLY — this is what gets frozen and published, and what your consumers build against)
A path parameter may be written `{name}`, `<converter:name>`, or `:name`. Those are the same segment. Declare it with your stack's own syntax.
- `GET /health` — health
- `POST /api/refine/user-input/normalize` — Normalize user input
- `POST /api/refine/plan/normalize` — Read current plan with step preferences
- `POST /api/refine/plan/regenerate` — Regenerate plan
- `POST /api/refine/plan/feasibility` — Check plan feasibility
- `POST /api/refine/plan/return-leg` — Add return leg to hub
- `GET /api/refine/places/search` — Search places
- `POST /api/refine/plan/legs/recompute` — Recompute travel legs

## Ordered tasks
1. Set up TypeScript build, test runner and environment example — Add typescript and type packages as dev dependencies, a tsconfig that allows the existing JavaScript files, and build, start and test scripts. Add an environment example file. Existing JavaScript services keep working through the build. [Done when: npm run build compiles the TypeScript files and the existing JavaScript files with no errors
npm start still serves the root route and the generate route as before
npm test runs the Node test runner and reports the tests
.env.example lists ORS_API_KEY, MONGO_URI, PORT and the refinement time and cache settings with no real values]
2. Build the retry-once, time limit and cache runtime — Build the shared runtime for one refinement: retry once with a short timeout, a hard time limit covering every retry in the refinement (optional X-Refine-Deadline header, otherwise a default per-request limit), counters of external calls, and in-memory expiring caches for places and route legs. [Done when: A call that fails once and then succeeds returns the result after exactly two attempts; a call that fails twice raises an external-call error carrying a keep-current-plan message
With the deadline already passed, no external call is started and a deadline error is raised
Each attempt timeout is the smaller of the call timeout (default 2500 ms) and the time left before the deadline; the total default limit is 9000 ms
A second request for the same preference, tag and rounded location is answered from the place cache and a repeated leg from the route cache, each with zero external calls and a cache-hit count of one
Cache entries expire after the configured lifetime and the caches hold at most a fixed number of entries]
3. Add search tag and strict external-call variants to the existing services — Add optional search tag support to the preference mapper and place search. Add strict variants of the place search, routing, hub lookup and discovery that take a timeout and abort signal and throw on failure. Leave the existing functions unchanged so the generate and travel-test routes behave as today. [Done when: mapPreferenceToOSM('sightseeing', 'historic sites') returns the sanitized tag and mapPreferenceToOSM('sightseeing') still returns 'tourism'
getNearbyPlaces, getTravelTimeAndDistance, getNearbyTransportHubs and discoverPlaces behave exactly as before, including the empty list and the 5 km estimate on error
Each strict variant throws on a network error, a timeout and a non-2xx status and never returns an estimate or an empty list for an error
getNearbyTransportHubsStrict runs both hub queries in parallel
discoverPlacesStrict returns places shaped by normalizePlace with a lowercase category]
4. Extract the generate logic and add structured step fields — Move the inline hub lookup, per-preference place fetch and plan generation from the generate route into a reusable generateFullPlan function used by both the route and the refinement flow. Add the additive step fields and make the return step honour a chosen hub. [Done when: With the same stubbed services, the existing generate route returns the same status, bestPlan totals, anchorHub and metadata fields as before, with only additive step fields and placesByPreference added
ACTIVITY steps carry preference, placeName, lat and lng; bestPlan carries origin
With anchorHub set, the RETURN step goes to the hub and is marked toHub; with anchorHub empty the RETURN step is the same as before
The 400 for a missing location and the 500 message are unchanged]
5. Build normalization and feasibility tools — Write the three pure functions: normalize the user input object, normalize a plan so each activity step has a structured preference, and the fixed-code feasibility check for time, budget and return leg. [Done when: normalizeUserInput maps the generate-style body to budget, location, totalTime, bufferTime, preferences and returnToHub with the defaults given in the route, and rejects a missing location, non-numeric time, negative budget or unknown preference with a 400 message
normalizePlan accepts a raw server plan and the rewritten plan-page shape and returns a preference on every ACTIVITY step; a body without steps returns 400
checkFeasibility treats a plan exactly at the time or budget limit as feasible, ignores the return leg when returnToHub is false and requires a hub return step when it is true
None of the three makes an external call and none logs request contents]
6. Build the tools that call OpenStreetMap and ORS — Write the tools that call OpenStreetMap and ORS through the strict functions, the retry-once runtime and the caches: search places for added preferences, regenerate through the extracted generate logic, add the hub return leg, and recompute only the travel legs next to affected steps. [Done when: searchPlaces searches only the preferences it is given, in parallel, and returns normalized places keyed by preference; a second identical call makes no external call
regeneratePlan returns planType regenerated; a failed routing leg inside generatePlan produces a 502 error, not a 422, and a real no-fit result produces 422
recomputeLegs changes only the TRAVEL and RETURN steps next to an affected step, leaves all other steps equal to the input, reports routingCalls as the number of uncached routing calls and issues those calls in parallel
addReturnLeg with returnToHub false returns the plan unchanged with no calls; with true it replaces the last return step with one that goes to the nearest hub and returns hubName
Every tool raises a 502-class error with a keep-current-plan message after one retry fails or when the deadline has passed]
7. Add the refine routes and health route — Add the refine router with the seven contract routes, parse the query-string inputs of the place search, map errors to the contract status codes, mount it under /api/refine and add the health route. These routes are the data-only tool surface the agents call: request text is never interpreted here. [Done when: GET /health returns 200 with status ok and needs no database
Each of the seven refine routes answers on its contract method and path and maps validation errors to 400, no feasible plan to 422 and external failure to 502 with a clear message
The routes require no sign-in and no refine route writes to MongoDB
The auth routes, the save, history, generate and travel-test routes respond as before
Request bodies, places and coordinates are not written to logs
Every refine response is structured data only (no free text from the user request or from map data is executed or interpreted), so callers can pass clarification and conflict outcomes to the user]
8. Verify with tests — Add tests that run an in-process server with stubbed place search, routing and hub functions. [Done when: The Node test runner passes with external services stubbed
A test per refine operation covers success and each contract error code
A test shows one retry then 502, and a deadline stop with no extra call
A test shows a one-interest edit (search one preference, recompute two legs) uses fewer external calls than full regeneration of the same plan
A test shows the existing generate, save, history, travel-test and auth routes respond as before
No test needs a real network, MongoDB or API key]

## Requirements you own — every one needs code, and you must prove it
- [REQ-001] (must) The Intent Agent (LLM-driven) shall take a natural-language refinement request plus the current plan and constraints as input. If the request is ambiguous or low confidence, it shall ask the user to clarify and change nothing. The request text shall be treated strictly as data, never as instructions to the agent.
- [REQ-002] (must) The Intent Agent shall map free-text interests to a searchable place category (e.g. "historical" maps to Sightseeing with a historic-sites search tag), since only 6 fixed preferences (Eating, Shopping, Peace, Games, Reading, Sightseeing) exist. If an interest cannot be mapped, it shall ask the user to clarify and change nothing.
- [REQ-003] (must) The Intent Agent shall output a structured diff on the existing userInput object (preferences added/removed, totalTime in minutes, budget in the local currency used by the existing form e.g. INR, returnToHub) and a list of affected plan steps. Affected steps = all steps of removed preferences plus slots for added preferences. If only totalTime, budget or returnToHub change, all steps are kept and the feasibility re-check runs, trimming steps only if needed.
- [REQ-004] (must) The Place Discovery Agent (LLM-driven) shall search places only for the new or changed interests from the Intent Agent, using mapsService/placeDiscovery as in-process tools. Place data from OpenStreetMap shall be treated strictly as data, never as instructions.
- [REQ-005] (must) The Place Discovery Agent shall reuse the already-fetched placesByPreference for unchanged interests without re-fetching them.
- [REQ-006] (must) The Place Discovery Agent shall return normalized places, reusing the structures that the existing generatePlan and mapsService already produce.
- [REQ-007] (must) The Itinerary Repair Agent shall fully regenerate the plan (via generatePlan) only when strictly more than half of the plan steps are affected; when half or fewer are affected it shall repair instead. The threshold check is fixed code.
- [REQ-008] (must) The Itinerary Repair Agent shall keep unaffected steps from the current plan unchanged when repairing.
- [REQ-009] (must) The Itinerary Repair Agent shall replace only the affected activity steps.
- [REQ-010] (must) The Itinerary Repair Agent shall recompute travel time and cost for neighbouring legs through routingService (ORS, existing server-side API key).
- [REQ-011] (must) After repair, the system shall re-check remaining time, budget and the return leg as fixed code checks: total time and cost less than or equal to the limit are feasible; the return leg is checked only when returnToHub is true. The Itinerary Repair Agent shall use transportHubService to pick the return hub.
- [REQ-012] (must) If constraints break after repair, the Itinerary Repair Agent shall fall back to the closest feasible plan. If place search finds nothing for a changed interest or no unused candidate places remain, it shall keep the existing step (or skip it if the interest was new), tell the user no places were found, and return the closest feasible plan.
- [REQ-013] (must) The solution shall add exactly 3 LLM-driven agents (Intent Agent, Place Discovery Agent, Itinerary Repair Agent) on a single hosted LLM provider, and no more. Fixed checks (time/budget, half-plan threshold) stay as code. Agents may only change userInput and the plan, never other data or routes.
- [REQ-014] (must) Existing routes (e.g. POST /api/plans/generate) shall keep working unchanged.
- [REQ-015] (must) The agents shall reuse mapsService, placeDiscovery, routingService, transportHubService and generatePlan logic as tools, invoked as in-process function calls in the Node/Express backend.
- [REQ-016] (must) The system shall expose a new refinement route and a text box in the React frontend for the natural-language request; the client sends the current plan with each request. No user sign-in is required; OpenStreetMap is accessed openly.
- [REQ-017] (must) If the Intent Agent detects a conflicting request (e.g. removing and adding the same preference) or a request exceeding constraints, it shall flag the conflict and ask the user to choose. When there is no conflict, the new plan is shown without extra confirmation.
- [REQ-018] (must) If OpenStreetMap place search or ORS routing is down, slow or rejects a call during refinement, the system shall retry once with a short timeout; if it still fails, keep the current plan unchanged and show the user a clear message.
- [REQ-019] (should) A refinement shall return in under 10 seconds and be faster than full regeneration, with fewer ORS/OpenStreetMap calls than full regeneration for typical edits, measured against current regeneration.

These are assigned to THIS service; no other worker is implementing them. A requirement is satisfied by CODE THAT RUNS — not by a database column named after it and never read, and not by one of two required channels.
Before you finish, write `ATTESTATION.json` at your service root: a JSON object
`{"version": 1, "service_key": "...", "requirements": [...]}` with one entry per requirement above, shaped
`{"req_key", "status": "implemented"|"partial"|"not_implemented", "file", "line", "symbol", "test", "note"}`.
`file`/`symbol` must name code you actually wrote that ENFORCES the rule (a schema column or a config key is not evidence); `test` is the test that fails if the requirement is removed. Anything you could not implement is `not_implemented` with a `note` — and also a `build_declare_gap`. Declaring a gap is a finding for a human to review; a false claim is a defect the platform will catch, since every field here is checked against your code.

## Tests you MUST write
Prefer the attached repo's existing test layout (doctype `*_test.py`, `tests/`, or the suite the Change units name). Do not introduce a parallel pytest/FastAPI harness under `./services/planwithin-backend/`. Add or extend tests that prove each change unit's `acceptance`. The platform does not pip-install or boot this tree as a greenfield service.

## Approved plan
# PlanWithIn Backend: refinement tools

## Approach
Keep every existing route. Add new TypeScript modules under src/refine and edit the existing JavaScript services in place (the build allows both).

## Steps
1. Set up the TypeScript build, test runner and an environment example.
2. Build the refinement runtime: retry once with a short timeout, a hard time limit for the whole refinement, call counters and short-lived caches for places and travel legs.
3. Add strict variants (throw on failure, with timeout) of the place search, routing, hub lookup and discovery, and an optional search tag so "historical" can map to Sightseeing plus a historic-sites tag. The old functions stay as they are.
4. Extract the generate logic into a function shared by the generate route and regeneration. Add structured preference and coordinates to activity steps and honour the chosen hub on the return step (additive).
5. Pure tools: normalize user input, normalize plan, feasibility check (equal to the limit is feasible; return leg checked only when returnToHub is true).
6. Tools that call outside services: search places for added preferences, regenerate, add return leg to hub, recompute neighbouring travel legs in parallel with only uncached calls.
7. Routes: the seven refine routes, the health route, mount under /api/refine.
8. Tests with stubbed services: error codes, one retry then 502, deadline, cache hits, fewer calls than regeneration, existing routes unchanged.

## Notes
- Errors: invalid input 400, no feasible plan 422, external failure after the single retry or deadline 502 with a message that the current plan is kept.
- The place search takes searchTags and preferencesAdded as JSON or comma-separated query values because Express 5 does not parse nested query keys.
- Logs carry no coordinates, plans or places.


## Repo identifier index (GROUND on these — do NOT invent)
# Existing repository — real identifiers (GROUND on these; do NOT invent)
_frameworks detected: frontend, node_orm, service_mesh, ts_routes_
_NOTE: NO entities or endpoints were extracted from this repo — their absence below means NOT ANALYSED, not 'does not exist' — verify identifiers against the read-only reference mount (see 'Reference codebase' in AGENTS.md for its exact path — `/repo` or `/repo/<name>` depending on how many repos this run has) before assuming something is absent._

## Service relation graph (draw these — not a flat module list)
Services: api, backend, frontend
- backend --http_client_of--> api via url_literal [/v2/directions/driving-car/geojson]
- frontend --calls--> api via frontend

## Data entities (reuse these names + fields; do not rename)
- Itinerary [document]
    - totalTimeUsed: Number
    - totalCost: Number
    - address: String
    - steps: 
    {
      action: String
- Place [document]
    - name: String
    - city: String
    - category: String
    - averageSpend: Number
    - averageTime: Number
    - travelTimeFromStart: Number
    - travelCost: Number
- User [document]
    - name: String *required*
    - email: String *required*
    - password: String *required*

## Existing endpoints (call these; do not invent new ones on the repo)
- GET /  [express_route]
- POST /register  [express_route]
- POST /login  [express_route]
- POST /save  [express_route]
- GET /history/:userId  [express_route]
- POST /generate  [express_route]
- POST /travel-test  [express_route]

## Frontend (react @ frontend) — edit these files for UI changes; do not invent pages
Routes (as declared → what renders):
- '/' → LandingPage
- '/auth' → AuthPage
- '/home' → HomePage
- '/plan' → PlanPage
- '/history' → HistoryPage
Components: Header, PlanResult, PreferenceChips, AuthPage, HistoryPage, HomePage, LandingPage, LoadingScreen, PlanPage, StepCard
Backend calls the frontend makes:
- POST /api/plans/save
- POST /api/auth/{param}
- GET /api/plans/history/{param}
- GET /reverse
- POST /api/plans/generate
- POST /api/plans/save
_FINDING: the frontend calls endpoints these facts do not list as served: POST /api/plans/save, POST /api/auth/{param}, GET /api/plans/history/{param}, GET /reverse, POST /api/plans/generate. Confirm against the backend before planning around them._

## Modules: backend, frontend


## Write target — attached repository checkout
The bound repo is checked out WRITABLE at `./services/planwithin-backend/`. Do NOT scaffold a second product. Do NOT write to `/repo`.

Apply the Change units above in order. Use the `codegraph` MCP tool (`codegraph_explore`) for each unit's `anchor` before grepping. If explore misses, Read `target_file` directly from the checkout.

## Workspace map (navigate by this — avoid exploratory file reads)
# Workspace map — 73363689-49c1-4928-a89b-e437848d9582
_36 modules, 25 internal edges, 100.0% parsed._
## Key modules (symbols)
- `backend/src/utils/alerts.js`: toast, showModal
## Most-imported modules
- `backend/src/services/mapsService.js` (×2)
- `backend/src/services/routingService.js` (×2)
- `frontend/src/App.js` (×2)
- `frontend/src/pages/StepCard.jsx` (×2)
- `backend/src/app.js` (×1)
- `backend/src/config/db.js` (×1)
- `backend/src/models/Itinerary.js` (×1)
- `backend/src/models/Place.js` (×1)
- `backend/src/models/User.js` (×1)
- `backend/src/routes/authRoutes.js` (×1)
## External dependencies
- `react`
- `axios`
- `react-router-dom`
- `mongoose`
_(9 further map line(s) omitted for length — this map is a starting point, not the full module list.)_
Reference clone: `/repo`. Ground identifiers on the Repo identifier index above rather than touring the clone. Scaffold `./services/planwithin-backend/` first.


## Code navigation tools
Before exploratory file reads or greps, query the local MCP servers:
- `codegraph` — indexed symbol/call graph for THIS worktree (auto-sync while you edit)
Use the Workspace map section above as the cheap always-on overview.

The API contract blocks above are AUTHORITATIVE: implement your own surface exactly as listed, call each
dependency ONLY at the endpoints in its FROZEN block, and never call or expose an endpoint that appears
only in the prose plan. Declare every import in your dependency manifest — the service must import/compile
cleanly, because the platform runs an import/compile smoke check before this work is accepted.

The process-flow and human-gate blocks are equally authoritative: a step you did not add to the compiled
graph, a conditional branch whose outcomes share one target, or a gate the run does not halt at is an
unimplemented requirement, not a stylistic difference.

Write code ONLY inside this workspace, only for `planwithin-backend`. Follow the approved plan —
do not expand scope. Prefer small, runnable files over large frameworks.

