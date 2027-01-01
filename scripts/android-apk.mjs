import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadEnv } from "vite";
import { androidEnvironment } from "./android-environment.mjs";
import { androidPreflight } from "./android-preflight.mjs";

// Le diagnostic est identique au début de la compilation et en mode recette.
// Aucun téléchargement, secret affiché, synchronisation ou build si un prérequis manque.
let firebase = null;
try {
  firebase = JSON.parse(readFileSync("android/app/google-services.json", "utf8"));
} catch { /* Fichier manquant ou invalide : signaler le contrôle bloqué. */ }
let mobileEnv = {};
try {
  mobileEnv = { ...loadEnv('mobile', process.cwd(), 'VITE_'),
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('VITE_'))) };
} catch { /* Configuration illisible : ne pas exposer les détails. */ }
const tools = androidEnvironment();
const report = androidPreflight({ tools, firebase, mobileEnv });
console.log(JSON.stringify(report, null, 2));
if (report.status !== 'ready') process.exit(2);
if (process.argv.includes('--preflight')) process.exit(0);
const prepare = spawnSync(process.execPath, ["scripts/mobile.mjs", "android"], {
  stdio: "inherit",
  env: tools.env,
  windowsHide: true,
});
if (prepare.error || prepare.status !== 0) process.exit(1);
const win = process.platform === "win32";
const result = spawnSync(
  win ? "cmd.exe" : "./gradlew",
  win ? ["/d", "/c", "gradlew.bat", "assembleDebug"] : ["assembleDebug"],
  { cwd: "android", stdio: "inherit", env: tools.env, windowsHide: true },
);
if (result.error || result.status !== 0) process.exit(1);
console.log("APK de test : android/app/build/outputs/apk/debug/app-debug.apk");
