---

## Service: planwithin-frontend

- kind: ui
- title: PlanWithIn Frontend
- origin: extend
- tech_stack: language=typescript, framework=express, frontend_framework=react
- plan_status: approved
- assigned stack skill(s): `stack.react` (`.ccode/skills/stack-react/SKILL.md`), `stack.node-express` (`.ccode/skills/stack-node-express/SKILL.md`), `stack.ts-contracts` (`.ccode/skills/stack-ts-contracts/SKILL.md`), `role.ui-design` (`.ccode/agents/role-ui-design.md`) — open the path in brackets for the FULL body; the
  non-negotiable subset is inlined below so you cannot miss it

## Planned service (extend)
- origin: `extend`
- service_key: `planwithin-frontend`
- kind: `ui`
- display_name: PlanWithIn Frontend
- responsibility: After this change, the React frontend adds a refinement text box on the plan page, sends the current plan with each request, and shows clarification prompts, fallback notices and the refined plan without sign-in. Does NOT own plan or place records (planwithin-backend), flow sequencing (the orchestrator) or any agent logic.
- depends_on_service_keys: `refinement-orchestrator`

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
- `grep -r . services/planwithin-frontend/` (search own service)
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
| Search service | `find services/planwithin-frontend/` | `find / ...` |

### Reference

- Workspace root: `/work/` (mounted at `./`)
- Service directory: `/work/services/planwithin-frontend/` (accessed as `./services/planwithin-frontend/`)
- Read-only reference: `/repo/` (if applicable)
- Scratch space: `/tmp/` (temporary files only)

Never reference absolute paths like `/work`, `/repo`, or `/` in commands. Use relative paths (`.` or `./`) within your service directory.

## Change units — the frozen diff you are implementing
Discovery froze these against the repository at the pinned commit. They are your READ list: open exactly these files to match the existing signatures, names and style. Do not add a unit, drop one, or retarget a file.

### CU2 — `modify_module`
- file: `frontend/src/pages/HomePage.jsx`
- anchor: `generatePlan` (symbol)
- change: Add the return-to-hub switch to the preference form, and store the original userInput, raw plan and places found per preference when the plan is generated
- done when: After a successful generate, sessionStorage planData contains activePlan (raw), planType, userInput (preferences, totalTime, bufferTime, budget, returnToHub, lat, lng) and placesByPreference when the server returns it; the form has a return-to-hub toggle sent as returnToHub; the generate request path and the rest of its body are unchanged.

### CU3 — `add_module`
- file: `frontend/src/App.js`
- anchor: `App` (symbol)
- change: Add a refine API client module (src/api/refineClient.js) and shared plan-shape helpers (src/utils/planShape.js) extracted from the plan page normaliser
- done when: A helper that POSTs {userInput, currentPlan, requestText, placesByPreference?, clarificationAnswer?} to /api/plans/refine with no Authorization header, aborts after 12 seconds, and returns a normalised result {status, plan, planType, message, userInput, suggestedOptions, clarifyingQuestion, placesByPreference} or a typed error (invalid_request for 400, time_limit for 504 or abort, network); unit tests mock axios for each status and each error.

### CU4 — `add_module`
- file: `frontend/src/pages/StepCard.jsx`
- anchor: `StepCard` (symbol)
- change: Add the refinement panel component (text box, clarification card, notices, error and loading states) next to the existing step card
- done when: New component src/components/RefinePanel.jsx built only from Tailwind utilities: a labelled text area with a submit button, a loading state that disables input, an error banner (red style used on the home page), a fallback notice banner, a kept-unchanged notice, a no-places-found message, and a clarification card showing the clarifying question with one button per suggested option and a free-text answer field. It is rendered by the plan page.

### CU1 — `modify_module`
- file: `frontend/src/pages/PlanPage.jsx`
- anchor: `PlanPage` (symbol)
- change: Add the refinement text box, clarification card, fallback and kept-unchanged notices and refined-plan rendering to the plan page; keep the raw backend plan beside the displayed one
- done when: On /plan a signed-out visitor can type a request, submit it, and see the refined plan, a clarification question with option buttons, a fallback notice or a kept-unchanged message; the shown plan is unchanged until a plan is returned; sessionStorage planData also holds userInput, rawPlan, planType and placesByPreference.

### CU5 — `modify_module`
- file: `frontend/src/App.test.js`
- anchor: `App` (symbol)
- change: Replace the stale starter test and add tests for the refine client, the panel and the plan page refinement flows
- done when: The stale 'learn react' test is replaced by a smoke test that renders the app; new tests cover the refine client, the refinement panel and the plan page flows with axios mocked; npm test passes.

`/repo` is READ-ONLY and there is no write path into it. Read the files above to ground your implementation, then write your work under `./services/planwithin-frontend/`. An anchor is an identifier, never a line number, and a name is not guaranteed unique — resolve it in the file rather than assuming the plan's module is the only match.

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
- `PlanPage` (symbol)
- `generatePlan` (symbol)
- `StepCard` (symbol)
- `App` (symbol)

## Deploy rules

These are how the service is run after Gate 4. Match the attached repository's stack — do not add a second app.

- Edit only inside `./services/planwithin-frontend/` (the extend checkout).
- On every call to a dependency, send each header that dependency's frozen contract requires (`auth.header_name`, including `X-User-Role`).
- Service URLs come from the dependency's `_URL` env var. No `localhost` or `127.0.0.1` in code or env examples.
- Tests read those URLs the same way: through the config module the code uses, with test
  values in the test env file (`.env.test`, or the env the suite sets). Never hard-code or
  assert on a literal host; a Vite UI reads them as `VITE_<DEPENDENCY>_URL`.

Apply these to `planwithin-frontend` before you stop.


## Reviewer change request (REWORK — modify the EXISTING code in `./services/planwithin-frontend/`, do not rebuild from scratch)
### Reviewer note for `planwithin-frontend`
align API calls with frozen contract paths; fix contract_mismatch on consumer → planwithin-backend endpoints. Expand the defect summary in the UI for the exact paths.

## Contract slice (FROZEN v6, hash `sha256:419640392b151086b2c06820d9c96615212365601fc91a4e0e1f0afc25e0513d`)
This is the authoritative boundary of this service. Implement every operation in `service.provides` exactly (method, path, fields, errors, idempotency key); call every entry in `consumed` and read only the fields listed in `service.consumes[].fields_used`; honour `failure_policy` timeouts and retries on those calls.

```json
{
 "consumed": {
  "op_975c49baf74edcac": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "trigger",
     "ref": "trigger"
    }
   ],
   "errors": [
    "400 invalid request",
    "504 refinement time limit reached, current plan kept"
   ],
   "kind": "trigger",
   "method": "POST",
   "name": "Refine plan",
   "op_id": "op_975c49baf74edcac",
   "path": "/api/plans/refine",
   "request": {
    "clarificationAnswer": {
     "required": false,
     "type": "string"
    },
    "currentPlan": {
     "required": true,
     "type": "object"
    },
    "placesByPreference": {
     "required": false,
     "type": "object"
    },
    "requestText": {
     "required": true,
     "type": "string"
    },
    "userInput": {
     "required": true,
     "type": "object"
    }
   },
   "response": {
    "clarifyingQuestion": {
     "required": false,
     "type": "string"
    },
    "message": {
     "required": false,
     "type": "string"
    },
    "placesByPreference": {
     "required": false,
     "type": "object"
    },
    "plan": {
     "required": false,
     "type": "object"
    },
    "planType": {
     "required": false,
     "type": "enum",
     "vocab": "PlanType"
    },
    "status": {
     "required": true,
     "type": "enum",
     "vocab": "RefineStatus"
    },
    "suggestedOptions": {
     "required": false,
     "type": "array"
    },
    "userInput": {
     "required": false,
     "type": "object"
    }
   },
   "style": "sync"
  }
 },
 "consumed_owner": {
  "op_975c49baf74edcac": "svc_8038d34510c246348577"
 },
 "contract_version": 6,
 "failure_policy": [],
 "human_gates": [],
 "improvements": [
  {
   "service_uids": [
    "svc_25e5360ec39341209c07",
    "svc_8038d34510c246348577",
    "svc_8917a3ea88b74ec68d95"
   ],
   "signature": "8f54da4640d479b9",
   "title": "When the request is ambiguous, an interest can't be mapped, or two changes conflict, ask one combined clarifying question with suggested options. Keep the plan unchanged until the user answers."
  }
 ],
 "rule_waivers": [],
 "service": {
  "consumes": [
   {
    "fields_used": [
     "requestText",
     "currentPlan",
     "userInput",
     "placesByPreference",
     "clarificationAnswer",
     "status",
     "plan",
     "planType",
     "message",
     "clarifyingQuestion",
     "suggestedOptions"
    ],
    "op_id": "op_975c49baf74edcac"
   }
  ],
  "key": "planwithin-frontend",
  "kind": "ui",
  "module_path": "frontend",
  "origin": "extend",
  "owns_entities": {},
  "owns_nodes": [],
  "owns_requirements": [],
  "provides": [],
  "publishes": [],
  "repo_id": "73363689-49c1-4928-a89b-e437848d9582",
  "service_uid": "svc_8917a3ea88b74ec68d95"
 },
 "status_vocabularies": {
  "PlanType": [
   "generated",
   "repaired",
   "regenerated",
   "fallback"
  ],
  "RefineStatus": [
   "applied",
   "needs_clarification",
   "kept_unchanged",
   "fallback"
  ]
 }
}
```

## Calls you MUST make (declared in your approved plan)
- `POST /api/plans/refine` on `refinement-orchestrator` — Refine plan
    - MUST use `response` field `requestText`
    - MUST use `response` field `currentPlan`
    - MUST use `response` field `userInput`
    - MUST use `response` field `placesByPreference`
    - MUST use `response` field `clarificationAnswer`
    - MUST use `response` field `status`
    - MUST use `response` field `plan`
    - MUST use `response` field `planType`
    - MUST use `response` field `message`
    - MUST use `response` field `clarifyingQuestion`
    - MUST use `response` field `suggestedOptions`
A `webhook` entry means the dependency calls YOU back — implement and publish the callback endpoint named above. Replacing it with a poll is a different system, not an implementation detail. A field listed under a call was VERIFIED to exist at Gate 3 — read it from the response; do not fabricate a substitute if it looks absent.

## Dependency contracts (FROZEN — build against these, never redesign them)
A path parameter may be written `{name}`, `<converter:name>`, or `:name`. Those are the same segment. Call it with your stack's own syntax.
### `refinement-orchestrator`
- Reference mock (Prism) may be available at http://mock-refinement-orchestrator:5100 for inspecting example responses — you are NOT required to call it; implement to the contract below.
- `GET /health` — health
- `POST /api/plans/refine` — Refine plan
- `POST /events/PlanRegenerated` — Receive PlanRegenerated
- `POST /events/PlanRepairChecked` — Receive PlanRepairChecked
- `POST /events/UserInputDiffReady` — Receive UserInputDiffReady
- `POST /events/PlacesReady` — Receive PlacesReady

## Ordered tasks
1. Preference form (as-is): return-to-hub switch and stored generate context — Screen: Preference form (as-is), the existing home page. It must keep showing preferences, total time and budget, and gains a return-to-hub switch (Tailwind, same card style as Budget Strategy). Its action Generate My Plan regenerates the whole plan and sends returnToHub in the generate request body. After a successful generate, save in sessionStorage planData: the raw plan, planType, the userInput object (lat, lng, totalTime, bufferTime, preferences, budget, returnToHub) and the places found per preference when the server returns them. Everything else about the generate call stays as it is. [Done when: The Preference form (as-is) screen still shows the six preferences (Eating, Shopping, Peace, Games, Reading, Sightseeing), total time, budget and a return-to-hub switch
Toggling return-to-hub changes the returnToHub value in the generate request body; the Generate My Plan button regenerates the whole plan
After generate, sessionStorage planData holds activePlan, planType, userInput and placesByPreference when returned
The generate flow still navigates to /plan as before]
2. Refine plan API client and shared plan-shape helper — Create src/api/refineClient.js: one function that calls POST /api/plans/refine (Refine plan) with axios, using the same backend base address the other pages use, defined once in this module, with a 12 second timeout. It returns the response fields (status, plan, planType, message, userInput, suggestedOptions, clarifyingQuestion, placesByPreference) or throws a typed error. Create src/utils/planShape.js by moving the step-normalising logic out of the plan page effect so the first load and a refined plan share it. No retry here: the server owns the single retry and the time limit. [Done when: POST /api/plans/refine is sent with userInput, currentPlan, requestText and optional placesByPreference and clarificationAnswer, and no Authorization header
A 400 response yields an invalid_request error, a 504 response or a 12 second abort yields a time_limit error, a dropped connection yields a network error
The returned status is one of applied, needs_clarification, kept_unchanged, fallback; any other value is treated as kept_unchanged
Plan-shape helper turns a raw backend plan into the display plan (same time and cost rules as the plan page has today) and the plan page uses it]
3. Refinement panel with one combined clarification question — Build src/components/RefinePanel.jsx with Tailwind utilities only. It holds the text area and submit button, the loading state, the error banner and notices, and the clarification card: one combined question, a button for each suggested option, a free-text field and a cancel action. This is the single place the user is asked to step in, so the user answers once and the plan is kept unchanged until the answer is sent. [Done when: When the server asks to clarify, one card shows the single combined clarifying question with a button per suggested option plus a free-text answer field, and the plan on screen stays unchanged
Choosing an option or typing an answer re-sends the same request with clarificationAnswer set
Empty clarifyingQuestion falls back to the message text; empty suggestedOptions shows only the free-text field
Cancel dismisses the card without changing the plan]
4. Wire refinement into the plan page for every outcome — In PlanPage keep the raw backend plan, userInput, placesByPreference and planType in state and sessionStorage next to the displayed plan, read from router state or sessionStorage planData. Render RefinePanel under the step list. On submit call the refine client; for each status update the plan, heading, notices or clarification card as described. Keep planType in sessionStorage (it is lost today). Refinement never requires sign-in; save and history keep their existing login rules. [Done when: Submitting text sends the raw current plan, the stored original userInput and the cached placesByPreference to Refine plan, and works with no user stored in localStorage and no redirect to /auth
Status applied replaces the displayed plan, stores the new raw plan, userInput and placesByPreference in sessionStorage planData, and the Time, Budget and Steps tiles update
Status fallback shows the fallback plan with a fallback notice and the Alternative Found heading, using the server message
Status kept_unchanged keeps the plan and shows the server message, including the no places found message
400, 504 and network errors keep the plan and show a clear banner; the input text is kept so the user can retry
Reloading the page after a refinement still shows the refined plan; Save Itinerary saves the refined plan
Submit is blocked while a request is in flight and when the text is empty]
5. Tests for the refine client, panel and plan page flows — Replace src/App.test.js with a smoke test, add tests next to the new modules with axios mocked, and cover the flows listed. Tests run with react-scripts test. [Done when: npm test passes with the stale learn react test replaced
Client tests cover applied, needs_clarification, kept_unchanged, fallback, 400, 504, timeout and network failure
Panel and plan page tests cover the clarification round trip, the fallback notice, the kept-unchanged notice, error banners keeping the plan, and a signed-out visitor refining without redirect
Home page test covers the return-to-hub switch in the generate body and the stored userInput]

## Tests you MUST write
Prefer the attached repo's existing test layout (doctype `*_test.py`, `tests/`, or the suite the Change units name). Do not introduce a parallel pytest/FastAPI harness under `./services/planwithin-frontend/`. Add or extend tests that prove each change unit's `acceptance`. The platform does not pip-install or boot this tree as a greenfield service.

## Approved plan
## Scope
This service is the React frontend. It owns no operations, entities or gates. It calls one operation of the PlanWithIn Backend: Refine plan (POST /api/plans/refine). It depends on the PlanWithIn Backend service (planwithin-backend).

## Screens (Tailwind only, existing sage and charcoal look)
- **Preference form (as-is)** (home page, existing route /home): keeps preferences (Eating, Shopping, Peace, Games, Reading, Sightseeing), total time and budget. Adds a return-to-hub switch. Its action "Generate My Plan" regenerates the whole plan. When it succeeds it stores the original trip settings, the raw plan and the places found per preference for the plan page.
- **Plan page** (existing route /plan): shows the plan as today and adds the **Refinement panel** under the step list:
  - text box and "Refine" button, with loading, empty-text and error states;
  - **clarification card**: one combined question with a button per suggested option plus a free-text answer; the plan stays unchanged until the answer is sent;
  - **fallback notice** with the "Alternative Found." heading when the server returns a fallback result;
  - **kept-unchanged notice** carrying the server message, which also covers "no places were found" and the time-limit case.

## Behaviour
- No sign-in: refinement never reads the stored user, sends no token and never redirects to sign-in. Save and history keep their login rules.
- The page keeps the raw backend plan next to the displayed one, so the request always sends the shape the backend produced. After each applied or fallback result the new raw plan, trip settings, places and plan type are saved so a page reload keeps the refined plan.
- Errors (400, 504, abort after 12 seconds, network) keep the current plan and keep the typed text.
- The single retry and the 10-second limit live in the backend; the client only guards with a 12-second abort.

## Improvement
Ask one combined clarifying question with suggested options (ambiguous request, unmappable interest, conflicting changes). It is built by the refinement panel task and is checked by its acceptance criteria.

## Tasks
1. Preference form (as-is): return-to-hub switch and stored context.
2. Refine plan API client and shared plan-shape helper.
3. Refinement panel with one combined clarification question.
4. Wire refinement into the plan page for every outcome.
5. Tests for the client, panel and plan page flows.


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
The bound repo is checked out WRITABLE at `./services/planwithin-frontend/`. Do NOT scaffold a second product. Do NOT write to `/repo`.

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
Reference clone: `/repo`. Ground identifiers on the Repo identifier index above rather than touring the clone. Scaffold `./services/planwithin-frontend/` first.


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

Write code ONLY inside this workspace, only for `planwithin-frontend`. Follow the approved plan —
do not expand scope. Prefer small, runnable files over large frameworks.

