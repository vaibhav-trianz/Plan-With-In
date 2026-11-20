import { app, getDefaultRuntime } from './app';
import { log } from './logger';

// Building the runtime reads the environment and throws when the shared signing
// setting (or another required setting) is missing, so the process stops at startup.
const runtime = getDefaultRuntime();

runtime.ready
  .then(() => {
    app.listen(runtime.config.port, () => {
      log('info', 'refinement-orchestrator listening');
    });
  })
  .catch(() => {
    log('error', 'startup failed');
    process.exit(1);
  });
