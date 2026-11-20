---

## Service: refinement-orchestrator

- kind: orchestrator
- title: Refinement Orchestrator
- origin: new
- tech_stack: language=typescript, model_id=global.anthropic.claude-sonnet-5-5, framework=express-langgraph, model_provider=bedrock, model_provider_source=org_llm_runtime
- plan_status: approved
- assigned stack skill(s): `stack.typescript-express-langgraph` (`.ccode/skills/stack-typescript-express-langgraph/SKILL.md`), `stack.ts-contracts` (`.ccode/skills/stack-ts-contracts/SKILL.md`) — open the path in brackets for the FULL body; the
  non-negotiable subset is inlined below so you cannot miss it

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
- `grep -r . services/refinement-orchestrator/` (search own service)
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
| Search service | `find services/refinement-orchestrator/` | `find / ...` |

### Reference

- Workspace root: `/work/` (mounted at `./`)
- Service directory: `/work/services/refinement-orchestrator/` (accessed as `./services/refinement-orchestrator/`)
- Read-only reference: `/repo/` (if applicable)
- Scratch space: `/tmp/` (temporary files only)

Never reference absolute paths like `/work`, `/repo`, or `/` in commands. Use relative paths (`.` or `./`) within your service directory.

## Deploy rules

These are how the service is run after Gate 4. A build that violates them is rejected before deploy.

- A service that uses SQLAlchemy against Postgres declares `psycopg[binary]`
  (SQLAlchemy 2's default). `psycopg2` alone is not enough unless the code pins
  `postgresql+psycopg2://`.
- Persist enum member values (`paused_hr_review_fit`), and use those same labels
  in the migration. Do not store the member name (`PAUSED_HR_REVIEW_FIT`).
- On every call to a dependency, send each header that dependency's frozen contract
  requires (`auth.header_name`, including `X-User-Role`).
- Service URLs come from the dependency's `_URL` env var. No `localhost` or
  `127.0.0.1` in code or env examples.
- Tests read those URLs the same way: through the config module the code uses, with test
  values in the test env file (`.env.test`, or the env the suite sets). Never hard-code or
  assert on a literal host; a Vite UI reads them as `VITE_<DEPENDENCY>_URL`.

Apply these to `refinement-orchestrator` before you stop.


## Contract slice (FROZEN v2, hash `sha256:be7148bdfbe0c808ae41598298fa717787bc3bdaf90ac0aae9d487d387dfba00`)
This is the authoritative boundary of this service. Implement every operation in `service.provides` exactly (method, path, fields, errors, idempotency key); call every entry in `consumed` and read only the fields listed in `service.consumes[].fields_used`; honour `failure_policy` timeouts and retries on those calls.

```json
{
 "consumed": {
  "ev_027bb4365b1fbf42": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "edge",
     "ref": "stage_003_output_structured_userinput_diff->stage_004_search_new_or_changed_interests"
    }
   ],
   "name": "UserInputDiffReady",
   "op_id": "ev_027bb4365b1fbf42",
   "payload": {
    "currentPlan": {
     "required": true,
     "type": "object"
    },
    "lat": {
     "required": true,
     "type": "decimal"
    },
    "lng": {
     "required": true,
     "type": "decimal"
    },
    "needsClarification": {
     "required": true,
     "type": "bool"
    },
    "placesByPreference": {
     "required": false,
     "type": "object"
    },
    "preferencesAdded": {
     "required": false,
     "type": "array"
    },
    "preferencesRemoved": {
     "required": false,
     "type": "array"
    },
    "refinementId": {
     "required": true,
     "type": "string"
    },
    "searchTags": {
     "required": false,
     "type": "object"
    },
    "userInput": {
     "required": true,
     "type": "object"
    }
   },
   "style": "event"
  },
  "ev_bf64fd09246221dc": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "edge",
     "ref": "stage_007_fully_regenerate_the_plan->end"
    }
   ],
   "name": "PlanRegenerated",
   "op_id": "ev_bf64fd09246221dc",
   "payload": {
    "message": {
     "required": false,
     "type": "string"
    },
    "plan": {
     "required": true,
     "type": "object"
    },
    "planType": {
     "required": true,
     "type": "enum",
     "vocab": "PlanType"
    },
    "refinementId": {
     "required": true,
     "type": "string"
    }
   },
   "style": "event"
  },
  "ev_cefc36965176d89d": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "edge",
     "ref": "stage_006_return_normalized_places->decision_001_more_than_half_of_plan_affected"
    }
   ],
   "name": "PlacesReady",
   "op_id": "ev_cefc36965176d89d",
   "payload": {
    "currentPlan": {
     "required": true,
     "type": "object"
    },
    "refinementId": {
     "required": true,
     "type": "string"
    },
    "searchFailed": {
     "required": true,
     "type": "bool"
    },
    "userInput": {
     "required": true,
     "type": "object"
    }
   },
   "style": "event"
  },
  "ev_daae45a2b2d857eb": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "edge",
     "ref": "stage_011_re_check_time_budget_and_return_leg->decision_002_constraints_break_after_repair"
    }
   ],
   "name": "PlanRepairChecked",
   "op_id": "ev_daae45a2b2d857eb",
   "payload": {
    "feasible": {
     "required": true,
     "type": "bool"
    },
    "message": {
     "required": false,
     "type": "string"
    },
    "plan": {
     "required": true,
     "type": "object"
    },
    "planType": {
     "required": true,
     "type": "enum",
     "vocab": "PlanType"
    },
    "refinementId": {
     "required": true,
     "type": "string"
    }
   },
   "style": "event"
  },
  "op_3bc1ff08e702a250": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "edge",
     "ref": "decision_002_constraints_break_after_repair->stage_012_fall_back_to_closest_feasible_plan"
    }
   ],
   "entity": "Plan",
   "errors": [
    "422 no feasible plan found"
   ],
   "kind": "command",
   "method": "POST",
   "name": "Fall back to closest feasible plan",
   "op_id": "op_3bc1ff08e702a250",
   "path": "/api/repair/fallback",
   "request": {
    "refinementId": {
     "required": true,
     "type": "string"
    },
    "userInput": {
     "required": true,
     "type": "object"
    }
   },
   "response": {
    "message": {
     "required": false,
     "type": "string"
    },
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
  "op_6dfa5a25651c0a5a": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "entity_read",
     "ref": "UserInputDiff"
    }
   ],
   "entity": "UserInputDiff",
   "errors": [
    "400 invalid request"
   ],
   "kind": "query",
   "method": "GET",
   "name": "Get userInput diff",
   "op_id": "op_6dfa5a25651c0a5a",
   "path": "/api/intent/diffs/{refinementId}",
   "request": {
    "refinementId": {
     "required": true,
     "type": "string"
    }
   },
   "response": {
    "affectedSteps": {
     "required": false,
     "type": "array"
    },
    "budget": {
     "required": false,
     "type": "decimal"
    },
    "clarifyingQuestion": {
     "required": false,
     "type": "string"
    },
    "needsClarification": {
     "required": true,
     "type": "bool"
    },
    "preferencesAdded": {
     "required": false,
     "type": "array"
    },
    "preferencesRemoved": {
     "required": false,
     "type": "array"
    },
    "returnToHub": {
     "required": false,
     "type": "bool"
    },
    "searchTags": {
     "required": false,
     "type": "object"
    },
    "suggestedOptions": {
     "required": false,
     "type": "array"
    },
    "totalTime": {
     "required": false,
     "type": "int"
    }
   },
   "style": "sync"
  },
  "op_a2bd30a3c590ba27": {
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
  "op_a30642fbc0fd85b5": {
   "baseline": false,
   "derived_from": [
    {
     "kind": "entity_read",
     "ref": "PlacesByPreference"
    }
   ],
   "entity": "PlacesByPreference",
   "errors": [
    "404 refinement not found"
   ],
   "kind": "query",
   "method": "GET",
   "name": "Get places by preference",
   "op_id": "op_a30642fbc0fd85b5",
   "path": "/api/discovery/places/{refinementId}",
   "request": {
    "refinementId": {
     "required": true,
     "type": "string"
    }
   },
   "response": {
    "noPlacesFound": {
     "required": false,
     "type": "array"
    },
    "placesByPreference": {
     "required": true,
     "type": "object"
    },
    "searchFailed": {
     "required": true,
     "type": "bool"
    }
   },
   "style": "sync"
  }
 },
 "consumed_owner": {
  "ev_027bb4365b1fbf42": "svc_25e5360ec39341209c07",
  "ev_bf64fd09246221dc": "svc_097785c522d549f3a390",
  "ev_cefc36965176d89d": "svc_942bfbd30e454bda8072",
  "ev_daae45a2b2d857eb": "svc_097785c522d549f3a390",
  "op_3bc1ff08e702a250": "svc_097785c522d549f3a390",
  "op_6dfa5a25651c0a5a": "svc_25e5360ec39341209c07",
  "op_a2bd30a3c590ba27": "svc_5d00ec590ef34ae8a071",
  "op_a30642fbc0fd85b5": "svc_942bfbd30e454bda8072"
 },
 "contract_version": 2,
 "failure_policy": [],
 "human_gates": [],
 "improvements": [
  {
   "service_uids": [
    "svc_8038d34510c246348577",
    "svc_942bfbd30e454bda8072",
    "svc_097785c522d549f3a390"
   ],
   "signature": "1fd2766eff6e30db",
   "title": "Run the place search for new interests in parallel with the travel-time lookups for steps that are kept, instead of one after the other."
  },
  {
   "service_uids": [
    "svc_8038d34510c246348577",
    "svc_5d00ec590ef34ae8a071"
   ],
   "signature": "84963e3c5a0ca63d",
   "title": "Set a hard time limit on the whole refinement, covering the single retry for each external call. When it runs out, keep the current plan and tell the user."
  },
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
     "refinementId",
     "plan",
     "planType",
     "message"
    ],
    "op_id": "ev_bf64fd09246221dc"
   },
   {
    "fields_used": [
     "refinementId",
     "feasible",
     "plan",
     "planType",
     "message"
    ],
    "op_id": "ev_daae45a2b2d857eb"
   },
   {
    "fields_used": [
     "refinementId",
     "userInput",
     "plan",
     "planType",
     "message"
    ],
    "op_id": "op_3bc1ff08e702a250"
   },
   {
    "fields_used": [
     "currentPlan",
     "steps",
     "address",
     "totalCost",
     "totalTimeUsed",
     "planType"
    ],
    "op_id": "op_a2bd30a3c590ba27"
   },
   {
    "fields_used": [
     "refinementId",
     "needsClarification"
    ],
    "op_id": "ev_027bb4365b1fbf42"
   },
   {
    "fields_used": [
     "refinementId",
     "needsClarification",
     "clarifyingQuestion",
     "suggestedOptions"
    ],
    "op_id": "op_6dfa5a25651c0a5a"
   },
   {
    "fields_used": [
     "refinementId",
     "searchFailed"
    ],
    "op_id": "ev_cefc36965176d89d"
   },
   {
    "fields_used": [
     "refinementId",
     "placesByPreference"
    ],
    "op_id": "op_a30642fbc0fd85b5"
   }
  ],
  "key": "refinement-orchestrator",
  "kind": "orchestrator",
  "origin": "new",
  "owns_entities": {},
  "owns_nodes": [
   "start",
   "decision_002_constraints_break_after_repair",
   "end"
  ],
  "owns_requirements": [],
  "provides": [
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "health",
      "ref": "svc_8038d34510c246348577"
     }
    ],
    "errors": [],
    "kind": "health",
    "method": "GET",
    "name": "health",
    "op_id": "op_7192e2192ca919b9",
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
  ],
  "publishes": [
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "edge",
      "ref": "start->stage_001_interpret_natural_language_refinement_re"
     }
    ],
    "name": "RefinementRequested",
    "op_id": "ev_68257b8943b3fbdb",
    "payload": {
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
     "refinementId": {
      "required": true,
      "type": "string"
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
    "style": "event"
   }
  ],
  "service_uid": "svc_8038d34510c246348577"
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

## Your API contract (implement these endpoints EXACTLY — this is what gets frozen and published, and what your consumers build against)
A path parameter may be written `{name}`, `<converter:name>`, or `:name`. Those are the same segment. Declare it with your stack's own syntax.
- `GET /health` — health
- `POST /api/plans/refine` — Refine plan

## Calls you MUST make (declared in your approved plan)
- `EVENT PlanRegenerated` on `itinerary-repair-agent` — PlanRegenerated  [event]
    - MUST use `payload` field `refinementId`
    - MUST use `payload` field `plan`
    - MUST use `payload` field `planType`
    - MUST use `payload` field `message`
- `EVENT PlanRepairChecked` on `itinerary-repair-agent` — PlanRepairChecked  [event]
    - MUST use `payload` field `refinementId`
    - MUST use `payload` field `feasible`
    - MUST use `payload` field `plan`
    - MUST use `payload` field `planType`
    - MUST use `payload` field `message`
- `POST /api/repair/fallback` on `itinerary-repair-agent` — Fall back to closest feasible plan
    - MUST use `response` field `refinementId`
    - MUST use `response` field `userInput`
    - MUST use `response` field `plan`
    - MUST use `response` field `planType`
    - MUST use `response` field `message`
- `POST /api/refine/plan/normalize` on `planwithin-backend` — Read current plan with step preferences
    - MUST use `response` field `currentPlan`
    - MUST use `response` field `steps`
    - MUST use `response` field `address`
    - MUST use `response` field `totalCost`
    - MUST use `response` field `totalTimeUsed`
    - MUST use `response` field `planType`
- `EVENT UserInputDiffReady` on `intent-agent` — UserInputDiffReady  [event]
    - MUST use `payload` field `refinementId`
    - MUST use `payload` field `needsClarification`
- `GET /api/intent/diffs/{refinementId}` on `intent-agent` — Get userInput diff
    - MUST use `response` field `refinementId`
    - MUST use `response` field `needsClarification`
    - MUST use `response` field `clarifyingQuestion`
    - MUST use `response` field `suggestedOptions`
- `EVENT PlacesReady` on `place-discovery-agent` — PlacesReady  [event]
    - MUST use `payload` field `refinementId`
    - MUST use `payload` field `searchFailed`
- `GET /api/discovery/places/{refinementId}` on `place-discovery-agent` — Get places by preference
    - MUST use `response` field `refinementId`
    - MUST use `response` field `placesByPreference`
A `webhook` entry means the dependency calls YOU back — implement and publish the callback endpoint named above. Replacing it with a poll is a different system, not an implementation detail. A field listed under a call was VERIFIED to exist at Gate 3 — read it from the response; do not fabricate a substitute if it looks absent.

## Dependency contracts (FROZEN — build against these, never redesign them)
A path parameter may be written `{name}`, `<converter:name>`, or `:name`. Those are the same segment. Call it with your stack's own syntax.
### `intent-agent`
- Reference mock (Prism) may be available at http://mock-intent-agent:5097 for inspecting example responses — you are NOT required to call it; implement to the contract below.
- `GET /health` — health
- `GET /api/intent/diffs/{refinementId}` — Get userInput diff

### `itinerary-repair-agent`
- Reference mock (Prism) may be available at http://mock-itinerary-repair-agent:5099 for inspecting example responses — you are NOT required to call it; implement to the contract below.
- `GET /health` — health
- `POST /api/repair/fallback` — Fall back to closest feasible plan

### `place-discovery-agent`
- Reference mock (Prism) may be available at http://mock-place-discovery-agent:5098 for inspecting example responses — you are NOT required to call it; implement to the contract below.
- `GET /health` — health
- `GET /api/discovery/places/{refinementId}` — Get places by preference

### `planwithin-backend`
- Reference mock (Prism) may be available at http://mock-planwithin-backend:5100 for inspecting example responses — you are NOT required to call it; implement to the contract below.
- `GET /health` — health
- `POST /api/refine/user-input/normalize` — Normalize user input
- `POST /api/refine/plan/normalize` — Read current plan with step preferences
- `POST /api/refine/plan/regenerate` — Regenerate plan
- `POST /api/refine/plan/feasibility` — Check plan feasibility
- `POST /api/refine/plan/return-leg` — Add return leg to hub
- `GET /api/refine/places/search` — Search places
- `POST /api/refine/plan/legs/recompute` — Recompute travel legs

## Ordered tasks
1. Scaffold the orchestrator service — Create the TypeScript Express service with LangGraph, a config module reading settings from the environment and the managed secret store, the health endpoint, a Redis client used for run state and for the event bus, and a service-token signer that signs short-lived bearer tokens for outbound calls with the shared signing setting. Provide an example settings file listing the shared signing setting, Redis URL, overall time limit and per-call timeout, with no default secrets. [Done when: GET /health returns 200 with a status string
The service starts with only environment settings and fails fast when the shared signing setting is missing
A unit test shows outbound requests carry a bearer token signed with the shared setting and no secret literal exists in the source]
2. Run state and hard time limit — Build the run-state store in Redis (one record per refinement: id, current step, deadline, outcome, expiry of a few minutes) and a deadline controller that sets one overall time limit of 9 seconds when a refinement starts. Every external call and its single retry uses a per-call timeout capped by the time left; when the limit runs out the run stops, the current plan is kept and the user is told. No request text or plan content is stored in logs. [Done when: A run record is created at start and holds the deadline, step and outcome, and expires after the run
A test with a stalled downstream call shows the refinement returns 504 with the current plan kept and a clear message before 10 seconds
A test shows a retry never starts when less than the per-call timeout remains
Logs contain the refinement id and step names only, never request text or plan content]
3. Event bus: publish request and await outcomes — Implement publishing of the RefinementRequested event (user input, current plan, request text, refinement id, optional places by preference, optional clarification answer) and subscriptions to UserInputDiffReady, PlacesReady, PlanRepairChecked and PlanRegenerated, correlated by refinement id. Provide an awaitEvent helper that resolves on the matching event or rejects when the deadline passes, and ignores events for unknown or finished runs. Event payloads are validated and unknown ids are dropped. [Done when: Publishing sends RefinementRequested with exactly the contract payload fields
awaitEvent resolves only for the matching refinement id and rejects at the deadline
A late event for a finished run is ignored and does not change the stored outcome]
4. Clients for the consumed operations with retry once — Write typed HTTP clients for the consumed operations: read current plan with step preferences (POST /api/refine/plan/normalize), get userInput diff (GET /api/intent/diffs/{refinementId}), get places by preference (GET /api/discovery/places/{refinementId}) and fall back to closest feasible plan (POST /api/repair/fallback). A shared wrapper adds the bearer service token, a short per-call timeout limited by the time left, one retry, and a typed failure result. [Done when: Each client sends the signed service bearer token and the contract request shape
A failing call is retried exactly once with the short timeout, then raises a typed failure that the run turns into keep-current-plan
A 400 from the plan normalize call is returned to the caller as 400 without a retry
A 422 from the fallback call is mapped to keep-current-plan with a clear message
A 404 from the places read is treated as a failed search, not a crash]
5. Refinement run graph with constraints decision — Build the LangGraph run graph with nodes start, await diff, await places, await repair outcome, the post-repair constraints decision, fallback and end. The decision node 'Constraints break after repair?' is pure code: it reads the feasible flag from the repair-checked event and routes yes to the fallback call and no to the end. The regeneration event goes straight to the end. Independent work runs concurrently: the current-plan check runs alongside the wait for the diff, and the diff read runs alongside the wait for places, so place search and travel work done by the other services are never serialised by the orchestrator. The graph holds no LLM and no business records. [Done when: On RefinementRequested the plan check and the wait for the diff start together, and the diff read and the wait for places start together, so no step waits on one it does not depend on
When the diff event says clarification is needed, the graph stops, reads the diff, and the outcome is needs_clarification with the plan unchanged
When the places event says the search failed, the outcome is kept_unchanged with a clear message
A regenerated event ends the run as applied with plan type regenerated
A repair-checked event with feasible true ends the run as applied with plan type repaired
A repair-checked event with feasible false takes the constraints-break branch, calls the fallback and ends as fallback with plan type fallback
A fallback 422 or failure ends as kept_unchanged with the current plan]
6. Refine plan route and response mapping — Implement POST /api/plans/refine: validate the body, create the run, publish the request event, run the graph and map the outcome to the response with status (applied, needs_clarification, kept_unchanged, fallback), plan, plan type, message, user input, suggested options, clarifying question and places by preference. Ambiguous request, unmappable interest and conflicting changes produce one combined question with suggested options, and the plan stays unchanged until the answer arrives on the next request. A deadline hit returns 504 with the current plan kept. The service registers no other plan routes, so existing routes owned by other services keep working unchanged. [Done when: Missing userInput, currentPlan or requestText returns 400
A needs_clarification outcome returns one combined clarifying question and suggested options, and leaves the plan unchanged
A request carrying a clarification answer passes it on in RefinementRequested
An applied outcome returns the new plan, plan type, updated user input and places by preference so the client can send them with the next request
When no places were found for an interest the message tells the user so
A time-limit outcome returns 504 whose body has status kept_unchanged, the current plan and a clear message
No route other than health and POST /api/plans/refine is registered]
7. Tests for scenarios, edge cases and guardrails — Write tests with mocked providers and an in-memory bus for the acceptance scenario, the edge cases, the guardrails and the failure paths. Cover the 400 and 504 responses, that outbound calls carry a bearer token, and that logs hold no request text or plan content. [Done when: Scenario: removing shopping and adding historical places, with mocked providers, publishes one request, reads the diff and places once, and returns applied with plan type repaired
Edge case: constraints break after repair returns fallback with plan type fallback
Edge case: more than half the plan affected returns applied with plan type regenerated and never calls the fallback
Guardrail: the package has no LLM client and the graph has no model node, so the orchestrator adds no agent
Guardrail: the only registered routes are health and POST /api/plans/refine, so existing routes are untouched
Timeout, ambiguous request, search failed and fallback 422 each produce the documented status and keep the plan unchanged
The test suite runs offline with mocked providers and an in-memory bus]

## Process flow you own — from the APPROVED process model (this is the control flow, not background reading)
Steps:
- `start [start]` Start
- `stage_001_interpret_natural_language_refinement_re [automated]` Interpret natural-language refinement request
    Intent Agent takes the natural-language request from the new refinement text box plus the current plan and constraints. The request text is treated strictly as data. If the request is ambiguous, low confidence or conflicting, the agent asks the user to clarify or choose and changes nothing.
- `stage_002_map_free_text_interest_to_category [automated]` Map free-text interest to category
    Maps free-text interests (e.g. "historical" to Sightseeing with a historic-sites search tag) to a searchable place category. If an interest cannot be mapped, the user is asked to clarify and nothing changes.
- `stage_003_output_structured_userinput_diff [automated]` Output structured userInput diff
    Outputs the structured diff on userInput (preferences added/removed, totalTime in minutes, budget, returnToHub) and the list of affected plan steps. A conflicting request or one exceeding constraints is flagged and the user is asked to choose; with no conflict the new plan is shown without extra confirmation.
- `stage_004_search_new_or_changed_interests [automated]` Search new or changed interests  (systems: mapsService)
    Place Discovery Agent searches places only for new or changed interests, calling mapsService/placeDiscovery in-process. OpenStreetMap data is treated strictly as data. A failed call is retried once with a short timeout; if it still fails the current plan is kept unchanged and the user sees a clear message.
- `stage_005_reuse_fetched_placesbypreference_for_unc [automated]` Reuse fetched placesByPreference for unchanged
    Reuses already-fetched placesByPreference for unchanged interests without re-fetching, merging them with the new results.
- `stage_006_return_normalized_places [automated]` Return normalized places
    Returns normalized places, reusing the structures that generatePlan and mapsService already produce.
- `decision_001_more_than_half_of_plan_affected [decision]` Half or less of plan affected?
    Fixed-code threshold check: yes when half or fewer of the plan steps are affected (repair); no when strictly more than half are affected (full regeneration).
- `stage_007_fully_regenerate_the_plan [automated]` Fully regenerate the plan
    Itinerary Repair Agent regenerates the whole plan via generatePlan, only when more than half the plan is affected. The existing POST /api/plans/generate route keeps working unchanged.
- `stage_008_keep_unaffected_plan_steps [automated]` Keep unaffected plan steps
    Keeps the unaffected steps of the current plan unchanged.
- `stage_009_replace_affected_activity_steps [automated]` Replace affected activity steps
    Replaces only the affected activity steps using the normalized places. If no places are found or no unused candidates remain, the existing step is kept (or skipped if the interest was new).
- `stage_010_recompute_travel_for_neighbouring_legs [automated]` Recompute travel for neighbouring legs  (systems: routingService)
    Recomputes travel time and cost for neighbouring legs through routingService (ORS), in-process. A failed call is retried once with a short timeout; if it still fails the current plan is kept unchanged and the user sees a clear message.
- `stage_011_re_check_time_budget_and_return_leg [automated]` Re-check time, budget and return leg
    Fixed-code check that total time and cost are less than or equal to the limits; the return leg is checked only when returnToHub is true, with transportHubService used to pick the return hub.
- `decision_002_constraints_break_after_repair [decision]` Constraints break after repair?
    Tests whether time, budget or return-leg constraints are broken by the repaired plan.
- `stage_012_fall_back_to_closest_feasible_plan [automated]` Fall back to closest feasible plan
    Falls back to the closest feasible plan when constraints break; tells the user when no places were found.
- `end [end]` End

Transitions:
- `start -> stage_001_interpret_natural_language_refinement_re`  — refinement request received
- `stage_001_interpret_natural_language_refinement_re -> stage_002_map_free_text_interest_to_category`
- `stage_002_map_free_text_interest_to_category -> stage_003_output_structured_userinput_diff`
- `stage_003_output_structured_userinput_diff -> stage_004_search_new_or_changed_interests`  — userInput diff and affected steps
- `stage_004_search_new_or_changed_interests -> stage_005_reuse_fetched_placesbypreference_for_unc`
- `stage_005_reuse_fetched_placesbypreference_for_unc -> stage_006_return_normalized_places`
- `stage_006_return_normalized_places -> decision_001_more_than_half_of_plan_affected`  — normalized places
- `decision_001_more_than_half_of_plan_affected -> stage_008_keep_unaffected_plan_steps`  [yes]  — half or less of the plan is affected
- `decision_001_more_than_half_of_plan_affected -> stage_007_fully_regenerate_the_plan`  [no]  — more than half the plan is affected
- `stage_007_fully_regenerate_the_plan -> end`  — regenerated plan
- `stage_008_keep_unaffected_plan_steps -> stage_009_replace_affected_activity_steps`
- `stage_009_replace_affected_activity_steps -> stage_010_recompute_travel_for_neighbouring_legs`
- `stage_010_recompute_travel_for_neighbouring_legs -> stage_011_re_check_time_budget_and_return_leg`
- `stage_011_re_check_time_budget_and_return_leg -> decision_002_constraints_break_after_repair`
- `decision_002_constraints_break_after_repair -> stage_012_fall_back_to_closest_feasible_plan`  [yes]  — constraints break
- `decision_002_constraints_break_after_repair -> end`  [no]  — repaired plan accepted
- `stage_012_fall_back_to_closest_feasible_plan -> end`  — closest feasible plan

Entry: `start`.  Terminal: `end`.

Build EXACTLY this graph. Every step above is a node in your compiled runtime graph and every transition is an edge in it. A transition carrying a condition is a CONDITIONAL edge, and two conditions leaving one step MUST route to different targets — mapping both to the same next step deletes the business rule the branch came from. Writing a handler function for a step and not adding that step to the compiled graph does NOT implement it: the function is unreachable and the run flows past it. Before you finish, walk this list and confirm every step and every transition is present in the compiled graph.
A step marked AND-join runs only after every incoming step has finished: in LangGraph wire it with ONE `add_edge([<every incoming step>], <step>)` call, never one `add_edge` per incoming step — separate calls run the step once per arriving branch, the first time before the others are done. A step marked 'runs once, on the FIRST incoming step' records in run state that it ran and does nothing when a later branch arrives.

## Tests you MUST write (the platform runs `npm ci`, then `tsc --noEmit`, then your `test` script for real — a type error or a failing test blocks Gate 4)
- Declare the toolchain in `package.json` devDependencies and wire `"scripts": {"build": "tsc", "test": "jest --ci"}` (or `vitest run`). The platform runs `npm run test` — a package with no `test` script fails the gate as `missing_test`. Author the scripts only; NEVER run `npm install` or any script yourself.
- Use jest + ts-jest + supertest (or vitest + supertest). Emit machine-readable results: for vitest add `--reporter=junit --outputFile=.smoke-junit.xml`; jest's `--ci` output is parsed directly. Test files are `*.test.ts` under `tests/`, mirroring `src/`.
- Drive `supertest` against the app exported from `src/app.ts` — never start a real listener in a test, and never bind a port.
- `tsconfig.json` must have `"strict": true` and compile cleanly under `tsc --noEmit`. Do not silence a type error with `any`, `@ts-ignore`, or by excluding `tests/` from the program — the typecheck runs over everything you wrote.
- Most tests run under `DRY_RUN=true` with NO real network / DB / secrets — fake those at the boundary. But DRY_RUN stubs ONE seam, not your business logic: at least one test per dependency client MUST run with `DRY_RUN=false` against a stubbed transport (`nock`, `msw`, or an injected fetch double) and assert the real request URL/method/body/auth header. A suite that is 100% DRY_RUN has verified nothing about your integration code. Never set `DRY_RUN` in `jest.setup.ts`, a global setup file, or at module scope — set it per-test.
- Read env through one typed config module (`process.env.DRY_RUN`, `process.env.DATABASE_URL`) with a zod schema; the harness emits UPPERCASE keys only.
- `.env.example` must not pin live infrastructure URLs. Leave `DATABASE_URL` blank or unset so the harness and local loops use in-memory storage.
- Tests MUST import the same module tree the Dockerfile CMD runs. If CMD is `node dist/server.js`, tests import `src/app.ts` — not a duplicate app defined in the test file, and not an orphan file at the clone root.
- Do NOT create a second implementation at the clone root or a parallel package — exactly ONE canonical tree under `./services/refinement-orchestrator/`, with its own `package.json`.
- An "imports cleanly" test (importing the app must not throw) and, for HTTP services, a `GET /health` test.
- One test per endpoint in "Your API contract" above: call it and assert the status code plus the `response_example` shape.
- One contract test per dependency in the FROZEN block: feed its frozen `response_example` through your typed client with `nock`/`msw` or a stubbed fetch — never call a live dependency.
- REQUIRED end-to-end test `tests/workflow.e2e.test.ts`: construct the initial graph state, fake EVERY dependency client at the boundary (using the frozen `response_example`s), invoke the compiled graph to a terminal state, and assert the happy path plus at least one branch. This is the workflow test the platform runs end-to-end.
- Before you finish, verify against the TEXT of your graph module that every node function you defined is passed to `add_node`, every decision function is passed to `add_conditional_edges`, and no conditional mapping sends all of its outcomes to the same target. An unregistered node does NOT fail loudly — the graph compiles, imports and passes its tests, and the step simply never happens.

## Approved plan
## Approach
The orchestrator runs one refinement as a LangGraph graph, with no LLM. Run state is a short-lived Redis record. Redis also carries events between services. The three agents live in other services.

## Flow
1. Refine plan (POST /api/plans/refine) validates the body and returns 400 if it is invalid. It starts a run with a 9-second deadline and publishes RefinementRequested.
2. The graph checks the current plan with Read current plan with step preferences (POST /api/refine/plan/normalize) while it waits for UserInputDiffReady.
3. If the diff needs clarification, it reads Get userInput diff (GET /api/intent/diffs/{refinementId}) and returns needs_clarification with one combined question and suggested options. The plan stays unchanged.
4. It waits for PlacesReady. If the search failed, the plan is kept unchanged. Otherwise it reads Get places by preference (GET /api/discovery/places/{refinementId}) and passes the places back to the client for reuse.
5. It waits for PlanRegenerated (outcome applied, regenerated) or PlanRepairChecked.
6. Decision: constraints break after repair? If the repair is not feasible, it calls Fall back to closest feasible plan (POST /api/repair/fallback) and returns fallback. Otherwise it returns applied with plan type repaired. A 422 from the fallback keeps the current plan.

## Time limit and retries
One hard limit of 9 seconds covers everything. Each external call gets one retry with a short timeout that is capped by the time left. When the limit is reached the response is 504, with the current plan kept and a clear message.

## Improvements
- Parallel work: the plan check runs alongside the wait for the diff, and the diff read runs alongside the wait for places, so the orchestrator never serialises the search and the travel work.
- Hard time limit over the whole refinement.
- One combined clarifying question.
- The cache of fetched places and route legs belongs to the services that fetch them.

## Identity and security
There is no user sign-in. Outbound calls carry a service token signed with the shared signing setting. Secrets come from the secret store. Logs hold ids only.

## Tasks
Scaffold, run state and time limit, event bus, consumed-operation clients, run graph, refine route, tests.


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


## Reference codebase (READ-ONLY) — `/repo`
the existing repository is mounted READ-ONLY at `/repo`. Do NOT write to `/repo`. Write ALL generated code under `./services/refinement-orchestrator/`.

Scaffold FIRST: `src/` (or equivalent), Dockerfile, and the dependency manifest must exist before you open anything under `/repo`. Exploratory greps of the reference clone before that scaffold exists are out of scope.

After the scaffold exists, use `/repo` only to confirm a specific adapter field or identifier that is not already in the Repo identifier index. If a name is not in that index, `build_declare_gap` it — do not tour `/repo` looking for it. Never invent an identifier.

If `/repo` is missing or empty and this service extends an existing product, call `build_declare_gap` with severity `blocking` naming the missing clone, then finish. Never scaffold a second product to stand in for the mount.

## Repo graph (READ-ONLY)
The dependency graph built from the reference repo is at `/graph`. Open `GRAPH_REPORT.md` there first: it is the short human-readable summary. `graph.json` is large — query it with `jq` or `grep`, never `cat` it. It is a map of modules and imports; exact entity, field and endpoint names still come from the Repo identifier index.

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
Reference clone: `/repo`. Ground identifiers on the Repo identifier index above rather than touring the clone. Scaffold `./services/refinement-orchestrator/` first.


## Code navigation tools
Before exploratory file reads or greps, query the local MCP servers:
- `codegraph` — indexed symbol/call graph for THIS worktree (auto-sync while you edit)
- `codegraph-repo` — the same index over the READ-ONLY reference repo at `/repo`, pre-built during planning. Use it to look up a real signature or caller instead of grepping the clone.
Use the Workspace map section above as the cheap always-on overview.

The API contract blocks above are AUTHORITATIVE: implement your own surface exactly as listed, call each
dependency ONLY at the endpoints in its FROZEN block, and never call or expose an endpoint that appears
only in the prose plan. Declare every import in your dependency manifest — the service must import/compile
cleanly, because the platform runs an import/compile smoke check before this work is accepted.

The process-flow and human-gate blocks are equally authoritative: a step you did not add to the compiled
graph, a conditional branch whose outcomes share one target, or a gate the run does not halt at is an
unimplemented requirement, not a stylistic difference.

Write code ONLY inside this workspace, only for `refinement-orchestrator`. Follow the approved plan —
do not expand scope. Prefer small, runnable files over large frameworks.

