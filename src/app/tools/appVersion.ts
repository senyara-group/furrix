import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export type AppPlatform = 'web' | 'android' | 'ios';
export type VersionInfo = { platform: AppPlatform; app: string | null; build: string | null; web: string; commit: string };

export const platformLabel: Record<AppPlatform, string> = { web: 'Site web', android: 'Android', ios: 'iPhone' };

export function currentPlatform(): AppPlatform {
  const p = Capacitor.getPlatform();
  return p === 'android' || p === 'ios' ? p : 'web';
}

/** Version et plateforme seulement : ni compte, ni appareil, ni navigateur détaillé. */
export async function readVersion(): Promise<VersionInfo> {
  const platform = currentPlatform();
  const base = { platform, app: null, build: null, web: __FURRIX_WEB_VERSION__, commit: __FURRIX_COMMIT__ };
  if (platform === 'web') return base;
  try { const info = await App.getInfo(); return { ...base, app: info.version || null, build: info.build || null }; }
  catch { return base; }
}

export const versionLine = (v: VersionInfo) => [
  v.app ? `Furrix ${v.app}${v.build ? ` (${v.build})` : ''}` : `Furrix ${v.web}`,
  platformLabel[v.platform],
  `web ${v.web}+${v.commit}`,
].join(' · ');
