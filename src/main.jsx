import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import ProductApp from './app/ProductApp';
import { AppPreview } from './app/AppShell';
import { resolveAppEntry } from './app/entry';

// Connexion puis accueil Plein air par défaut, y compris sur Vercel sans sélecteur explicite.
const Unavailable = () => <p>Le service n’est pas disponible sur cet environnement. Réessaie plus tard.</p>;
// Page de diagnostic mobile : chargée seulement si elle est choisie.
const PlatformCheck = lazy(() => import('./platform/PlatformCheck'));
const entry = resolveAppEntry(import.meta.env.VITE_FURRIX_APP, import.meta.env.DEV);
const App = {
  product: ProductApp,
  'platform-check': PlatformCheck,
  'home-preview': import.meta.env.DEV ? AppPreview : Unavailable,
  unavailable: Unavailable,
}[entry];

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={null}><App /></Suspense>
  </React.StrictMode>
);
