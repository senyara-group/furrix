import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import { PostPaymentHistory } from './PostPaymentHistory';
const row={attempt_id:'attempt1',kind:'refund',event_type:'refund.created',current_status:'pending',amount_cents:4000,event_created_at:'2027-01-01T04:00:00Z',observed_at:'2027-01-01T04:30:00Z',dispute_due_at:null};
const open=()=>fireEvent.click(screen.getByRole('button',{name:'Consulter l’historique Stripe'}));
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('historique général : chargement à la demande, lien technique, pas de décision de remboursement',async()=>{
 const f=createFakeSupabase();f.raw.rpc.mockResolvedValue({data:[row,{...row,kind:'dispute',event_type:'charge.dispute.created',current_status:'needs_response',attempt_id:'attempt2',dispute_due_at:'2027-01-02T10:00:00Z'}],error:null});
 render(<PostPaymentHistory client={f.client} dossierHref={a=>'#/compte?vue=paiements&dossier='+a}/>);
 expect(f.raw.rpc).not.toHaveBeenCalled();open();await screen.findByText('Création du remboursement');
 expect(f.raw.rpc).toHaveBeenCalledWith('operator_sitting_post_payment_history',{p_limit:50});
 expect(screen.getByText(/État relu : En attente/)).toBeTruthy();expect(screen.getByText(/Échéance lors de cette observation/)).toBeTruthy();
 expect(screen.getAllByRole('link',{name:'Consulter le dossier technique'})[1]?.getAttribute('href')).toBe('#/compte?vue=paiements&dossier=attempt2');
 expect(screen.queryByRole('button',{name:/rembourser/i})).toBeNull();
});
it('dossier ciblé, histoire partielle et révocation : retire les anciennes observations',async()=>{
 const f=createFakeSupabase();f.raw.rpc.mockResolvedValueOnce({data:Array.from({length:51},()=>row),error:null}).mockResolvedValueOnce({data:null,error:{code:'42501'}});
 render(<PostPaymentHistory client={f.client} attempt="attempt1"/>);open();await screen.findByText(/Historique partiel/);
 expect(f.raw.rpc).toHaveBeenCalledWith('operator_sitting_post_payment_history',{p_attempt:'attempt1',p_limit:50});
 expect(screen.getAllByText('Création du remboursement')).toHaveLength(50);
 fireEvent.click(screen.getByRole('button',{name:'Actualiser l’historique Stripe'}));
 await screen.findByText('Accès refusé : ce compte n’est plus autorisé.');
 expect(screen.queryByText('Création du remboursement')).toBeNull();
});
it('migration absente : ne présente pas un historique vide',async()=>{
 const f=createFakeSupabase();f.raw.rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202'}}).mockResolvedValueOnce({data:[],error:null});
 render(<PostPaymentHistory client={f.client} attempt="attempt1"/>);open();await screen.findByText('Historique Stripe indisponible.');
 expect(screen.queryByText('Aucune observation enregistrée')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Actualiser l’historique Stripe'}));
 await screen.findByText('Aucune observation enregistrée');
 expect(screen.getByText(/ne confirme pas l’absence/)).toBeTruthy();
});
