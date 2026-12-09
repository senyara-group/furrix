/**
 * Actualisation périodique, suspendue quand l'onglet ou l'application est en arrière-plan,
 * et relancée dès son retour au premier plan. Renvoie le nettoyage (qui appelle aussi `stop`).
 */
export function pollWhileVisible(run: () => unknown, every: number, stop: () => void = () => {}) {
  const tick = () => { if (!document.hidden) void run(); };
  const timer = window.setInterval(tick, every);
  document.addEventListener('visibilitychange', tick);
  return () => { stop(); window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
}
