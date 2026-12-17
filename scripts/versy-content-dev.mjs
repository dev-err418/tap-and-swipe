import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";

const root = "cloudflare/versy-content";
const key = randomBytes(32).toString("hex");
mkdirSync(root + "/.wrangler", { recursive: true });
writeFileSync(root + "/.wrangler/local-agent", key, { mode: 0o600 });
const digest = createHash("sha256").update(key).digest("hex");
const child = spawn(
  "npx",
  [
    "--yes",
    "wrangler@4.175.0",
    "dev",
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    "8787",
    "--config",
    root + "/wrangler.jsonc",
    "--var",
    "CONTENT_AGENT_SHA256:" + digest,
    "--var",
    "CONTENT_PUBLISH:off",
    "--var",
    "CONTENT_ACCOUNTS:[]",
  ],
  { stdio: "inherit" },
);
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
