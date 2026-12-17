#!/usr/bin/env node
/**
 * Prépare une machine neuve pour les tests (idempotent, sans rien toucher aux bases hébergées) :
 * - dépendances des tests SQL (supabase/tests) si absentes ;
 * - navigateur Chromium de Playwright (`--with-deps` en CI Linux pour les bibliothèques système).
 *
 * Usage : node scripts/test-setup.mjs [sql|e2e]   (sans argument : les deux)
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

const only = process.argv[2];
// Arguments fixes, écrits ici : une seule chaîne de commande, valable sous Windows comme sous Linux.
const run = (cmd, args) => execSync([cmd, ...args].join(" "), { stdio: "inherit" });
const npm = "npm", npx = "npx";

if (only !== "e2e" && !existsSync("supabase/tests/node_modules/@electric-sql/pglite")) {
  console.log("Installation des dépendances des tests SQL…");
  run(npm, ["ci", "--prefix", "supabase/tests", "--no-audit", "--no-fund"]);
}
if (only !== "sql") {
  console.log("Installation de Chromium pour Playwright…");
  run(npx, ["playwright", "install", ...(process.env.CI && process.platform === "linux" ? ["--with-deps"] : []), "chromium"]);
}
