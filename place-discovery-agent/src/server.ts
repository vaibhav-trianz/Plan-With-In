import { createApp } from './app';
import { loadConfig } from './config';
import { consoleLogger } from './logger';
import { buildRuntime } from './runtime';

const config = loadConfig();
const app = createApp({ config, service: buildRuntime(config) });

app.listen(config.port, () => {
  consoleLogger.info('place-discovery-agent listening', { port: config.port, dryRun: config.dryRun });
});
