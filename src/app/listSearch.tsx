import { useSyncExternalStore } from 'react';
import { Button, Field, Input } from '../design-system';
import { onSessionEnd } from './sessionMemory';
import { fold } from './tools/helpLinks';

/**
 * Recherche locale dans une liste déjà chargée et affichée : rien n'est envoyé au serveur,
 * aucune conversation n'est lue. Majuscules et accents ignorés ; chaque mot tapé doit apparaître.
 */
export function matches(query: string, fields: (string | null | undefined)[]) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fold(fields.filter(Boolean).join(' '));
  return words.every((w) => text.includes(w));
}

/**
 * Recherche gardée en mémoire le temps de la session, pour un seul compte : on la retrouve au retour
 * d'un détail ; elle est effacée à la déconnexion ou au changement de compte.
 */
let saved: { owner: string; values: Record<string, string> } | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
onSessionEnd(() => { saved = null; emit(); });
export function useRememberedSearch(owner: string, list: string) {
  const value = useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => (saved?.owner === owner ? saved.values[list] ?? '' : ''),
  );
  const set = (next: string) => {
    const values = saved?.owner === owner ? saved.values : {};
    saved = { owner, values: { ...values, [list]: next } };
    emit();
  };
  return [value, set] as const;
}

/** Champ de recherche, avec effacement et nombre de résultats annoncé. */
export function ListSearch({ id, label, hint, value, onChange, found, total }: {
  id: string; label: string; hint: string; value: string; onChange: (v: string) => void;
  /** Résultats correspondants, quand une recherche est en cours. */
  found: number; total: number;
}) {
  const searching = value.trim().length > 0;
  return <div className="app-list-search">
    <Field label={label} hint={hint}>
      <Input id={id} type="search" value={value} autoComplete="off" enterKeyHint="search"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); onChange(''); } }} />
    </Field>
    {searching && <Button variant="quiet" size="sm" icon="close" onClick={() => { onChange(''); document.getElementById(id)?.focus(); }}>Effacer la recherche</Button>}
    <p className="fx-hint" role="status" aria-live="polite">
      {searching ? (found === 0 ? 'Aucune correspondance.' : `${found} sur ${total} correspond${found > 1 ? 'ent' : ''}.`) : ''}
    </p>
  </div>;
}
