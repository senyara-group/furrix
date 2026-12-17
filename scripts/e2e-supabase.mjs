#!/usr/bin/env node
/**
 * Base Supabase LOCALE pour les parcours Playwright (Docker requis).
 *
 * - copie supabase/migrations et supabase/config.toml dans .e2e/ (jamais modifiés dans le dépôt) ;
 * - active l'API et la connexion par e-mail sur cette copie uniquement ;
 * - démarre la base avec toutes les migrations, puis écrit .env.e2e.local (ignoré par git).
 *
 * Usage : node scripts/e2e-supabase.mjs start | stop
 */
import { execFileSync, execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const work = join(root, ".e2e");
const cli = ["--yes", "supabase@" + readFileSync(join(root, "supabase/cli-version.txt"), "utf8").trim()];
// Arguments fixes (chemin de travail entre guillemets) : une seule chaîne, sans avertissement de Node sous Windows.
const run = (args, capture = false) =>
  execSync(["npx", ...cli, ...args, "--workdir", JSON.stringify(work)].join(" "), { stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit", encoding: "utf8" });

try {
  execFileSync("docker", ["info"], { stdio: "ignore" });
} catch {
  console.error("Docker ne répond pas : démarre Docker Desktop (ou le service Docker), puis relance cette commande.");
  process.exit(1);
}

if (process.argv[2] === "stop") {
  run(["stop", "--no-backup"]);
  process.exit(0);
}

// Base toujours neuve : une base déjà démarrée garderait d'anciennes migrations (supabase start ne les réapplique pas).
if (existsSync(join(work, "supabase/config.toml"))) {
  try { run(["stop", "--no-backup"]); } catch { /* déjà arrêtée */ }
}
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "supabase"), { recursive: true });
cpSync(join(root, "supabase/migrations"), join(work, "supabase/migrations"), { recursive: true });
let config = readFileSync(join(root, "supabase/config.toml"), "utf8");
config = config
  .replace('project_id = "furrix-dev"', 'project_id = "furrix-e2e"')
  .replace(/\[api\]\r?\n#[^\n]*\r?\nenabled = false/, "[api]\nenabled = true")
  .replace(/enable_signup = false/g, "enable_signup = true")
  .replace("enable_confirmations = true", "enable_confirmations = false");
writeFileSync(join(work, "supabase/config.toml"), config);

run(["start", "-x", "studio,imgproxy,vector,logflare,supavisor,realtime,edge-runtime,mailpit"]);
const status = Object.fromEntries(
  run(["status", "-o", "env"], true).split(/\r?\n/).map((l) => l.match(/^(\w+)="?([^"]*)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(status.API_URL ?? "")) throw new Error("API locale introuvable");
writeFileSync(join(root, ".env.e2e.local"), [
  "# Base Supabase LOCALE des parcours Playwright (scripts/e2e-supabase.mjs). Ne jamais y mettre une base hébergée.",
  `VITE_SUPABASE_URL=${status.API_URL}`,
  `VITE_SUPABASE_ANON_KEY=${status.ANON_KEY}`,
  `E2E_SUPABASE_URL=${status.API_URL}`,
  `E2E_ANON_KEY=${status.ANON_KEY}`,
  `E2E_SERVICE_ROLE_KEY=${status.SERVICE_ROLE_KEY}`,
  "",
].join("\n"));
console.log("Base locale prête. Lance : npm run test:e2e");
