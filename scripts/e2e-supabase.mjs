#!/usr/bin/env node
/**
 * Base Supabase LOCALE pour les parcours Playwright (Docker requis).
 *
 * - copie supabase/migrations, supabase/functions et supabase/config.toml dans .e2e/ (jamais modifiés dans le dépôt) ;
 * - active l'API, la connexion par e-mail, la boîte mail de test (Mailpit) et la fonction de suppression de compte
 *   sur cette copie uniquement ;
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
cpSync(join(root, "supabase/functions"), join(work, "supabase/functions"), { recursive: true });
let config = readFileSync(join(root, "supabase/config.toml"), "utf8");
config = config
  .replace('project_id = "furrix-dev"', 'project_id = "furrix-e2e"')
  .replace(/\[api\]\r?\n#[^\n]*\r?\nenabled = false/, "[api]\nenabled = true")
  .replace(/enable_signup = false/g, "enable_signup = true")
  .replace("enable_confirmations = true", "enable_confirmations = false")
  // Liens d'e-mail (mot de passe oublié) vers l'application des parcours.
  .replace('site_url = "http://127.0.0.1:5173"', 'site_url = "http://127.0.0.1:5174"')
  .replace("additional_redirect_urls = []", 'additional_redirect_urls = ["http://127.0.0.1:5174/**", "http://127.0.0.1:5175/**"]')
  // Fonction de suppression de compte servie localement, activée pour cette base jetable seulement.
  .replace(/\[edge_runtime\]\r?\nenabled = false/, '[edge_runtime]\nenabled = true\n\n[edge_runtime.secrets]\nFURRIX_ACCOUNT_DELETION_ENABLED = "true"');
writeFileSync(join(work, "supabase/config.toml"), config);

run(["start", "-x", "studio,imgproxy,vector,logflare,supavisor,realtime"]);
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
  `E2E_MAIL_URL=${status.INBUCKET_URL ?? status.MAILPIT_URL ?? "http://127.0.0.1:54324"}`,
  // Réglages fixes : les parcours ne dépendent pas du .env.local de la machine (lu aussi par Vite en mode e2e).
  "VITE_PRIVATE_BETA=true",
  "VITE_REGISTRATION_ENABLED=true",
  "VITE_TERMS_URL=https://furrix.fr/conditions",
  "VITE_TERMS_VERSION=e2e-1",
  "VITE_PRIVACY_URL=https://furrix.fr/confidentialite",
  "VITE_PRIVACY_VERSION=e2e-1",
  "VITE_MAPBOX_TOKEN_WEB=",
  "VITE_MAPBOX_TOKEN_APP=",
  "VITE_SITTING_TEST_CHECKOUT=false",
  "",
].join("\n"));
console.log("Base locale prête. Lance : npm run test:e2e");
