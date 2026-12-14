import { existsSync, readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Clés de la base LOCALE écrites par scripts/e2e-supabase.mjs (fichier ignoré par git).
if (existsSync(".env.e2e.local"))
  for (const line of readFileSync(".env.e2e.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^(E2E_\w+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }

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
  reporter: [["list"]],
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
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
