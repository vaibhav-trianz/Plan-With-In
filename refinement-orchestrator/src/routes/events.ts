import { Router, type NextFunction, type Request, type Response } from 'express';
import { EventValidationError } from '../eventBus';
import type { Runtime } from '../runtime';
import type { EventName } from '../types';

/** POST /events/<EventName> for each event the orchestrator consumes. */
export function eventsRouter(getRuntime: () => Runtime): Router {
  const router = Router();

  const deliver =
    (name: EventName) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const runtime = getRuntime();
        await runtime.ready;
        const accepted = await runtime.bus.receive(name, req.body);
        res.status(200).json({ accepted });
      } catch (error) {
        if (error instanceof EventValidationError) {
          res.status(400).json({ error: 'invalid event', fields: error.message });
          return;
        }
        next(error);
      }
    };

  router.post('/events/UserInputDiffReady', deliver('UserInputDiffReady'));
  router.post('/events/PlacesReady', deliver('PlacesReady'));
  router.post('/events/PlanRepairChecked', deliver('PlanRepairChecked'));
  router.post('/events/PlanRegenerated', deliver('PlanRegenerated'));

  return router;
}
