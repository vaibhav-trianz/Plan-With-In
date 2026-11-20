import { createApp } from "./appFactory";
import { ConfigError, loadConfig } from "./config";

function main(): void {
  try {
    const config = loadConfig();
    const app = createApp(config);
    app.listen(config.port, () => {
      process.stdout.write(`${JSON.stringify({ level: "info", event: "listening", port: config.port, dryRun: config.dryRun })}\n`);
    });
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }
}

main();
