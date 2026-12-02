import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { FurrixClient } from '../services/supabaseClient';
import { createFakeSupabase } from '../test/fakeSupabase';
import { coordinateSittingCancellation, SittingCancellationError, type CancellationProblem } from './cancellations';
import { SittingView } from './Sitting';
import * as service from './service';
import type { MySitting } from './types';
const id='10000000-0000-4000-8000-000000000001';
const sitting=(over:Partial<MySitting>={}):MySitting=>({id,role:'owner',owner_id:'owner',sitter_id:'sitter',other_name:'Sam',sitter_kind:'particulier',sitter_city:'Lille',pet_id:'pet',pet_name:'Pépite',pet_species:'chien',pet_breed:null,pet_age:null,pet_weight:null,pet_photo:null,service:'chez_gardien',
 starts_at:new Date(Date.now()+2*86400000).toISOString(),ends_at:new Date(Date.now()+3*86400000).toISOString(),units:1,unit_price_cents:2000,status:'accepted',message:null,cancelled_by:null,cancel_note:null,responded_at:null,paid_at:null,created_at:'2026-11-19T10:00:00Z',updated_at:'2026-11-19T10:00:00Z',report_id:null,report_status:null,report_at:null,sitter_photo:null,...over});
const http=(status:number,body?:object)=>({name:'FunctionsHttpError',context:new Response(body?JSON.stringify(body):'Unknown',{status})});
function fake(first={data:null as unknown,error:{code:'P7101',message:'message variable'} as unknown},canonical={data:[sitting({status:'withdrawn'})] as unknown,error:null as unknown}){
 const rpc=vi.fn(async(name:string,_args?:unknown)=>name==='update_sitting_request'?first:canonical);
 const invoke=vi.fn(async(_name:string,_options:unknown)=>({data:{status:'done'} as unknown,error:null as unknown}));
 return {client:{rpc,functions:{invoke}} as unknown as FurrixClient,rpc,invoke};
}
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('sans tentative : le retrait simple ne contacte aucun serveur de paiement',async()=>{
 const row=sitting({status:'withdrawn'}),f=fake({data:row,error:null});
 expect(await service.updateSittingRequest(f.client,id,'withdraw')).toEqual(row);expect(f.invoke).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledTimes(1);
});
it('seul P7101 déclenche le relais, sans montant ni identité, puis le suivi est relu',async()=>{
 const f=fake();expect((await service.updateSittingRequest(f.client,id,'withdraw')).status).toBe('withdrawn');
 expect(f.invoke).toHaveBeenCalledWith('sitting-checkout-cancellation',{body:{request_id:id,action:'withdraw'}});
 expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['update_sitting_request','list_my_sittings']);
 expect(f.rpc.mock.calls[1]?.[1]).toEqual({p_id:id});
});
it.each(['55000','42501','P0001'])('les autres erreurs SQL %s ne déclenchent pas un autre traitement',async code=>{
 const f=fake({data:null,error:{code,message:'Paiement à rapprocher avant modification de la garde'}});
 await expect(service.updateSittingRequest(f.client,id,'withdraw')).rejects.toThrow();expect(f.invoke).not.toHaveBeenCalled();
});
it.each(['accept','cancel'] as const)('aucun relais non payé pour l’action %s',async action=>{
 const f=fake();await expect(service.updateSittingRequest(f.client,id,action)).rejects.toThrow();expect(f.invoke).not.toHaveBeenCalled();
});
it('un refus coordonné relit son statut réel',async()=>{
 const f=fake(undefined,{data:[sitting({role:'sitter',status:'declined'})],error:null});
 expect((await service.updateSittingRequest(f.client,id,'decline')).status).toBe('declined');
 expect(f.invoke).toHaveBeenCalledWith('sitting-checkout-cancellation',{body:{request_id:id,action:'decline'}});
});
it.each([{data:[sitting()],error:null},{data:[],error:null},{data:null,error:{code:'network'}}])('une réponse done ne remplace pas la vérification du suivi',async canonical=>{
 const f=fake(undefined,canonical);await expect(service.updateSittingRequest(f.client,id,'withdraw')).rejects.toMatchObject({problem:'unconfirmed'});
});
it.each(['review','busy','retry_required','request_unavailable','forbidden','unauthorized','unavailable'] as const)('refus serveur %s conservé sans erreur brute ni faux succès',async problem=>{
 const f=fake();f.invoke.mockResolvedValue({data:null,error:http(problem==='unauthorized'?401:409,{status:problem,message:'secret privé'})});
 await expect(service.updateSittingRequest(f.client,id,'withdraw')).rejects.toMatchObject({problem});expect(f.rpc).toHaveBeenCalledTimes(1);
});
it('un serveur absent ou une passerelle non JSON ne bloque pas silencieusement',async()=>{
 const f=fake();f.invoke.mockResolvedValue({data:null,error:http(404)});await expect(coordinateSittingCancellation(f.client,id,'withdraw')).rejects.toMatchObject({problem:'unavailable'});
});
it('coupure réseau : aucune réussite supposée',async()=>{
 const f=fake();f.invoke.mockRejectedValue(Error('private detail'));await expect(coordinateSittingCancellation(f.client,id,'withdraw')).rejects.toMatchObject({problem:'network'});
});
it('une réponse inattendue ne ferme pas la demande',async()=>{
 const f=fake();f.invoke.mockResolvedValue({data:{status:'expired'},error:null});await expect(coordinateSittingCancellation(f.client,id,'withdraw')).rejects.toMatchObject({problem:'unavailable'});
});
it('aucun stockage de réponse ni ouverture de lien pendant le retrait',async()=>{
 const f=fake(),open=vi.spyOn(window,'open').mockImplementation(()=>null),before=localStorage.length;
 f.invoke.mockResolvedValue({data:{status:'done',url:'https://other.test'},error:null});await coordinateSittingCancellation(f.client,id,'withdraw');
 expect(localStorage.length).toBe(before);expect(open).not.toHaveBeenCalled();
});
it('la confirmation gardien n’affirme pas qu’aucun paiement n’a été engagé',()=>{
 render(<SittingView client={createFakeSupabase().client} s={sitting({role:'sitter'})} onChange={vi.fn()}/>);
 fireEvent.click(screen.getByRole('button',{name:'Je ne peux plus garder'}));expect(screen.queryByText(/Rien n’a été payé/)).toBeNull();
 expect(screen.getByText(/Nous vérifions la situation de la demande/)).toBeTruthy();
});
it('vérification manuelle : aucun faux retrait ni bouton permettant d’annuler l’intention',async()=>{
 vi.spyOn(service,'updateSittingRequest').mockRejectedValue(new SittingCancellationError('review'));
 const change=vi.fn();render(<SittingView client={createFakeSupabase().client} s={sitting()} onChange={change}/>);
 fireEvent.click(screen.getByRole('button',{name:'Ne pas donner suite'}));fireEvent.click(screen.getByRole('button',{name:'Oui, ne pas donner suite'}));
 expect(await screen.findByText('Vérification nécessaire')).toBeTruthy();expect(change).not.toHaveBeenCalled();
 expect(screen.queryByRole('button',{name:'Garder la demande'})).toBeNull();expect(screen.queryByRole('button',{name:'Réessayer le retrait'})).toBeNull();
 expect(screen.queryByText(/Rien ne peut être payé/)).toBeNull();
});
it.each(['busy','network','unavailable','retry_required'] as CancellationProblem[])('état %s visible et actualisation en lecture seule',async problem=>{
 const update=vi.spyOn(service,'updateSittingRequest').mockRejectedValue(new SittingCancellationError(problem));
 const read=vi.spyOn(service,'listMySittings').mockResolvedValue([sitting({status:'withdrawn'})]),change=vi.fn();
 render(<SittingView client={createFakeSupabase().client} s={sitting()} onChange={change}/>);
 fireEvent.click(screen.getByRole('button',{name:'Ne pas donner suite'}));fireEvent.click(screen.getByRole('button',{name:'Oui, ne pas donner suite'}));
 const refresh=await screen.findByRole('button',{name:'Actualiser le suivi'});fireEvent.click(refresh);
 await waitFor(()=>expect(change).toHaveBeenCalledWith(expect.objectContaining({status:'withdrawn'})));
 expect(update).toHaveBeenCalledTimes(1);expect(read).toHaveBeenCalledWith(expect.anything(),id);
});
it('un double clic n’envoie qu’une action et rien n’est affiché comme terminé avant sa réponse',async()=>{
 let resolve!:(row:MySitting)=>void;const update=vi.spyOn(service,'updateSittingRequest').mockImplementation(()=>new Promise<MySitting>(r=>{resolve=r;}));const change=vi.fn();
 render(<SittingView client={createFakeSupabase().client} s={sitting()} onChange={change}/>);
 fireEvent.click(screen.getByRole('button',{name:'Ne pas donner suite'}));const button=screen.getByRole('button',{name:'Oui, ne pas donner suite'});fireEvent.click(button);fireEvent.click(button);
 expect(update).toHaveBeenCalledTimes(1);expect(change).not.toHaveBeenCalled();resolve(sitting({status:'withdrawn'}));
 await waitFor(()=>expect(change).toHaveBeenCalledTimes(1));
});
it.each(['pending','review'] as const)('le suivi %s persiste dès le chargement du profil',status=>{
 render(<SittingView client={createFakeSupabase().client} s={sitting({cancellation_status:status,cancellation_action:'withdraw'})} onChange={vi.fn()}/>);
 expect(screen.getByRole('heading',{name:'Suivi de la demande'})).toBeTruthy();
 expect(screen.getByText(status==='review'?'Vérification nécessaire':'Traitement déjà en cours')).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Ne pas donner suite'})).toBeNull();
});
it('le gardien ne peut pas relancer le retrait demandé par le propriétaire',()=>{
 render(<SittingView client={createFakeSupabase().client} s={sitting({role:'sitter',cancellation_status:'pending',cancellation_action:'withdraw'})} onChange={vi.fn()}/>);
 expect(screen.getByRole('button',{name:'Actualiser le suivi'})).toBeTruthy();
 expect(screen.queryByRole('button',{name:/Réessayer le/})).toBeNull();
});

it('la clôture administrative reste une demande retirée, sans paiement à reprendre',()=>{
 render(<SittingView client={createFakeSupabase().client} s={sitting({status:'withdrawn',cancellation_status:'creation_rejected',cancellation_action:'withdraw'})} onChange={vi.fn()}/>);
 expect(screen.queryByText('Vérification nécessaire')).toBeNull();
 expect(screen.queryByRole('button',{name:'Ne pas donner suite'})).toBeNull();
 expect(screen.queryByRole('button',{name:/Payer|Reprendre le paiement/})).toBeNull();
});
