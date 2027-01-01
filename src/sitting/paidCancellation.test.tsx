import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PaidCancellationView } from './PaidCancellation';
import type { MySitting } from './types';

const id = '10000000-0000-4000-8000-000000000001';
const row = (over: Partial<MySitting> = {}): MySitting => ({ id, role: 'owner', owner_id: 'o', sitter_id: 's', other_name: 'Sam', sitter_kind: 'particulier', sitter_city: 'Lille', pet_id: 'p', pet_name: 'Pépite', pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: null, pet_photo: null, service: 'chez_gardien',
  starts_at: new Date(Date.now() + 2 * 86400000).toISOString(), ends_at: new Date(Date.now() + 3 * 86400000).toISOString(), units: 2, unit_price_cents: 2000, status: 'confirmed', message: null, cancelled_by: null, cancel_note: null, responded_at: null, paid_at: '2026-12-15T10:00:00Z',
  created_at: '2026-11-19T10:00:00Z', updated_at: '2026-11-19T10:00:00Z', report_id: null, report_status: null, report_at: null, sitter_photo: null, ...over });
afterEach(cleanup);

it('garde payée : parcours expliqué, aucune action d’annulation ou de remboursement possible', () => {
  render(<PaidCancellationView s={row()} />);
  expect(screen.getByText('L’annulation d’une garde payée n’est pas encore ouverte')).toBeTruthy();
  expect(screen.getByText('40,00 €')).toBeTruthy();
  expect(screen.getByText('selon conditions, non fixées')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Demander l’annulation (bientôt)' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: /Confirmer|Rembourser/ })).toBeNull();
  expect(screen.getByRole('link', { name: 'Contacter l’équipe Furrix' }).getAttribute('href')).toBe(`#/garde?vue=probleme&demande=${id}&motif=paiement`);
  expect(screen.getByRole('link', { name: 'Garder la réservation' }).getAttribute('href')).toBe(`#/garde?vue=suivi&demande=${id}`);
});

it('aucune règle commerciale affichée comme décidée', () => {
  render(<PaidCancellationView s={row({ role: 'sitter' })} />);
  expect(screen.getAllByText('à décider')).toHaveLength(2);
  expect(document.body.textContent).not.toMatch(/\d+ ?%|remboursement intégral|sous 48 ?h/i);
});
