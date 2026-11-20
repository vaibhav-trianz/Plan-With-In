/**
 * Data-only tool surface of the refinement flow, mounted under /api/refine.
 * Request text is never interpreted, no route writes to MongoDB and nothing
 * from the request body (plans, places, coordinates) is logged.
 */
import { Router, type Request, type RequestHandler, type Response } from "express";
import { RefineError, createRefineContext, type ContextOptions, type RefineContext } from "./refineContext";
import {
  addReturnLeg,
  checkFeasibility,
  createDefaultDeps,
  normalizePlan,
  normalizeUserInput,
  parseSearchQuery,
  recomputeLegs,
  regeneratePlan,
  searchPlaces,
  type RefineDeps
} from "./refineTools";

const DEADLINE_HEADER = "x-refine-deadline";

function bodyOf(req: Request): Record<string, unknown> {
  const body: unknown = req.body;
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof RefineError) {
    console.error(`Refine request failed: ${error.name} (${error.status})`);
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error("Refine request failed unexpectedly:", error instanceof Error ? error.name : "unknown error");
  res.status(500).json({ error: "The refinement failed unexpectedly. Your current plan is kept unchanged." });
}

export function createRefineRouter(injected?: RefineDeps, contextOptions: ContextOptions = {}): Router {
  const router = Router();
  let resolved: RefineDeps | undefined = injected;
  const getDeps = (): RefineDeps => {
    resolved ??= createDefaultDeps();
    return resolved;
  };

  const newContext = (req: Request): RefineContext =>
    createRefineContext({ ...contextOptions, deadlineHeader: req.headers[DEADLINE_HEADER] });

  const route = (run: (req: Request) => Promise<unknown> | unknown): RequestHandler => {
    return async (req, res) => {
      try {
        res.json(await run(req));
      } catch (error) {
        sendError(res, error);
      }
    };
  };

  router.post("/user-input/normalize", route((req) => normalizeUserInput(req.body)));

  router.post("/plan/normalize", route((req) => normalizePlan(req.body)));

  router.post(
    "/plan/regenerate",
    route((req) => {
      const body = bodyOf(req);
      return regeneratePlan(
        { userInput: body.userInput, placesByPreference: body.placesByPreference },
        getDeps(),
        newContext(req)
      );
    })
  );

  router.post(
    "/plan/feasibility",
    route((req) => {
      const body = bodyOf(req);
      return checkFeasibility({ plan: body.plan, userInput: body.userInput });
    })
  );

  router.post(
    "/plan/return-leg",
    route((req) => {
      const body = bodyOf(req);
      return addReturnLeg({ plan: body.plan, returnToHub: body.returnToHub }, getDeps(), newContext(req));
    })
  );

  router.get(
    "/places/search",
    route(async (req) => {
      const query = parseSearchQuery(req.query);
      const placesByPreference = await searchPlaces(query, getDeps(), newContext(req));
      return { placesByPreference };
    })
  );

  router.post(
    "/plan/legs/recompute",
    route((req) => {
      const body = bodyOf(req);
      return recomputeLegs({ plan: body.plan, affectedSteps: body.affectedSteps }, getDeps(), newContext(req));
    })
  );

  return router;
}
