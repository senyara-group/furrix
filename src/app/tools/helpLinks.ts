/** Adresses de l'aide : `#/aide?rubrique=…`. Module léger, importé par Garde et Services sans charger la page d'aide. */
export const helpTopics = ['trouver-garde', 'garde', 'rendez-vous', 'services', 'suivi', 'messages', 'perdu'] as const;
export type HelpTopic = typeof helpTopics[number];

export const helpHref = (topic?: HelpTopic) => '#/aide' + (topic ? '?rubrique=' + topic : '');

/** Rubrique demandée par l'adresse ; une valeur inconnue est ignorée. */
export function readHelpTopic(hash: string): HelpTopic | null {
  const value = new URLSearchParams(hash.split('?')[1] ?? '').get('rubrique');
  return (helpTopics as readonly string[]).includes(value ?? '') ? value as HelpTopic : null;
}

/** Comparaison sans accents ni majuscules : « Créneau » se trouve en tapant « creneau ». */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’']/g, "'").trim();
