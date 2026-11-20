import { Pool } from "pg";
import { app } from "./app";
import { loadConfig } from "./config";
import { logger } from "./logger";
import { poolQueryable, runMigrations } from "./repository";

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.DATABASE_URL) {
    const pool = new Pool({ connectionString: config.DATABASE_URL });
    const ran = await runMigrations(poolQueryable(pool));
    await pool.end();
    logger.info("migrations_applied", { count: ran.length });
  }
  app.listen(config.PORT, () => {
    logger.info("intent_agent_listening", { port: config.PORT });
  });
}

main().catch((err: unknown) => {
  logger.error("startup_failed", { message: err instanceof Error ? err.message : "unknown" });
  process.exit(1);
});
