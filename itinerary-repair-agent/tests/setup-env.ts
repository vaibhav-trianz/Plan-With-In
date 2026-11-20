import { readFileSync } from "node:fs";
import path from "node:path";

// Loads .env.test into the process environment for every test file. DRY_RUN is deliberately not set here.
const file = path.resolve(__dirname, "..", ".env.test");
for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
  const trimmed = line.trim();
  if (trimmed === "" || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq <= 0) continue;
  const key = trimmed.slice(0, eq).trim();
  if (process.env[key] === undefined) process.env[key] = trimmed.slice(eq + 1).trim();
}
