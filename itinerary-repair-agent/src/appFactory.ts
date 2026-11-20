import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import { rejectInvalidTokenIfPresent, requireServiceToken } from "./auth";
import { loadConfig } from "./config";
import type { AppConfig } from "./config";
import { buildGraph } from "./graph";
import { EventProcessor } from "./intake";
import { createRuntime } from "./runtime";
import type { Runtime, RuntimeOverrides } from "./runtime";
import { FallbackRequestSchema, PlacesReadyEventSchema } from "./types";

export interface AppHandle extends Express {
  locals: Express["locals"] & { runtime: Runtime; processor: EventProcessor };
}

/** Builds the HTTP app: health, event intake and the fallback operation. */
export function createApp(config: AppConfig = loadConfig(), overrides: RuntimeOverrides = {}): AppHandle {
  const runtime = createRuntime(config, overrides);
  const graph = buildGraph(runtime);
  const processor = new EventProcessor(runtime, graph);
  const app = express() as AppHandle;
  app.locals.runtime = runtime;
  app.locals.processor = processor;
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok" });
  });

  app.post("/events/PlacesReady", rejectInvalidTokenIfPresent(config.signingSecret), (req: Request, res: Response) => {
    const parsed = PlacesReadyEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_event", message: "refinementId, searchFailed, userInput and currentPlan are required" });
      return;
    }
    processor.submit(parsed.data);
    res.status(200).json({ accepted: true });
  });

  app.post("/api/repair/fallback", requireServiceToken(config.signingSecret), async (req: Request, res: Response, next: NextFunction) => {
    const parsed = FallbackRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request", message: "refinementId and userInput are required" });
      return;
    }
    try {
      const result = await graph.invoke({ mode: "fallback", deadline: runtime.newDeadline(), fallbackInput: parsed.data });
      const outcome = result.outcome;
      if (outcome?.kind === "fallback") {
        res.status(200).json({ plan: outcome.plan, message: outcome.message, planType: "fallback" });
        return;
      }
      res.status(422).json({ error: "no_feasible_plan", message: outcome?.kind === "fallback_failed" ? outcome.message : "No feasible plan found" });
    } catch (err) {
      next(err);
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = typeof err === "object" && err !== null && (err as { type?: string }).type === "entity.parse.failed" ? 400 : 500;
    if (status === 500) runtime.logger.error("unhandled_error", { reason: err instanceof Error ? err.name : "unknown" });
    res.status(status).json({ error: status === 400 ? "invalid_json" : "internal_error", message: status === 400 ? "The request body is not valid JSON" : "Internal error" });
  });

  return app;
}
