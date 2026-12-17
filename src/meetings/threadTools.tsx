import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Field, Input, Note, SystemMessage } from '../design-system';
import { copyLink } from '../platform/deviceActions';

/**
 * Outils communs aux conversations (rencontres, garde, rendez-vous) :
 * chargement des messages plus anciens par pages, recherche dans les messages chargés (avec la possibilité
 * de charger tout l'historique pour chercher), passage d'un résultat à l'autre et copie d'un message.
 */

/** Taille d'une page de messages, au premier chargement comme pour les plus anciens. */
export const MESSAGE_PAGE = 50;
/** Garde-fou de « tout l'historique » : 40 pages, soit 2 000 messages. */
const MAX_PAGES = 40;

type Older = { id: number };
/**
 * Messages plus anciens d'une conversation. `fetchOlder(avant)` renvoie au plus une page, du plus ancien au plus récent ;
 * `add` fusionne sans doublon. `oldest` : plus ancien message affiché.
 */
export function useOlderMessages<T extends Older>(fetchOlder: (before: number) => Promise<T[]>, oldest: number | undefined, add: (items: T[]) => void) {
  const [hasOlder, setHasOlder] = useState(false);
  const [state, setState] = useState<'idle' | 'loading' | 'all' | 'error'>('idle');
  const [capped, setCapped] = useState(false);
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = async (all: boolean) => {
    if (busy.current || oldest === undefined) return;
    busy.current = true; setState(all ? 'all' : 'loading');
    let before = oldest, pages = 0, more: boolean;
    try {
      do {
        const page = await fetchOlder(before);
        if (!alive.current) return;
        add(page);
        more = page.length === MESSAGE_PAGE;
        before = page[0]?.id ?? before;
        pages++;
      } while (all && more && pages < MAX_PAGES);
      setHasOlder(more); setCapped(all && more);
      setState('idle');
      // Une seule page : le message qui était en haut reste en vue, les précédents apparaissent au-dessus.
      if (!all) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-message="${oldest}"]`)?.scrollIntoView?.({ block: 'start' }));
    } catch {
      if (alive.current) setState('error');
    } finally {
      busy.current = false;
    }
  };
  return {
    hasOlder, setHasOlder, capped, loading: state === 'loading' || state === 'all', loadingAll: state === 'all', failed: state === 'error',
    loadOlder: () => load(false), loadAll: () => load(true),
  };
}
export type OlderMessages = ReturnType<typeof useOlderMessages>;

/** En tête du fil : « Charger les messages précédents » tant qu'il en reste. */
export function OlderMessagesButton({ older }: { older: OlderMessages }) {
  if (!older.hasOlder && !older.failed) return null;
  return <>
    {older.failed ? <Alert tone="err" title="Les messages précédents n’ont pas pu être chargés."
      actions={<Button variant="out" size="sm" icon="retry" onClick={() => { void older.loadOlder(); }}>Réessayer</Button>}>Vérifie ta connexion.</Alert>
      : <SystemMessage>Des messages plus anciens existent.</SystemMessage>}
    {older.hasOlder && !older.failed ? <Button variant="quiet" size="sm" loading={older.loading && !older.loadingAll} disabled={older.loading} onClick={() => { void older.loadOlder(); }}>
      {older.loading && !older.loadingAll ? 'Chargement…' : 'Charger les messages précédents'}</Button> : null}
  </>;
}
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

/**
 * Barre de recherche du fil. `total` : messages chargés ; `partial` : l'historique plus ancien n'est pas chargé ;
 * `older` : permet de charger tout l'historique pour que la recherche porte sur toute la conversation.
 */
export function ThreadSearchBar({ search, total, partial, older }: { search: ThreadSearch; total: number; partial: boolean; older?: OlderMessages }) {
  // Entrée : résultat plus ancien ; Maj+Entrée : plus récent. Sur téléphone, la première Entrée valide la recherche.
  const confirmed = useRef('');
  if (!total) return null;
  if (!search.open) return <div className="fx-thread-tools"><Button variant="quiet" size="sm" icon="search" onClick={search.toggle}>Rechercher dans la conversation</Button></div>;
  const status = !search.needle ? `Recherche dans ${total} message${total > 1 ? 's' : ''} chargé${total > 1 ? 's' : ''}.`
    : search.matches.length ? `Résultat ${search.position} sur ${search.matches.length}.` : 'Aucun message chargé ne contient ce mot.';
  return <div className="fx-thread-tools" role="search">
    <Field label="Rechercher dans la conversation">
      <Input type="search" autoFocus value={search.query} maxLength={100} autoComplete="off" enterKeyHint="search"
        onChange={(e) => search.setQuery(e.target.value)}
        onKeyDown={(e) => {
          // Saisie en cours de composition (clavier prédictif, accents) : Entrée valide le mot, pas la recherche.
          if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            if (!search.matches.length) return;
            // Téléphone : la touche « Rechercher » du clavier valide et referme le clavier sans sauter le premier résultat.
            if (confirmed.current !== search.needle && window.matchMedia?.('(pointer: coarse)').matches) {
              confirmed.current = search.needle;
              e.currentTarget.blur();
              return;
            }
            if (e.shiftKey) search.next(); else search.previous();
          }
          if (e.key === 'Escape') { e.preventDefault(); search.toggle(); }
        }} />
    </Field>
    <div className="fx-thread-tools__nav">
      <Button variant="out" size="sm" disabled={search.matches.length < 2} onClick={search.previous}>Plus ancien</Button>
      <Button variant="out" size="sm" disabled={search.matches.length < 2} onClick={search.next}>Plus récent</Button>
      <Button variant="quiet" size="sm" onClick={search.toggle}>Fermer la recherche</Button>
    </div>
    <p role="status" className="fx-thread-tools__status">{status}</p>
    {partial && older ? <div className="fx-thread-tools__all">
      <Note>La recherche porte sur les {total} messages chargés. Les plus anciens ne sont pas encore affichés.</Note>
      <Button variant="out" size="sm" icon="search" loading={older.loadingAll} disabled={older.loading} onClick={() => { void older.loadAll(); }}>
        {older.loadingAll ? 'Chargement de l’historique…' : 'Chercher dans toute la conversation'}</Button>
    </div> : partial ? <Note>La recherche porte seulement sur les messages chargés : les plus anciens ne sont pas encore affichés.</Note> : null}
    {older?.capped ? <Note>Les {total} messages les plus récents sont chargés : la recherche ne remonte pas plus loin.</Note> : null}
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
