import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Field, Input, Note } from '../design-system';
import { copyLink } from '../platform/deviceActions';

/**
 * Outils communs aux conversations (rencontres, garde, rendez-vous) :
 * recherche dans les messages **déjà chargés**, passage d'un résultat à l'autre, copie d'un message,
 * et mention claire quand l'historique n'est pas complet. Rien n'est envoyé au serveur.
 */
type Searchable = { id: number | string; text: string };

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function useThreadSearch(messages: Searchable[]) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const needle = fold(query.trim());
  const matches = useMemo(() => needle ? messages.filter((m) => fold(m.text).includes(needle)).map((m) => String(m.id)) : [], [messages, needle]);
  // Nouveau mot : on part du résultat le plus récent. Nouveaux messages : on garde le résultat affiché.
  useEffect(() => { setIndex(Math.max(0, matches.length - 1)); }, [needle]); // eslint-disable-line react-hooks/exhaustive-deps
  const safe = matches.length ? Math.min(index, matches.length - 1) : 0;
  const current = matches[safe] ?? null;
  useEffect(() => {
    // Identifiants de messages numériques : pas de caractère à échapper dans le sélecteur.
    if (!current || !/^[\w-]+$/.test(current)) return;
    document.querySelector<HTMLElement>(`[data-message="${current}"]`)?.scrollIntoView?.({ block: 'center' });
  }, [current]);
  const set = new Set(matches);
  return {
    open, query, needle, matches, current, position: matches.length ? safe + 1 : 0,
    toggle: () => { setOpen((o) => !o); setQuery(''); },
    setQuery,
    previous: () => setIndex((i) => (Math.min(i, matches.length - 1) - 1 + matches.length) % matches.length),
    next: () => setIndex((i) => (Math.min(i, matches.length - 1) + 1) % matches.length),
    found: (id: number | string): 'match' | 'current' | undefined => !needle ? undefined : String(id) === current ? 'current' : set.has(String(id)) ? 'match' : undefined,
  };
}
export type ThreadSearch = ReturnType<typeof useThreadSearch>;

/** Texte d'un message avec les passages trouvés marqués. */
export function Highlight({ text, needle }: { text: string; needle: string }) {
  if (!needle) return <>{text}</>;
  const folded = fold(text);
  // La normalisation garde la longueur pour le français courant (une lettre + un accent combinant retiré).
  if (folded.length !== text.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let from = 0, at = folded.indexOf(needle);
  while (at >= 0) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at}>{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length; at = folded.indexOf(needle, from);
  }
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}

/** Barre de recherche du fil. `total` : messages chargés ; `partial` : l'historique plus ancien n'est pas chargé. */
export function ThreadSearchBar({ search, total, partial }: { search: ThreadSearch; total: number; partial: boolean }) {
  if (!total) return null;
  if (!search.open) return <div className="fx-thread-tools"><Button variant="quiet" size="sm" icon="search" onClick={search.toggle}>Rechercher dans la conversation</Button></div>;
  const status = !search.needle ? `Recherche dans ${total} message${total > 1 ? 's' : ''} chargé${total > 1 ? 's' : ''}.`
    : search.matches.length ? `Résultat ${search.position} sur ${search.matches.length}.` : 'Aucun message chargé ne contient ce mot.';
  return <div className="fx-thread-tools" role="search">
    <Field label="Rechercher dans la conversation">
      <Input type="search" autoFocus value={search.query} maxLength={100} autoComplete="off" enterKeyHint="search"
        onChange={(e) => search.setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); if (search.matches.length) { if (e.shiftKey) search.next(); else search.previous(); } }
          if (e.key === 'Escape') { e.preventDefault(); search.toggle(); }
        }} />
    </Field>
    <div className="fx-thread-tools__nav">
      <Button variant="out" size="sm" disabled={search.matches.length < 2} onClick={search.previous}>Plus ancien</Button>
      <Button variant="out" size="sm" disabled={search.matches.length < 2} onClick={search.next}>Plus récent</Button>
      <Button variant="quiet" size="sm" onClick={search.toggle}>Fermer la recherche</Button>
    </div>
    <p role="status" className="fx-thread-tools__status">{status}</p>
    {partial ? <Note>La recherche porte seulement sur les messages chargés : les plus anciens ne sont pas encore affichés.</Note> : null}
  </div>;
}

/** Bouton « Copier » d'un message, avec confirmation discrète. */
export function CopyMessage({ text }: { text: string }) {
  const [state, setState] = useState<'' | 'ok' | 'fail'>('');
  useEffect(() => { if (!state) return; const t = window.setTimeout(() => setState(''), 2500); return () => window.clearTimeout(t); }, [state]);
  return <button type="button" onClick={() => { copyLink(text).then(() => setState('ok'), () => setState('fail')); }}
    aria-label={state === 'ok' ? 'Message copié' : state === 'fail' ? 'Copie indisponible' : 'Copier le message'}>
    {state === 'ok' ? 'Copié' : state === 'fail' ? 'Copie indisponible' : 'Copier'}
  </button>;
}

/** Historique incomplet : dit clairement que les messages plus anciens ne sont pas affichés. */
export function PartialHistory({ shown, action }: { shown: number; action?: ReactNode }) {
  return <Note>Seuls les {shown} messages les plus récents sont affichés. {action ? null : 'Les plus anciens ne sont pas encore consultables ici.'}{action}</Note>;
}
