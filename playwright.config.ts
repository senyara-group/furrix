import { existsSync, readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Clés de la base LOCALE écrites par scripts/e2e-supabase.mjs (fichier ignoré par git).
if (existsSync(".env.e2e.local"))
  for (const line of readFileSync(".env.e2e.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^(E2E_\w+)=(.*)$/);
    const key = m?.[1], value = m?.[2];
    if (key && value !== undefined && !process.env[key]) process.env[key] = value;
  }

// Machine neuve : message clair plutôt qu'une application « indisponible » et des échecs en cascade.
if (!process.env.E2E_SUPABASE_URL)
  throw new Error("Parcours E2E : base locale absente. Lance d'abord `npm run e2e:setup` (Docker requis), puis `npm run test:e2e`.");

const CI = !!process.env.CI;

/**
 * Parcours de bout en bout sur une base Supabase LOCALE : `node scripts/e2e-supabase.mjs start`, puis `npm run test:e2e`.
 * L'application tourne en mode « e2e » : .env.e2e.local pointe vers cette base.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [["list"], ["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5174",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "web", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, grep: /@mobile/ },
  ],
  webServer: {
    command: "npx vite --mode e2e --host 127.0.0.1 --port 5174 --strictPort",
    url: "http://127.0.0.1:5174",
    // En local, un serveur e2e déjà lancé est réutilisé ; en CI, toujours un serveur neuf.
    reuseExistingServer: !CI,
    timeout: 60_000,
  },
});
