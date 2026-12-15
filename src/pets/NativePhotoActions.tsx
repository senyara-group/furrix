import { useEffect, useRef, useState } from 'react';
import { ActionMenu, Alert, type MenuItem } from '../design-system';
import { pickNativePetPhoto } from '../platform/nativePhoto';
import { toDataError } from '../services/errors';

/**
 * Application mobile : un seul bouton « Ajouter une photo » qui propose l'appareil photo ou la galerie
 * (et, si fourni, une action de plus comme « Retirer la photo »).
 * Le sélecteur natif ne téléverse rien si la fiche a été quittée entre-temps.
 */
export function NativePhotoActions({ busy, onPhoto, hasPhoto = false, label, extra = [] }: {
  busy: boolean; onPhoto: (photo: File) => Promise<unknown>; hasPhoto?: boolean;
  /** Libellé du bouton ; « Ajouter une photo » ou « Changer la photo » par défaut. */
  label?: string; extra?: MenuItem[];
}) {
  const [selecting, setSelecting] = useState(false), [error, setError] = useState('');
  const alive = useRef(true), running = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const choose = async (source: 'gallery' | 'camera') => {
    if (running.current || busy) return;
    running.current = true; setSelecting(true); setError('');
    try {
      const file = await pickNativePetPhoto(source);
      if (file && alive.current) await onPhoto(file);
    } catch (cause) { if (alive.current) setError(toDataError(cause).message); }
    finally { running.current = false; if (alive.current) setSelecting(false); }
  };
  const title = label ?? (hasPhoto ? 'Changer la photo' : 'Ajouter une photo');
  return <>
    <ActionMenu label={title} icon="camera" variant="ink" size="sm" loading={selecting || busy} items={[
      { label: 'Prendre une photo', icon: 'camera', onSelect: () => { void choose('camera'); } },
      { label: 'Choisir dans la galerie', icon: 'image', onSelect: () => { void choose('gallery'); } },
      ...extra,
    ]} />
    {error && <Alert tone="err" title={error} />}
  </>;
}
