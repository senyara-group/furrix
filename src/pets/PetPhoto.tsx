import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PawPrint } from 'lucide-react';
import type { PetRow } from '../types/database';
import type { FurrixClient } from '../services/supabaseClient';
import { Button, FurrixScope } from '../design-system';
import { downloadPrivatePetPhoto } from './privatePhotos';
import './petViewer.css';

export function PetPhoto({ client, pet }: { client: FurrixClient; pet: PetRow }) {
  const path = pet.photos?.[0];
  const [result, setResult] = useState<{ path: string; url?: string; failed?: boolean }>();
  const [large, setLarge] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!path) return;
    let active = true, url: string | undefined;
    const controller = new AbortController();
    void downloadPrivatePetPhoto(client, pet.owner_id, pet.id, path, controller.signal).then((blob) => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setResult({ path, url });
    }).catch(() => { if (active) setResult({ path, failed: true }); });
    return () => { active = false; controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [client, path, pet.owner_id, pet.id]);
  const current = result?.path === path ? result : undefined;
  if (current?.url) return <div className="pet-photo">
    {/* Même image, déjà téléchargée avec la session : agrandir ne refait aucune requête et ne propose aucun téléchargement. */}
    <button ref={opener} type="button" className="pet-photo__zoom" onClick={() => setLarge(true)} aria-label={`Agrandir la photo de ${pet.name}`}>
      <img src={current.url} alt={`Portrait de ${pet.name}`} />
    </button>
    {large && <PhotoViewer url={current.url} name={pet.name} returnFocus={opener.current} onClosed={() => setLarge(false)} />}
  </div>;
  return <div className="pet-photo"><PawPrint size={48} strokeWidth={1.3} aria-hidden /><span>{path ? current?.failed ? 'Photo indisponible' : 'Chargement de la photo…' : 'Sa petite bouille, bientôt ici'}</span></div>;
}

/**
 * Photo en grand, au-dessus de la page : bouton « Fermer » visible, Échap, clic hors de la photo,
 * et le retour du navigateur ou du téléphone ferment la photo et ramènent sur la fiche.
 */
function PhotoViewer({ url, name, returnFocus, onClosed }: { url: string; name: string; returnFocus: HTMLElement | null; onClosed: () => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const box = useRef<HTMLDivElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const done = useRef(onClosed);
  done.current = onClosed;
  const ours = useRef(false);
  const entry = useRef<string>();
  if (!entry.current) entry.current = crypto.randomUUID();
  const generation = useRef(0), closing = useRef(false);
  useEffect(() => {
    const active = ++generation.current;
    const token = entry.current!;
    const address = window.location.href;
    // Une entrée d'historique propre à la photo : « Retour » la ferme au lieu de quitter Mes animaux.
    // StrictMode réinstalle l'effet : réutiliser cette même entrée, pas en ajouter une seconde.
    if (window.history.state?.furrixPhotoId !== token)
      window.history.pushState({ ...(window.history.state ?? {}), furrixPhoto: true, furrixPhotoId: token }, '', address);
    ours.current = true;
    const onPop = () => { ours.current = false; closing.current = true; done.current(); };
    window.addEventListener('popstate', onPop);
    const layer = box.current?.closest('.pet-viewer');
    const siblings = Array.from(document.body.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el !== layer && !el.contains(layer ?? null));
    const inert = siblings.map((el) => el.inert);
    siblings.forEach((el) => { el.inert = true; });
    closeButton.current?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      else if (event.key === 'Tab') { event.preventDefault(); closeButton.current?.focus(); }
    };
    document.addEventListener('keydown', keys);
    return () => {
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('keydown', keys);
      siblings.forEach((el, i) => { el.inert = inert[i] ?? false; });
      // Attendre un éventuel remontage de StrictMode avant de retirer l'entrée d'un écran réellement quitté.
      queueMicrotask(() => {
        // eslint-disable-next-line react-hooks/exhaustive-deps -- monté une seule fois ; le compteur de génération est lu au démontage exprès
        if (generation.current !== active) return;
        if (ours.current && !closing.current && window.history.state?.furrixPhotoId === token && window.location.href === address) {
          ours.current = false;
          window.history.back();
        }
        if (returnFocus?.isConnected) returnFocus.focus();
      });
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- monté une seule fois ; le compteur de génération est lu au démontage exprès
  }, []);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (ours.current && window.history.state?.furrixPhotoId === entry.current) window.history.back(); // le retour d'historique ferme la photo
    else done.current();
  };
  return createPortal(<FurrixScope className="pet-viewer">
    <div className="pet-viewer__backdrop" onClick={close} />
    <div ref={box} className="pet-viewer__box" role="dialog" aria-modal="true" aria-label={`Photo de ${name}`}>
      <Button ref={closeButton} variant="out" size="sm" icon="close" className="pet-viewer__close" onClick={close}>Fermer</Button>
      {state === 'loading' && <p className="pet-viewer__state" role="status">Chargement de la photo…</p>}
      {state === 'failed'
        ? <p className="pet-viewer__state" role="status">Photo indisponible pour le moment.</p>
        : <img src={url} decoding="async" alt={`Portrait de ${name}`} hidden={state !== 'ready'} onLoad={() => setState('ready')} onError={() => setState('failed')}
          />}
    </div>
  </FurrixScope>, document.body);
}
