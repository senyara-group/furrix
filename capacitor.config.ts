import { tokens } from './src/design-system/tokens/tokens';
import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'fr.furrix.app',
  appName: 'Furrix',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  backgroundColor: tokens.color.surface.page,
  loggingBehavior: 'none',
  plugins: {
    // Le logo reste affiché jusqu'au premier écran de l'application (main.jsx), 10 s au plus si le code ne charge pas.
    SplashScreen: { launchAutoHide: true, launchShowDuration: 10000, backgroundColor: tokens.color.surface.page, showSpinner: false },
  },
};

export default config;
