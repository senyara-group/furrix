/// <reference types="vitest/jsdom" />

// Vitest 2 conserve les globaux Web Storage de Node 26 au lieu de les reprendre de jsdom.
// Les tests navigateur utilisent le stockage isolé de leur fenêtre jsdom.
if (typeof jsdom !== 'undefined') {
  const { window } = jsdom;
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      get: () => window[key],
    });
  }
}
