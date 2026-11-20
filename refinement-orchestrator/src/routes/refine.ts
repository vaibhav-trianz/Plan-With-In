import { Router } from 'express';
import { log } from '../logger';
import type { Runtime } from '../runtime';
import { RefineRequestSchema } from '../types';

/** POST /api/plans/refine */
export function refineRouter(getRuntime: () => Runtime): Router {
  const router = Router();

  router.post('/api/plans/refine', async (req, res, next) => {
    const parsed = RefineRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((issue) => issue.path.join('.'));
      log('info', 'refine request rejected: invalid body');
      res.status(400).json({ error: 'invalid request', fields });
      return;
    }
    try {
      const runtime = getRuntime();
      await runtime.ready;
      const response = await runtime.runner.refine(parsed.data);
      res.status(response.httpStatus).json(response.body);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
