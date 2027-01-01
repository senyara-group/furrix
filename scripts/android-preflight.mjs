import { validateMobileConfig } from './mobile-config.mjs';

/** Contrôle local, sans appels réseau, ni valeur de configuration dans le résultat. */
export function androidPreflight({ tools, firebase, mobileEnv }) {
  const checks = {
    java21: tools.javaMajor === 21,
    sdk36: tools.sdk36 === true,
    buildTools36: tools.buildTools36 === true,
    firebase: firebase?.project_info?.project_id === 'furrix-8dd6e' &&
      Array.isArray(firebase.client) && firebase.client.some(
        client => client?.client_info?.android_client_info?.package_name === 'fr.furrix.app',
      ),
    mobileConfig: false,
  };
  try {
    validateMobileConfig(mobileEnv);
    checks.mobileConfig = true;
  } catch { /* Ne jamais restituer une erreur contenant les valeurs locales. */ }
  const blockers = Object.entries(checks).filter(([, ready]) => !ready).map(([name]) => name);
  return { status: blockers.length ? 'blocked' : 'ready', checks, blockers, compilationExecutee: false };
}
