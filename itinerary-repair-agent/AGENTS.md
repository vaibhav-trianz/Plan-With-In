---

## Service: itinerary-repair-agent

- kind: agent
- title: Itinerary Repair Agent
- origin: new
- tech_stack: language=typescript, model_id=global.anthropic.claude-sonnet-5-5, framework=langgraph, model_provider=bedrock, model_provider_source=org_llm_runtime
- plan_status: approved
- assigned stack skill(s): `stack.typescript-langgraph` (`.ccode/skills/stack-typescript-langgraph/SKILL.md`), `stack.ts-contracts` (`.ccode/skills/stack-ts-contracts/SKILL.md`) — open the path in brackets for the FULL body; the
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
- `grep -r . services/itinerary-repair-agent/` (search own service)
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
| Search service | `find services/itinerary-repair-agent/` | `find / ...` |

### Reference

- Workspace root: `/work/` (mounted at `./`)
- Service directory: `/work/services/itinerary-repair-agent/` (accessed as `./services/itinerary-repair-agent/`)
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

Apply these to `itinerary-repair-agent` before you stop.

## Runtime LLM (MANDATORY for this service)
- Model settings come from the service's own `.env` on the EC2 host: `AGENTIFY_LLM_PROVIDER`, `AGENTIFY_LLM_MODEL`, `AGENTIFY_LLM_REGION`, `AGENTIFY_LLM_RESOURCE_NAME`, `AGENTIFY_LLM_BASE_URL`, `AGENTIFY_LLM_DEPLOYMENT`.
- If `AGENTIFY_LLM_PROVIDER` or `AGENTIFY_LLM_MODEL` is blank or missing, or the configured provider fails for any reason (missing credentials, connection error, any exception), use AWS Bedrock with the EC2 instance role, region `us-east-1`, model `anthropic.claude-sonnet-5`. Do not read `AWS_REGION` for this and do not add access keys.
- Implement `create_chat_model()` (see stack skill) and call it ONLY inside the LangGraph nodes listed below. Load prompts from files under `prompts/` — never inline multi-line strings.
- `DRY_RUN=true` must stub the LLM transport with deterministic output; the real adapter must be complete when `DRY_RUN=false`.
### Planned LLM steps
- Node `fallback_advisor`: Pick which steps to drop or keep to reach the closest feasible plan and write the short user message (for example that no places were found). Code validates every proposal with the feasibility check and never trusts the model's output as a decision on its own. (prompt: `prompts/fallback_advisor.md`)

Ship tests that cover each LLM step under dry-run and one mocked-client test when `DRY_RUN=false`.


## Contract slice (FROZEN v2, hash `sha256:be7148bdfbe0c808ae41598298fa717787bc3bdaf90ac0aae9d487d387dfba00`)
This is the authoritative boundary of this service. Implement every operation in `service.provides` exactly (method, path, fields, errors, idempotency key); call every entry in `consumed` and read only the fields listed in `service.consumes[].fields_used`; honour `failure_policy` timeouts and retries on those calls.

```json
{
 "consumed": {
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
  "op_1ae35915d3caba19": {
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
  "op_42fce4390833caea": {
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
  },
  "op_cbe89c4b450dec95": {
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
  },
  "op_e90259ed71a9961a": {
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
  "op_fb81c356ad4f446d": {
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
  }
 },
 "consumed_owner": {
  "ev_cefc36965176d89d": "svc_942bfbd30e454bda8072",
  "op_1ae35915d3caba19": "svc_5d00ec590ef34ae8a071",
  "op_42fce4390833caea": "svc_5d00ec590ef34ae8a071",
  "op_6dfa5a25651c0a5a": "svc_25e5360ec39341209c07",
  "op_a2bd30a3c590ba27": "svc_5d00ec590ef34ae8a071",
  "op_a30642fbc0fd85b5": "svc_942bfbd30e454bda8072",
  "op_cbe89c4b450dec95": "svc_5d00ec590ef34ae8a071",
  "op_e90259ed71a9961a": "svc_5d00ec590ef34ae8a071",
  "op_fb81c356ad4f446d": "svc_5d00ec590ef34ae8a071"
 },
 "contract_version": 2,
 "failure_policy": [
  {
   "backoff": "exponential",
   "defaulted": true,
   "node_key": "stage_007_fully_regenerate_the_plan",
   "retries": 3,
   "timeout_s": 120
  },
  {
   "backoff": "exponential",
   "defaulted": true,
   "node_key": "stage_008_keep_unaffected_plan_steps",
   "retries": 3,
   "timeout_s": 120
  },
  {
   "backoff": "exponential",
   "defaulted": true,
   "node_key": "stage_009_replace_affected_activity_steps",
   "retries": 3,
   "timeout_s": 120
  },
  {
   "backoff": "exponential",
   "defaulted": true,
   "node_key": "stage_012_fall_back_to_closest_feasible_plan",
   "retries": 3,
   "timeout_s": 120
  },
  {
   "backoff": "exponential",
   "defaulted": true,
   "node_key": "stage_011_re_check_time_budget_and_return_leg",
   "retries": 3,
   "timeout_s": 120
  },
  {
   "backoff": "exponential",
   "defaulted": true,
   "node_key": "stage_010_recompute_travel_for_neighbouring_legs",
   "retries": 3,
   "timeout_s": 120
  }
 ],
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
    "svc_942bfbd30e454bda8072",
    "svc_097785c522d549f3a390"
   ],
   "signature": "1fd2766eff6e30db",
   "title": "Run the place search for new interests in parallel with the travel-time lookups for steps that are kept, instead of one after the other."
  }
 ],
 "rule_waivers": [],
 "service": {
  "consumes": [
   {
    "fields_used": [
     "steps",
     "totalCost",
     "totalTimeUsed",
     "address",
     "planType"
    ],
    "op_id": "op_a2bd30a3c590ba27"
   },
   {
    "fields_used": [
     "preferences",
     "totalTime",
     "budget",
     "returnToHub",
     "location",
     "bufferTime"
    ],
    "op_id": "op_fb81c356ad4f446d"
   },
   {
    "fields_used": [
     "placesByPreference",
     "searchFailed",
     "noPlacesFound"
    ],
    "op_id": "op_a30642fbc0fd85b5"
   },
   {
    "fields_used": [
     "plan",
     "planType",
     "userInput",
     "placesByPreference"
    ],
    "op_id": "op_1ae35915d3caba19"
   },
   {
    "fields_used": [
     "feasible",
     "timeOk",
     "budgetOk",
     "returnLegOk",
     "plan",
     "userInput"
    ],
    "op_id": "op_42fce4390833caea"
   },
   {
    "fields_used": [
     "plan",
     "returnToHub",
     "hubName"
    ],
    "op_id": "op_e90259ed71a9961a"
   },
   {
    "fields_used": [
     "refinementId",
     "searchFailed",
     "userInput",
     "currentPlan"
    ],
    "op_id": "ev_cefc36965176d89d"
   },
   {
    "fields_used": [
     "affectedSteps",
     "preferencesAdded",
     "preferencesRemoved",
     "totalTime",
     "budget",
     "returnToHub",
     "needsClarification"
    ],
    "op_id": "op_6dfa5a25651c0a5a"
   },
   {
    "fields_used": [
     "plan",
     "routingCalls"
    ],
    "op_id": "op_cbe89c4b450dec95"
   }
  ],
  "key": "itinerary-repair-agent",
  "kind": "agent",
  "origin": "new",
  "owns_entities": {},
  "owns_nodes": [
   "stage_007_fully_regenerate_the_plan",
   "decision_001_more_than_half_of_plan_affected",
   "stage_008_keep_unaffected_plan_steps",
   "stage_009_replace_affected_activity_steps",
   "stage_010_recompute_travel_for_neighbouring_legs",
   "stage_011_re_check_time_budget_and_return_leg",
   "stage_012_fall_back_to_closest_feasible_plan"
  ],
  "owns_requirements": [],
  "provides": [
   {
    "baseline": false,
    "derived_from": [
     {
      "kind": "health",
      "ref": "svc_097785c522d549f3a390"
     }
    ],
    "errors": [],
    "kind": "health",
    "method": "GET",
    "name": "health",
    "op_id": "op_bd2565d43bb90fed",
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
   }
  ],
  "publishes": [
   {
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
   {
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
   }
  ],
  "service_uid": "svc_097785c522d549f3a390"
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
- `POST /api/repair/fallback` — Fall back to closest feasible plan

## Calls you MUST make (declared in your approved plan)
- `POST /api/refine/plan/normalize` on `planwithin-backend` — Read current plan with step preferences
    - MUST use `response` field `steps`
    - MUST use `response` field `totalCost`
    - MUST use `response` field `totalTimeUsed`
    - MUST use `response` field `address`
    - MUST use `response` field `planType`
- `POST /api/refine/user-input/normalize` on `planwithin-backend` — Normalize user input
    - MUST use `response` field `preferences`
    - MUST use `response` field `totalTime`
    - MUST use `response` field `budget`
    - MUST use `response` field `returnToHub`
    - MUST use `response` field `location`
    - MUST use `response` field `bufferTime`
- `GET /api/discovery/places/{refinementId}` on `place-discovery-agent` — Get places by preference
    - MUST use `response` field `placesByPreference`
    - MUST use `response` field `searchFailed`
    - MUST use `response` field `noPlacesFound`
- `POST /api/refine/plan/regenerate` on `planwithin-backend` — Regenerate plan
    - MUST use `response` field `plan`
    - MUST use `response` field `planType`
    - MUST use `response` field `userInput`
    - MUST use `response` field `placesByPreference`
- `POST /api/refine/plan/feasibility` on `planwithin-backend` — Check plan feasibility
    - MUST use `response` field `feasible`
    - MUST use `response` field `timeOk`
    - MUST use `response` field `budgetOk`
    - MUST use `response` field `returnLegOk`
    - MUST use `response` field `plan`
    - MUST use `response` field `userInput`
- `POST /api/refine/plan/return-leg` on `planwithin-backend` — Add return leg to hub
    - MUST use `response` field `plan`
    - MUST use `response` field `returnToHub`
    - MUST use `response` field `hubName`
- `EVENT PlacesReady` on `place-discovery-agent` — PlacesReady  [event]
    - MUST use `payload` field `refinementId`
    - MUST use `payload` field `searchFailed`
    - MUST use `payload` field `userInput`
    - MUST use `payload` field `currentPlan`
- `GET /api/intent/diffs/{refinementId}` on `intent-agent` — Get userInput diff
    - MUST use `response` field `affectedSteps`
    - MUST use `response` field `preferencesAdded`
    - MUST use `response` field `preferencesRemoved`
    - MUST use `response` field `totalTime`
    - MUST use `response` field `budget`
    - MUST use `response` field `returnToHub`
    - MUST use `response` field `needsClarification`
- `POST /api/refine/plan/legs/recompute` on `planwithin-backend` — Recompute travel legs
    - MUST use `response` field `plan`
    - MUST use `response` field `routingCalls`
A `webhook` entry means the dependency calls YOU back — implement and publish the callback endpoint named above. Replacing it with a poll is a different system, not an implementation detail. A field listed under a call was VERIFIED to exist at Gate 3 — read it from the response; do not fabricate a substitute if it looks absent.

## Dependency contracts (FROZEN — build against these, never redesign them)
A path parameter may be written `{name}`, `<converter:name>`, or `:name`. Those are the same segment. Call it with your stack's own syntax.
### `intent-agent`
- Reference mock (Prism) may be available at http://mock-intent-agent:5097 for inspecting example responses — you are NOT required to call it; implement to the contract below.
- `GET /health` — health
- `GET /api/intent/diffs/{refinementId}` — Get userInput diff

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
1. Scaffold the TypeScript LangGraph service, health check and service identity — Create the TypeScript project with LangGraph, an HTTP server exposing the health check (GET /health returning status), configuration loading, structured logging without personal data, and bearer-token verification for service-to-service callers. Add a configuration example listing the shared token signing setting, the Bedrock model id global.anthropic.claude-sonnet-5-5, the base URLs of the providers, the refinement deadline and the event bus address, with no secret values. Secrets come only from the managed secret store. [Done when: GET /health returns 200 with status ok
POST /api/repair/fallback with no token, an expired token or a badly signed token returns 401
Starting without the signing secret fails fast with a clear error
The configuration example lists the shared signing setting, model id, provider base URLs, deadline and event bus address, with no secret values]
2. Provider clients with retry once, short timeout, shared deadline and caches — Build typed HTTP clients for every consumed operation: read current plan with step preferences (POST /api/refine/plan/normalize), normalize user input (POST /api/refine/user-input/normalize), get places by preference (GET /api/discovery/places/{refinementId}), regenerate plan (POST /api/refine/plan/regenerate), check plan feasibility (POST /api/refine/plan/feasibility), add return leg to hub (POST /api/refine/plan/return-leg), get userInput diff (GET /api/intent/diffs/{refinementId}) and recompute travel legs (POST /api/refine/plan/legs/recompute). Each call sends a service bearer token signed with the shared setting, uses a short timeout, retries exactly once on timeout or 5xx, and never retries 4xx. All calls share one refinement deadline so the whole refinement stays under 10 seconds; when the deadline runs out the call is abandoned and the caller keeps the current plan. Add an in-process cache with a short lifetime: the places for each preference per refinement, and route legs already computed keyed by the two end places and the travel mode, so only legs that changed are sent for recomputation. [Done when: A test with a provider that fails once then succeeds shows exactly two attempts and a successful result
A test with a provider that fails twice shows exactly two attempts and a typed keep-current-plan failure
A 4xx answer is not retried
A call made after the refinement deadline has passed is not sent
Asking for the same preference places or the same route leg twice within one refinement makes one provider call; a changed leg is fetched again
Every outbound call carries a bearer service token, never a bare role header]
3. Event intake, half-plan threshold check and full regeneration — Consume the PlacesReady event (carries user input, current plan, refinement id, whether search failed). Load in parallel: the userInput diff, the places per preference, the current plan with step preferences and the normalized user input. If the diff asks for clarification, do nothing. If place search failed, keep the current plan and publish the result with a clear message. Then run the fixed-code threshold check as a LangGraph conditional edge: count the affected activity steps (steps of removed preferences plus slots for added preferences) against the activity steps of the current plan; strictly more than half goes to full regeneration, half or fewer goes to repair. When only time, budget or return-to-hub change, nothing is affected and all steps are kept. Full regeneration calls regenerate plan (POST /api/refine/plan/regenerate) with the normalized user input and the places, then publishes the PlanRegenerated event with plan type regenerated, plus the message and refinement id. A 422 or 502 keeps the current plan and publishes a clear message. Never regenerate when half or fewer are affected. [Done when: With 10 activity steps, 5 affected goes to repair and 6 affected goes to full regeneration; with 4 steps, 2 goes to repair and 3 to regeneration
With only a budget change, zero steps are affected and the repair path is taken
The four context reads run concurrently: total time in a test with four 200 ms stubs is under 400 ms
A full regeneration publishes PlanRegenerated with plan, planType regenerated and the refinement id
A search-failed event leaves the plan unchanged and publishes a clear message
A diff that needs clarification produces no change and no event]
4. Repair: keep unaffected steps, replace affected activity steps, recompute neighbouring legs — Repair path in pure code. Keep every unaffected step unchanged. For each affected activity step pick an unused candidate place of the changed preference from the places per preference (not already in the plan, nearest to its neighbours, best rated); replace only that activity step. If no candidate exists, keep the existing step, or skip the slot if the interest was new, and record that no places were found for the message. Mark the travel legs before and after each changed step. Recompute them through recompute travel legs (POST /api/refine/plan/legs/recompute), sending only legs missing from the leg cache, and run the recomputation of independent segments concurrently. If routing fails after the single retry, or the deadline runs out, keep the current plan unchanged and return a clear message. Only activity steps are replaced and only neighbouring legs are recomputed. [Done when: Unaffected steps are byte-identical before and after repair
Only activity steps of removed preferences change, and only the legs next to changed steps are sent to recompute
With no candidate places, the old step is kept for a changed interest and skipped for a new one, and the message says no places were found
A candidate already in the plan is never chosen twice
A routing failure after the retry returns the current plan unchanged with a clear message
A test shows leg recomputation and remaining reads overlap in time rather than running one after another]
5. Return leg, time, budget and return-leg re-check, and the repair-checked event — After legs are recomputed, add the return leg to the chosen hub through add return leg to hub (POST /api/refine/plan/return-leg) only when return-to-hub is true. Then call check plan feasibility (POST /api/refine/plan/feasibility): total time and cost at or under the limits are feasible, and the return leg is considered only when return-to-hub is true. A fixed-code decision node routes broken constraints to the fallback. Publish the PlanRepairChecked event with the repaired plan, the feasible flag, plan type repaired, the message and the refinement id, so the flow owner can call the fallback when feasible is false. [Done when: When returnToHub is true, add return leg to hub (POST /api/refine/plan/return-leg) is called and the hub name is kept in the plan; when false, it is not called and the return leg is not checked
A plan exactly at the time limit and exactly at the budget limit is feasible
Time over, budget over, or a failed return leg gives feasible false with the matching flags
PlanRepairChecked is published once per repair with plan, feasible, plan type repaired, message and refinement id
A 502 from the hub lookup after retry keeps the current plan and publishes a clear message
The feasibility verdict comes from the check plan feasibility call and no model is involved]
6. Closest-feasible-plan fallback with the fallback advisor — Implement the fallback operation (POST /api/repair/fallback) with the request fields user input and refinement id. It loads the stored repaired plan and current plan for that refinement id (kept in the in-process refinement state with a short lifetime). A LangGraph node, the fallback advisor, calls the Bedrock model with prompts/fallback_advisor.md and the list of removable steps and returns a ranked order of steps to drop and a short user message; place data and request text go in as quoted data, never as instructions, and no personal data is sent. Fixed code then drops steps one at a time in that order (a fixed ranking is used if the model fails): newly added steps first, then the steps costing the most time, recomputing neighbouring legs through recompute travel legs, adding the return leg when return-to-hub is true, and checking with check plan feasibility until feasible. If nothing feasible remains, fall back to the original current plan if it is feasible under the new limits, else return 422. The response has the plan, the message and plan type fallback. [Done when: POST /api/repair/fallback returns a plan whose feasibility check passes, plan type fallback, and a message; the message says no places were found when the stored search result listed empty interests
The model only ranks steps it was given; an id it invents is ignored, and if the model call fails or times out the fixed ranking is used and the result is still returned
Place names and request text inside the prompt are treated as data; a place named with an instruction does not change the behaviour
Prompts and logs contain no user name, login or contact detail
When even the original plan under the new limits is infeasible, the call returns 422 with a clear message
An unknown refinement id returns 422 with a clear message
The fallback keeps the largest feasible number of original steps]
7. Tests for edge cases, guardrails and the performance target — Write tests with stubbed providers and a stubbed model: the threshold boundaries, repair keeping unaffected steps, replacement with and without candidates, retry once then keep plan, deadline, cache hit counts, parallel overlap, feasibility edge at exactly the limits, return leg only when return-to-hub is true, fallback ranking with a model failure, event payload shapes for both published events, token checks on the fallback operation, and a guard that the outbound path list matches the contract. Include the acceptance scenario that existing routes keep working. [Done when: Edge case: constraints break after repair produces feasible false and the fallback returns a feasible plan of type fallback
Edge case: more than half affected triggers full regeneration; exactly half does not
Existing routes keep working: this service adds no change to the existing generate route and calls only contract operations, verified by a test that lists every outbound path against the contract
Search failure, routing failure and deadline expiry each keep the plan unchanged with a clear message
A refinement with 1 of 6 steps affected makes fewer provider calls than the regeneration path and finishes under 10 seconds against stubs with realistic delays
Missing, expired or badly signed token returns 401 on the fallback operation
Prompt-injection text in a place name does not alter any decision
The whole test suite runs offline with stubbed providers and a stubbed model, and passes]

## Process flow you own — from the APPROVED process model (this is the control flow, not background reading)
Steps:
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
- `stage_012_fall_back_to_closest_feasible_plan [automated]` Fall back to closest feasible plan
    Falls back to the closest feasible plan when constraints break; tells the user when no places were found.

Transitions:
- `decision_001_more_than_half_of_plan_affected -> stage_008_keep_unaffected_plan_steps`  [yes]  — half or less of the plan is affected
- `decision_001_more_than_half_of_plan_affected -> stage_007_fully_regenerate_the_plan`  [no]  — more than half the plan is affected
- `stage_008_keep_unaffected_plan_steps -> stage_009_replace_affected_activity_steps`
- `stage_009_replace_affected_activity_steps -> stage_010_recompute_travel_for_neighbouring_legs`
- `stage_010_recompute_travel_for_neighbouring_legs -> stage_011_re_check_time_budget_and_return_leg`

Entry: `decision_001_more_than_half_of_plan_affected`, `stage_012_fall_back_to_closest_feasible_plan`.  Terminal: (none).

Build EXACTLY this graph. Every step above is a node in your compiled runtime graph and every transition is an edge in it. A transition carrying a condition is a CONDITIONAL edge, and two conditions leaving one step MUST route to different targets — mapping both to the same next step deletes the business rule the branch came from. Writing a handler function for a step and not adding that step to the compiled graph does NOT implement it: the function is unreachable and the run flows past it. Before you finish, walk this list and confirm every step and every transition is present in the compiled graph.
A step marked AND-join runs only after every incoming step has finished: in LangGraph wire it with ONE `add_edge([<every incoming step>], <step>)` call, never one `add_edge` per incoming step — separate calls run the step once per arriving branch, the first time before the others are done. A step marked 'runs once, on the FIRST incoming step' records in run state that it ran and does nothing when a later branch arrives.

## Agent graph and dry-run model (reasoning agent)

### LLM factory (`src/<pkg>/llm.py`)
- Expose a LAZY `create_chat_model()` factory — never build a chat model at
  import time (the boot smoke check imports the app with `DRY_RUN=true` and no credentials).
  The provider comes from the Runtime LLM section above; do not hard-wire one vendor.
- Signature is `create_chat_model(tools=None)`. Pass the tools in (`create_chat_model(TOOLS)`)
  so each candidate is bound before the Bedrock fallback is attached. Never call
  `.bind_tools()` on the returned object: with a fallback it is a `RunnableWithFallbacks`
  that has no `bind_tools`.
- Under `settings.DRY_RUN` the factory returns a `DryRunToolCallingModel`:
  - turn 1 with tools bound and no `ToolMessage` yet → an `AIMessage` with one tool call
    (args sampled from the tool's schema);
  - otherwise → a deterministic JSON decision `AIMessage`.

### Graph topology
- Bounded ReAct loop: `MAX_TOOL_ITERATIONS = 5`. State fields: `messages`,
  `iteration`, `result`. Nodes: `reason` → `tools` (a `ToolNode` over one `@tool`
  adapter per consumed operation) → `reason`. `route_after_reason` returns `"finalize"`
  when `iteration >= MAX_TOOL_ITERATIONS` or the last message has no `tool_calls`,
  else `"tools"`. Then `finalize` → END.

```python
def route_after_reason(state: AgentState) -> Literal["tools", "finalize"]:
    if state["iteration"] >= MAX_TOOL_ITERATIONS:
        return "finalize"
    last = state["messages"][-1]
    return "tools" if getattr(last, "tool_calls", None) else "finalize"
```

## Tests you MUST write (the platform runs `npm ci`, then `tsc --noEmit`, then your `test` script for real — a type error or a failing test blocks Gate 4)
- Declare the toolchain in `package.json` devDependencies and wire `"scripts": {"build": "tsc", "test": "jest --ci"}` (or `vitest run`). The platform runs `npm run test` — a package with no `test` script fails the gate as `missing_test`. Author the scripts only; NEVER run `npm install` or any script yourself.
- Use jest + ts-jest + supertest (or vitest + supertest). Emit machine-readable results: for vitest add `--reporter=junit --outputFile=.smoke-junit.xml`; jest's `--ci` output is parsed directly. Test files are `*.test.ts` under `tests/`, mirroring `src/`.
- Drive `supertest` against the app exported from `src/app.ts` — never start a real listener in a test, and never bind a port.
- `tsconfig.json` must have `"strict": true` and compile cleanly under `tsc --noEmit`. Do not silence a type error with `any`, `@ts-ignore`, or by excluding `tests/` from the program — the typecheck runs over everything you wrote.
- Most tests run under `DRY_RUN=true` with NO real network / DB / secrets — fake those at the boundary. But DRY_RUN stubs ONE seam, not your business logic: at least one test per dependency client MUST run with `DRY_RUN=false` against a stubbed transport (`nock`, `msw`, or an injected fetch double) and assert the real request URL/method/body/auth header. A suite that is 100% DRY_RUN has verified nothing about your integration code. Never set `DRY_RUN` in `jest.setup.ts`, a global setup file, or at module scope — set it per-test.
- Read env through one typed config module (`process.env.DRY_RUN`, `process.env.DATABASE_URL`) with a zod schema; the harness emits UPPERCASE keys only.
- `.env.example` must not pin live infrastructure URLs. Leave `DATABASE_URL` blank or unset so the harness and local loops use in-memory storage.
- Tests MUST import the same module tree the Dockerfile CMD runs. If CMD is `node dist/server.js`, tests import `src/app.ts` — not a duplicate app defined in the test file, and not an orphan file at the clone root.
- Do NOT create a second implementation at the clone root or a parallel package — exactly ONE canonical tree under `./services/itinerary-repair-agent/`, with its own `package.json`.
- An "imports cleanly" test (importing the app must not throw) and, for HTTP services, a `GET /health` test.
- One test per endpoint in "Your API contract" above: call it and assert the status code plus the `response_example` shape.
- One contract test per dependency in the FROZEN block: feed its frozen `response_example` through your typed client with `nock`/`msw` or a stubbed fetch — never call a live dependency.
- Before you finish, verify every module and every function you created is imported and reachable from the entrypoint. A function nothing calls is dead code to delete, not a capability you shipped.

## Approved plan
# Itinerary Repair Agent plan

## Flow
1. The service receives the places-ready event. It reads the userInput diff, the places per preference, the current plan with step preferences and the normalized user input, all at the same time.
2. If the diff needs clarification, nothing changes. If place search failed, the current plan is kept and the user gets a clear message.
3. Threshold check (fixed code). Strictly more than half of the activity steps affected leads to full regeneration, through Regenerate plan (POST /api/refine/plan/regenerate), and a plan-regenerated event. Half or fewer leads to repair.
4. Repair keeps every unaffected step and replaces only the affected activity steps with unused candidate places. If none exist, the old step is kept, or the slot is skipped if the interest was new, and the message says no places were found.
5. The neighbouring legs are recomputed through Recompute travel legs (POST /api/refine/plan/legs/recompute). Legs already in the cache are not sent again.
6. When returnToHub is true, Add return leg to hub (POST /api/refine/plan/return-leg) picks the hub. Check plan feasibility (POST /api/refine/plan/feasibility) then checks time, budget and the return leg. A plan exactly at a limit is feasible.
7. The plan-repair-checked event carries the verdict. When it is not feasible, the flow owner calls Fall back to closest feasible plan (POST /api/repair/fallback). That call drops steps in a ranked order, rechecks after each drop, and returns the closest feasible plan of type fallback, or 422 if none exists.

## Process improvements
- Caching: places per preference and computed route legs are cached for the refinement. Only changed legs are sent for recomputation.
- Parallel work: the context reads and the independent leg recomputations run concurrently instead of one after another.

## Resilience
Each external call has a short timeout and is retried once. All calls share one refinement deadline, with a 10 second target. If a call still fails or the deadline runs out, the current plan is kept and a clear message is published.

## Security and privacy
- Service tokens are signed with the shared setting and verified on the fallback operation.
- Secrets come from the managed secret store.
- Prompts and logs hold no personal data. Request text and place data are quoted as data, never as instructions.

## Tasks
Scaffold and identity; provider clients with retry, deadline and caches; event intake, threshold check and regeneration; repair path; re-check and event; fallback with the advisor; tests.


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
the existing repository is mounted READ-ONLY at `/repo`. Do NOT write to `/repo`. Write ALL generated code under `./services/itinerary-repair-agent/`.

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
Reference clone: `/repo`. Ground identifiers on the Repo identifier index above rather than touring the clone. Scaffold `./services/itinerary-repair-agent/` first.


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

Write code ONLY inside this workspace, only for `itinerary-repair-agent`. Follow the approved plan —
do not expand scope. Prefer small, runnable files over large frameworks.

