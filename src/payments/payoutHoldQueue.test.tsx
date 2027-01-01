import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import type {FurrixClient} from '../services/supabaseClient';
import {PayoutHoldQueue} from './PayoutHoldQueue';
const row={attempt_id:'10000000-0000-4000-8000-000000000001',review_not_before:'2027-01-03T10:00:00Z',business_state:'held',reasons:['open_report','refund_observed'],provider_control:'unverified',release_permitted:false};
const mount=(rpc:ReturnType<typeof vi.fn>)=>render(<PayoutHoldQueue client={{rpc} as unknown as FurrixClient} dossierHref={id=>'#/compte?vue=paiements&dossier='+id}/>);
const open=()=>fireEvent.click(screen.getByRole('button',{name:'Consulter le suivi des versements'}));
afterEach(cleanup);
it('lecture sur demande, gel métier sans prétendre au contrôle du solde',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:[row],error:null});mount(rpc);
 expect(rpc).not.toHaveBeenCalled();open();await screen.findByText('Signalement ouvert ou en examen');
 expect(screen.getByText('Remboursement Stripe observé')).toBeTruthy();
 expect(screen.getByText(/Contrôle Stripe non vérifié · aucun versement autorisé/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:/Libérer|Verser|Débloquer/})).toBeNull();
 expect(rpc).toHaveBeenCalledWith('operator_sitting_payout_hold_queue',{p_limit:50});
});
it('un délai écoulé ne produit pas une autorisation de versement',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:[{...row,business_state:'window_elapsed_review',reasons:[]}],error:null});mount(rpc);
 open();await screen.findByText('Délai écoulé · contrôle requis');
 expect(screen.queryByRole('button',{name:/Libérer|Verser|Débloquer/})).toBeNull();
});
it('réponse inattendue ou permission révoquée : aucune indication de disponibilité',async()=>{
 const rpc=vi.fn().mockResolvedValueOnce({data:[{...row,release_permitted:true}],error:null}).mockResolvedValueOnce({data:null,error:{code:'42501'}});mount(rpc);
 open();await screen.findByText('Lecture impossible');
 expect(screen.queryByText('Gel métier')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Actualiser les versements'}));
 await screen.findByText('Accès réservé à l’équipe autorisée.');
});
