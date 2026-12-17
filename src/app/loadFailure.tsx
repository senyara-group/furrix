import { Component, lazy, type ComponentProps, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { Alert, Button } from '../design-system';

/**
 * Écrans chargés à la demande : un échec (réseau coupé, nouvelle version en ligne dont les anciens
 * fichiers n'existent plus) affiche un message avec « Réessayer » au lieu d'un écran blanc.
 */

/** Erreur de chargement d'un fichier de l'application (et non erreur d'affichage d'un écran). */
export function isChunkError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS|Loading chunk .* failed/i.test(text);
}

const failed = new Set<() => void>();

/**
 * Comme React.lazy, mais un chargement échoué peut être retenté : React.lazy garde sinon l'échec
 * en mémoire jusqu'au rechargement complet de la page.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- même signature générique que React.lazy
export function retryableLazy<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  const fresh = () => lazy(() => load().catch((error: unknown) => { failed.add(reset); throw error; }));
  let current = fresh();
  function reset() { current = fresh(); failed.delete(reset); }
  function Page(props: ComponentProps<T>) {
    const Current = current as unknown as ComponentType<ComponentProps<T>>;
    return <Current {...props} />;
  }
  return Page;
}

/** Prépare un nouvel essai de tous les écrans dont le chargement a échoué. */
export function resetFailedLoads() {
  for (const reset of [...failed]) reset();
}

const entryPattern = /\/assets\/index-[\w-]+\.js/;

/** Vrai si le serveur sert un autre fichier principal que celui de la page ouverte (nouvelle version en ligne). */
export async function newVersionOnline(fetcher: typeof fetch = fetch, doc: Document = document): Promise<boolean> {
  const running = [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src') ?? '').find((src) => entryPattern.test(src));
  if (!running) return false; // développement ou application mobile : pas de fichier principal versionné à comparer.
  try {
    const response = await fetcher(new URL('./', window.location.href).toString(), { cache: 'no-store' });
    if (!response.ok) return false;
    const served = (await response.text()).match(entryPattern)?.[0];
    return !!served && !running.endsWith(served);
  } catch {
    return false;
  }
}

type BoundaryProps = { children: ReactNode; checkVersion?: () => Promise<boolean>; reload?: () => void };
type BoundaryState = { error: unknown; update: boolean };

/** Remplace l'écran qui a échoué par un message et un bouton « Réessayer » ; le reste de l'application reste utilisable. */
export class PageBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null, update: false };
  private mounted = false;

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error ?? new Error('Erreur inconnue') };
  }

  componentDidMount() { this.mounted = true; }
  componentWillUnmount() { this.mounted = false; }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (!isChunkError(error)) console.error('Écran interrompu', error, info.componentStack);
    void (this.props.checkVersion ?? newVersionOnline)().then((update) => { if (update && this.mounted) this.setState({ update }); });
  }

  retry = () => {
    resetFailedLoads();
    this.setState({ error: null, update: false });
  };

  render() {
    const { error, update } = this.state;
    if (!error) return this.props.children;
    const reload = this.props.reload ?? (() => window.location.reload());
    if (update) {
      return <section className="app-page"><Alert tone="info" title="Une nouvelle version de Furrix est disponible"
        actions={<Button size="sm" icon="retry" onClick={reload}>Mettre à jour</Button>}>
        Mets à jour pour continuer : tes brouillons enregistrés sur cet appareil sont conservés.
      </Alert></section>;
    }
    const loading = isChunkError(error);
    return <section className="app-page"><Alert tone="err" title={loading ? 'Cette page n’a pas pu se charger' : 'Cette page a rencontré un problème'}
      actions={<Button variant="out" size="sm" icon="retry" onClick={this.retry}>Réessayer</Button>}>
      {loading ? 'Vérifie ta connexion internet, puis réessaie.' : 'Réessaie ; si cela recommence, recharge l’application ou signale-le depuis l’Aide.'}
    </Alert></section>;
  }
}
