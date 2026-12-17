import React, { Suspense, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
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

// Application Android/iOS : l'écran de lancement reste jusqu'au premier rendu, plus d'écran vide entre les deux.
function HideSplash() {
  useEffect(() => { if (Capacitor.isNativePlatform()) void SplashScreen.hide({ fadeOutDuration: 150 }).catch(() => {}); }, []);
  return null;
}

// Dernier filet : une erreur non rattrapée par un écran affiche un message et « Réessayer », jamais une page blanche.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HideSplash /><PageBoundary><Suspense fallback={null}><App /></Suspense></PageBoundary>
  </React.StrictMode>
);
