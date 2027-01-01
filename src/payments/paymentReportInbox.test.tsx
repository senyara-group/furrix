import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import { PaymentReportInbox } from './PaymentReportInbox';
import * as op from './operator';
import type { PaymentReportItem } from './operator';

const client=createFakeSupabase().client;
const row=(id=1,over:Partial<PaymentReportItem>={}):PaymentReportItem=>({report_id:id,attempt_id:'attempt1',report_status:'open',payment_state:'paid',sitting_status:'confirmed',created_at:'2026-12-31T12:00:00Z',amount_cents:4000,...over});
const show=()=>render(<PaymentReportInbox client={client} dossierHref={a=>'#/compte?vue=paiements&dossier='+a}/>);
const open=()=>fireEvent.click(screen.getByRole('button',{name:'Consulter les signalements'}));
afterEach(()=>{cleanup();vi.restoreAllMocks();});

it('consultation à la demande : paiement encaissé, aucun remboursement ou décision implicite',async()=>{
 const call=vi.spyOn(op,'listPaymentReports').mockResolvedValue([row(),row(2,{attempt_id:null,payment_state:null,amount_cents:null,report_status:'reviewing'})]);
 show();expect(call).not.toHaveBeenCalled();open();
 await screen.findByText('Signalement n° 1');
 expect(screen.getByText('En cours d’examen')).toBeTruthy();
 expect(screen.getByText('Aucune tentative de paiement enregistrée')).toBeTruthy();
 expect(screen.getByRole('link',{name:'Consulter le dossier technique'}).getAttribute('href')).toBe('#/compte?vue=paiements&dossier=attempt1');
 expect(screen.queryByRole('button',{name:/rembours/i})).toBeNull();
 expect(call).toHaveBeenCalledWith(client,undefined);
});

it('pagination puis accès révoqué : efface les anciennes données',async()=>{
 const call=vi.spyOn(op,'listPaymentReports').mockResolvedValueOnce(Array.from({length:op.PAGE},(_,i)=>row(i+1))).mockResolvedValueOnce([row(51)]).mockRejectedValueOnce(new op.OperatorError('forbidden'));
 show();open();await screen.findByText('Signalement n° 50');
 fireEvent.click(screen.getByRole('button',{name:'Charger la suite des signalements'}));await screen.findByText('Signalement n° 51');
 expect(call).toHaveBeenLastCalledWith(client,50);
 fireEvent.click(screen.getByRole('button',{name:'Actualiser les signalements'}));
 await screen.findByText('Accès refusé : ce compte n’est plus autorisé.');
 expect(screen.queryByText('Signalement n° 51')).toBeNull();
 expect(screen.queryByText('Aucun signalement de paiement en cours')).toBeNull();
});

it('migration indisponible ne signifie pas liste vide',async()=>{
 vi.spyOn(op,'listPaymentReports').mockRejectedValueOnce(new op.OperatorError('unavailable')).mockResolvedValueOnce([]);
 show();open();await screen.findByText('Lecture impossible');
 expect(screen.queryByText('Aucun signalement de paiement en cours')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Actualiser les signalements'}));
 await screen.findByText('Aucun signalement de paiement en cours');
});
