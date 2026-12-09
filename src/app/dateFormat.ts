// Formats d'heure partagés par les conversations (garde, services) : heure locale de l'appareil.
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', o);
/** « lun. 10 nov., 18:42 » */
export const stamp = (iso: string) => fmt({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
/** « 18:42 » */
export const clock = (iso: string) => fmt({ hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
