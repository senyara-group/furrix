import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import ProductApp from './app/ProductApp';
import { AppPreview } from './app/AppShell';
import { resolveAppEntry } from './app/entry';
import { PageBoundary, retryableLazy } from './app/loadFailure';

// Connexion puis accueil Plein air par défaut, y compris sur Vercel sans sélecteur explicite.
const Unavailable = () => <p>Le service n’est pas disponible sur cet environnement. Réessaie plus tard.</p>;
// Page de diagnostic mobile : chargée seulement si elle est choisie.
const PlatformCheck = retryableLazy(() => import('./platform/PlatformCheck'));
const entry = resolveAppEntry(import.meta.env.VITE_FURRIX_APP, import.meta.env.DEV);
const App = {
  product: ProductApp,
  'platform-check': PlatformCheck,
  'home-preview': import.meta.env.DEV ? AppPreview : Unavailable,
  unavailable: Unavailable,
}[entry];

// Dernier filet : une erreur non rattrapée par un écran affiche un message et « Réessayer », jamais une page blanche.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PageBoundary><Suspense fallback={null}><App /></Suspense></PageBoundary>
  </React.StrictMode>
);
