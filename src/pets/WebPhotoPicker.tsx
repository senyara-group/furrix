import { useEffect, useRef, useState } from 'react';
import { ActionMenu, Alert, Button, type MenuItem } from '../design-system';
import { preparePhoto, PhotoPreparationError, type PreparedPhoto } from './webPhoto';
import './webPhotoPicker.css';

/** Issue d'un envoi : `retry` garde le choix (état connu, rien d'enregistré) ; `uncertain` l'abandonne. */
export type PhotoSend = 'saved' | 'retry' | 'uncertain';
type Choice = PreparedPhoto & { url: string };

/**
 * Choix d'une photo sur le web : préparation locale, aperçu, puis confirmer, changer de fichier ou annuler.
 * Rien n'est envoyé avant la confirmation ; l'aperçu est libéré à la fermeture.
 */
export type PickerLabels = { input: string; change: string; section: string; preview: string; add: string; replace: string };
export const petLabels = (name: string): PickerLabels => ({
  input: `Photo de ${name}`, change: `Changer la photo de ${name}`, section: `Nouvelle photo de ${name}`,
  preview: `Aperçu de la nouvelle photo de ${name}`, add: 'Ajouter une photo', replace: 'Remplacer la photo',
});
export function WebPhotoPicker({ petName, labels: given, hasPhoto, busy, onConfirm, extra = [] }: {
  /** Animal : libellés « Photo de … ». Autre portrait (gardien) : `labels`. */
  petName?: string; labels?: PickerLabels; hasPhoto: boolean; busy: boolean; onConfirm: (file: File) => Promise<PhotoSend>;
  /** Autres actions sur la photo (« Retirer la photo ») : un seul bouton ouvre alors un menu. */
  extra?: MenuItem[];
}) {
  const labels = given ?? petLabels(petName ?? 'ton animal');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const version = useRef(0), current = useRef<Choice | null>(null), file = useRef<HTMLInputElement>(null);
  const replace = (next: Choice | null) => {
    if (current.current && current.current.url !== next?.url) URL.revokeObjectURL(current.current.url);
    current.current = next;
    setChoice(next);
  };
  // Fermeture de la fiche ou changement de compte : l'aperçu et le fichier sont libérés.
  useEffect(() => () => { version.current++; if (current.current) URL.revokeObjectURL(current.current.url); current.current = null; }, []);

  const pick = async (file?: File) => {
    if (!file) return;
    const mine = ++version.current;
    setPreparing(true); setError('');
    try {
      const prepared = await preparePhoto(file);
      if (mine !== version.current) return;
      replace({ ...prepared, url: URL.createObjectURL(prepared.file) });
    } catch (e) {
      // Un fichier refusé ne remplace pas un aperçu déjà choisi.
      if (mine === version.current) setError(e instanceof PhotoPreparationError ? e.message : 'Cette image n’a pas pu être lue. Choisis un autre fichier.');
    } finally {
      if (mine === version.current) setPreparing(false);
    }
  };
  const confirm = async () => {
    if (!choice || busy) return;
    const result = await onConfirm(choice.file);
    if (result !== 'retry') replace(null);
  };
  const input = (label: string, variant: 'ink' | 'out') => <label className={`pet-upload fx-btn fx-btn--${variant} fx-btn--sm`} aria-busy={preparing || undefined}>
    {preparing ? 'Préparation…' : label}
    <input aria-label={choice ? labels.change : labels.input} type="file" accept="image/jpeg,image/png,image/webp"
      disabled={busy || preparing} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void pick(file); }} />
  </label>;

  if (!choice && extra.length) return <>
    <ActionMenu label={hasPhoto ? labels.replace : labels.add} icon="image" variant="ink" size="sm" loading={preparing} disabled={busy}
      items={[{ label: 'Choisir une photo', icon: 'image', onSelect: () => file.current?.click() }, ...extra]} />
    <input ref={file} className="fx-vh" tabIndex={-1} aria-label={labels.input} type="file" accept="image/jpeg,image/png,image/webp"
      disabled={busy || preparing} onChange={(e) => { const picked = e.target.files?.[0]; e.target.value = ''; void pick(picked); }} />
    {error && <Alert tone="err" title={error} />}
  </>;
  if (!choice) return <>{input(hasPhoto ? labels.replace : labels.add, 'ink')}{error && <Alert tone="err" title={error} />}</>;
  return <section className="pet-photo-preview" aria-label={labels.section}>
    <img src={choice.url} alt={labels.preview} />
    <p className="app-small">
      Aperçu : rien n’est envoyé avant ta confirmation.
      {choice.resized ? ` Réduite à ${choice.width} × ${choice.height} px pour un envoi plus léger.` : ''}
    </p>
    {error && <Alert tone="err" title={error} />}
    <div className="pet-actions">
      <Button size="sm" loading={busy} disabled={preparing} onClick={() => { void confirm(); }}>Confirmer la photo</Button>
      {input('Changer de fichier', 'out')}
      <Button size="sm" variant="quiet" disabled={busy} onClick={() => { version.current++; setPreparing(false); setError(''); replace(null); }}>Annuler</Button>
    </div>
  </section>;
}
