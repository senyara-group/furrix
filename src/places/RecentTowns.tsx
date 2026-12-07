import { Button } from '../design-system';
import { clearRecentTowns, useRecentTowns, type RecentTown } from './recentTownsStore';
import './places.css';

/** Sélection rapide des communes déjà choisies dans la session, et effacement de la liste. */
export function RecentTowns({ owner, onPick, disabled }: { owner: string; onPick: (town: RecentTown) => void; disabled?: boolean }) {
  const towns = useRecentTowns(owner);
  if (!towns.length) return null;
  return <div className="fx-recent-towns" role="group" aria-label="Communes récentes">
    <span className="fx-recent-towns__title">Récentes :</span>
    {towns.map((t) => <Button key={t.label} variant="out" size="sm" disabled={disabled} onClick={() => onPick(t)}>{t.label}</Button>)}
    <Button variant="quiet" size="sm" disabled={disabled} onClick={() => clearRecentTowns(owner)}>Effacer la liste</Button>
  </div>;
}
