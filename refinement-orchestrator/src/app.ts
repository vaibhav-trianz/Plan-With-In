import express, { type ErrorRequestHandler, type Express } from 'express';
import { loadConfig } from './config';
import { log } from './logger';
import { eventsRouter } from './routes/events';
import { refineRouter } from './routes/refine';
import { createRuntime, type Runtime } from './runtime';

interface HttpError extends Error {
  status?: number;
  type?: string;
}

const errorHandler: ErrorRequestHandler = (error: HttpError, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error.type === 'entity.parse.failed' || error.status === 400) {
    res.status(400).json({ error: 'invalid request' });
    return;
  }
  log('error', 'unhandled request error');
  res.status(500).json({ error: 'internal error' });
};

/**
 * Builds the Express app. The only routes are GET /health, POST /api/plans/refine and
 * the four POST /events/<EventName> delivery routes for consumed events.
 */
export function createApp(getRuntime: () => Runtime): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });
  app.use(refineRouter(getRuntime));
  app.use(eventsRouter(getRuntime));
  app.use(errorHandler);
  return app;
}

let defaultRuntime: Runtime | undefined;

/** Runtime built from the process environment on first use. */
export function getDefaultRuntime(): Runtime {
  defaultRuntime = defaultRuntime ?? createRuntime(loadConfig());
  return defaultRuntime;
}

export const app: Express = createApp(getDefaultRuntime);
