import express, { Express, NextFunction, Request, Response } from 'express';
import { Config, loadConfig } from './config';
import { InvalidEventError } from './errors';
import { consoleLogger } from './logger';
import { buildRuntime } from './runtime';
import { DiffReadyEventSchema, DiscoveryService } from './service';
import { verifyServiceToken } from './token';
import { Logger } from './types';

export interface AppDeps {
  config: Config;
  service: DiscoveryService;
  logger?: Logger;
}

/** Rejects requests without a valid, unexpired bearer token signed with the service secret. */
function requireServiceToken(secret: string | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header('authorization') ?? '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!secret || !match || !verifyServiceToken(match[1], secret).ok) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };
}

export function createApp(deps: AppDeps): Express {
  const logger = deps.logger ?? consoleLogger;
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  const auth = requireServiceToken(deps.config.signingSecret);

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/discovery/places/:refinementId', auth, async (req, res) => {
    try {
      const view = await deps.service.getPlaces(req.params.refinementId);
      if (!view) {
        res.status(404).json({ error: 'refinement not found' });
        return;
      }
      res.status(200).json(view);
    } catch (error) {
      logger.error('failed to read places', { reason: error instanceof Error ? error.message : 'unknown' });
      res.status(503).json({ error: 'storage unavailable' });
    }
  });

  app.post('/events/UserInputDiffReady', auth, async (req, res) => {
    const parsed = DiffReadyEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid event', accepted: false });
      return;
    }
    try {
      await deps.service.handleDiffReady(parsed.data);
      res.status(200).json({ accepted: true });
    } catch (error) {
      if (error instanceof InvalidEventError) {
        res.status(400).json({ error: error.message, accepted: false });
        return;
      }
      logger.error('event handling failed', { reason: error instanceof Error ? error.message : 'unknown' });
      res.status(503).json({ error: 'event handling failed', accepted: false });
    }
  });

  return app;
}

/** An express app that builds its runtime from the environment on the first request. */
function createLazyApp(): Express {
  const shell = express();
  let inner: Express | undefined;
  shell.use((req: Request, res: Response, next: NextFunction) => {
    if (!inner) {
      const config = loadConfig();
      inner = createApp({ config, service: buildRuntime(config) });
    }
    inner(req, res, next);
  });
  return shell;
}

export const app: Express = createLazyApp();
