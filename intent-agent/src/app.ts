import express, { type NextFunction, type Request, type Response } from "express";
import { Pool } from "pg";
import { requireBearer } from "./auth";
import { createBackendClient, type BackendClient, type FetchLike } from "./backendClient";
import { loadConfig, type Config } from "./config";
import { HttpEventPublisher, type EventPublisher } from "./events";
import { buildGraph } from "./graph";
import { createRefinementHandler } from "./handler";
import { createChatModel, type ChatModel, type ChatRequest } from "./llm";
import { logger } from "./logger";
import { InMemoryDiffRepository, PostgresDiffRepository, poolQueryable, type DiffRepository } from "./repository";
import { RefinementRequestedSchema } from "./schemas";

export interface AppOptions {
  config?: Config;
  repo?: DiffRepository;
  model?: ChatModel;
  backend?: BackendClient;
  backendFetch?: FetchLike;
  publisher?: EventPublisher;
}

export interface IntentApp extends express.Express {
  /** Resolves once every refinement accepted so far has finished processing. */
  drain(): Promise<void>;
}

const REFINEMENT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

/** Creates the chat model on first use so importing the app never needs credentials. */
function lazyModel(config: Config): ChatModel {
  let model: ChatModel | undefined;
  return {
    invoke(request: ChatRequest): Promise<string> {
      model = model ?? createChatModel(config);
      return model.invoke(request);
    },
  };
}

/** Builds the Express app and wires the repository, graph, clients and event handler. */
export function createApp(options: AppOptions = {}): IntentApp {
  const config = options.config ?? loadConfig();
  const repo =
    options.repo ??
    (config.DATABASE_URL
      ? new PostgresDiffRepository(poolQueryable(new Pool({ connectionString: config.DATABASE_URL })))
      : new InMemoryDiffRepository());
  const backend = options.backend ?? createBackendClient(config, options.backendFetch);
  const publisher = options.publisher ?? new HttpEventPublisher(config);
  const graph = buildGraph({ model: options.model ?? lazyModel(config), config });
  const handle = createRefinementHandler({ config, repo, backend, graph, publisher });
  const pending = new Set<Promise<unknown>>();

  const app = express() as IntentApp;
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok" });
  });

  app.post("/events/RefinementRequested", (req: Request, res: Response) => {
    const parsed = RefinementRequestedSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid event payload" });
      return;
    }
    const run: Promise<unknown> = handle(parsed.data)
      .catch(() => {
        logger.error("refinement_handler_crashed", { refinementId: parsed.data.refinementId });
      })
      .finally(() => pending.delete(run));
    pending.add(run);
    res.status(200).json({ accepted: true });
  });

  app.get(
    "/api/intent/diffs/:refinementId",
    requireBearer(() => config.SERVICE_TOKEN_SECRET),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = req.params.refinementId ?? "";
        if (!REFINEMENT_ID.test(id)) {
          res.status(400).json({ error: "invalid request" });
          return;
        }
        const stored = await repo.get(id);
        if (!stored) {
          res.status(400).json({ error: "invalid request" });
          return;
        }
        const { diff } = stored;
        res.status(200).json({
          affectedSteps: diff.affectedSteps,
          budget: diff.budget,
          clarifyingQuestion: diff.clarifyingQuestion,
          needsClarification: diff.needsClarification,
          preferencesAdded: diff.preferencesAdded,
          preferencesRemoved: diff.preferencesRemoved,
          returnToHub: diff.returnToHub,
          searchTags: diff.searchTags,
          suggestedOptions: diff.suggestedOptions,
          totalTime: diff.totalTime,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = typeof err === "object" && err !== null && "status" in err && err.status === 400 ? 400 : 500;
    logger.error("request_failed", { status });
    res.status(status).json({ error: status === 400 ? "invalid request" : "internal error" });
  });

  app.drain = async (): Promise<void> => {
    while (pending.size > 0) await Promise.allSettled([...pending]);
  };
  return app;
}

export const app = createApp();
