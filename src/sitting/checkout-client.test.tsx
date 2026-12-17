import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { FurrixClient } from '../services/supabaseClient';
import { createFakeSupabase } from '../test/fakeSupabase';
import { CheckoutPanel } from './CheckoutPanel';
import * as checkout from './checkout';
import * as service from './service';
import { openSecureBrowser } from '../platform/secureBrowser';
import type { MySitting } from './types';
vi.mock('../platform/secureBrowser',()=>({openSecureBrowser:vi.fn(async()=>()=>{})}));
const id='10000000-0000-4000-8000-000000000001';
const row=(over:Partial<MySitting>={}):MySitting=>({id,role:'owner',owner_id:'owner',sitter_id:'sitter',other_name:'Sam',sitter_kind:'particulier',sitter_city:'Lille',pet_id:'pet',pet_name:'Pépite',pet_species:'chien',pet_breed:null,pet_age:null,pet_weight:null,pet_photo:null,service:'chez_gardien',
 starts_at:new Date(Date.now()+2*86400000).toISOString(),ends_at:new Date(Date.now()+3*86400000).toISOString(),units:1,unit_price_cents:2000,status:'accepted',message:null,cancelled_by:null,cancel_note:null,responded_at:null,paid_at:null,created_at:'2026-11-19T10:00:00Z',updated_at:'2026-11-19T10:00:00Z',report_id:null,report_status:null,report_at:null,sitter_photo:null,...over});
const link='https://checkout.stripe.com/c/pay/cs_test_fictif#fictif';
const fake=(data:unknown={status:'checkout_ready',url:link},error:unknown=null)=>{
 const invoke=vi.fn(async()=>({data,error}));return {invoke,client:{functions:{invoke}} as unknown as FurrixClient};
};
afterEach(()=>{cleanup();sessionStorage.clear();vi.restoreAllMocks();vi.mocked(openSecureBrowser).mockReset();vi.mocked(openSecureBrowser).mockResolvedValue(()=>{});});
it.each([[undefined,undefined],['true','https://other.supabase.co'],['false','https://jemikzqgbpaivlujnfgl.supabase.co'],['TRUE','https://jemikzqgbpaivlujnfgl.supabase.co']])('affichage de recette fermé pour %j / %j',(flag,url)=>{
 expect(checkout.checkoutTestUiEnabled(flag,url)).toBe(false);
});
it('affichage ouvert seulement par un choix explicite sur DEV',()=>{expect(checkout.checkoutTestUiEnabled('true','https://jemikzqgbpaivlujnfgl.supabase.co')).toBe(true);});
it('le client transmet seulement la demande, sans montant, commission, délai ou compte Stripe',async()=>{
 const f=fake();expect(await checkout.prepareSittingCheckout(f.client,id)).toBe(link);expect(f.invoke).toHaveBeenCalledWith('sitting-checkout',{body:{request_id:id}});
});
it.each(['https://evil.test/pay','http://checkout.stripe.com/pay','https://checkout.stripe.com.evil.test/pay','https://user:pass@checkout.stripe.com/pay','https://checkout.stripe.com:444/pay','javascript:alert(1)'])('lien non autorisé refusé : %s',async url=>{
 await expect(checkout.prepareSittingCheckout(fake({status:'checkout_ready',url}).client,id)).rejects.toMatchObject({problem:'invalid_link'});
});
it.each(['busy','forbidden','unauthorized','onboarding_required','request_unavailable','reconciliation_required','unavailable'] as const)('statut serveur %s sans texte privé',async status=>{
 const f=fake(null,{name:'FunctionsHttpError',context:new Response(JSON.stringify({status,message:'détail privé'}),{status:409})});
 await expect(checkout.prepareSittingCheckout(f.client,id)).rejects.toMatchObject({problem:status});
});
it.each([401,403,404])('passerelle non JSON %s : erreur contrôlée',async status=>{
 const f=fake(null,{name:'FunctionsHttpError',context:new Response('private',{status})});await expect(checkout.prepareSittingCheckout(f.client,id)).rejects.toMatchObject({problem:status===401?'unauthorized':status===403?'forbidden':'unavailable'});
});
it('coupure réseau : pas de lien supposé ni succès',async()=>{
 const f=fake();f.invoke.mockRejectedValue(Error('secret privé'));await expect(checkout.prepareSittingCheckout(f.client,id)).rejects.toMatchObject({problem:'network'});
});
it.each([{status:'paid',url:link},{status:'checkout_ready'},{status:'checkout_ready',url:5}])('réponse inattendue sans ouverture : %j',async data=>{
 await expect(checkout.prepareSittingCheckout(fake(data).client,id)).rejects.toMatchObject({problem:'unavailable'});
});
it('aucun paiement au montage, recette clairement identifiée, y compris sous StrictMode',()=>{
 const prepare=vi.spyOn(checkout,'prepareSittingCheckout');render(<StrictMode><CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={vi.fn()}/></StrictMode>);
 expect(screen.getByText('Recette Stripe : aucun argent réel')).toBeTruthy();expect(prepare).not.toHaveBeenCalled();expect(openSecureBrowser).not.toHaveBeenCalled();
});
it('clic explicite : ouverture hors WebView, sans stockage du lien ni confirmation locale',async()=>{
 vi.spyOn(checkout,'prepareSittingCheckout').mockResolvedValue(link);const change=vi.fn(),before=JSON.stringify({...localStorage}),beforeSession=JSON.stringify({...sessionStorage});
 render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={change}/>);fireEvent.click(screen.getByRole('button',{name:'Ouvrir Stripe en mode test'}));
 await waitFor(()=>expect(openSecureBrowser).toHaveBeenCalledWith(link,expect.any(Function)));expect(change).not.toHaveBeenCalled();
 expect(JSON.stringify({...localStorage})).toBe(before);expect(beforeSession).toBe('{}');
 // Seul repère de retour : l'identifiant de la demande et l'heure, jamais le lien Stripe.
 expect(Object.keys(sessionStorage)).toEqual(['furrix:checkout-return']);const mark=JSON.parse(sessionStorage.getItem('furrix:checkout-return')!);expect(Object.keys(mark).sort()).toEqual(['at','id']);expect(mark.id).toBe(id);expect(JSON.stringify(mark)).not.toContain('stripe');
});
it('double clic : une seule préparation',async()=>{
 let resolve!:(url:string)=>void;const prepare=vi.spyOn(checkout,'prepareSittingCheckout').mockImplementation(()=>new Promise<string>(r=>{resolve=r;}));
 render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={vi.fn()}/>);const button=screen.getByRole('button',{name:'Ouvrir Stripe en mode test'});fireEvent.click(button);fireEvent.click(button);
 expect(prepare).toHaveBeenCalledTimes(1);resolve(link);await waitFor(()=>expect(openSecureBrowser).toHaveBeenCalledTimes(1));
});
it('réponse arrivée après démontage : aucun navigateur ouvert',async()=>{
 let resolve!:(url:string)=>void;vi.spyOn(checkout,'prepareSittingCheckout').mockImplementation(()=>new Promise<string>(r=>{resolve=r;}));
 const view=render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={vi.fn()}/>);fireEvent.click(screen.getByRole('button',{name:'Ouvrir Stripe en mode test'}));view.unmount();resolve(link);
 await Promise.resolve();await Promise.resolve();expect(openSecureBrowser).not.toHaveBeenCalled();
});
it.each(['accepted','confirmed'] as const)('fermeture du navigateur : seule la base fournit le statut %s',async status=>{
 vi.spyOn(checkout,'prepareSittingCheckout').mockResolvedValue(link);let close!:()=>void;const detach=vi.fn();vi.mocked(openSecureBrowser).mockImplementation(async(_url,callback)=>{close=callback;return detach;});
 const read=vi.spyOn(service,'listMySittings').mockResolvedValue([row({status,paid_at:status==='confirmed'?'2026-12-01T10:00:00Z':null})]);const change=vi.fn();
 const view=render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={change}/>);fireEvent.click(screen.getByRole('button',{name:'Ouvrir Stripe en mode test'}));await waitFor(()=>expect(openSecureBrowser).toHaveBeenCalled());
 close();await waitFor(()=>expect(change).toHaveBeenCalledWith(expect.objectContaining({status})));expect(read).toHaveBeenCalledWith(expect.anything(),id);view.unmount();expect(detach).toHaveBeenCalledTimes(1);
});
it('fermeture immédiate pendant l’ouverture : la relecture n’est pas perdue',async()=>{
 vi.spyOn(checkout,'prepareSittingCheckout').mockResolvedValue(link);vi.mocked(openSecureBrowser).mockImplementation(async(_url,close)=>{close();return()=>{};});
 const change=vi.fn();vi.spyOn(service,'listMySittings').mockResolvedValue([row()]);render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={change}/>);
 fireEvent.click(screen.getByRole('button',{name:'Ouvrir Stripe en mode test'}));await waitFor(()=>expect(change).toHaveBeenCalledTimes(1));
});
it('un paiement à rapprocher n’offre pas de relance et actualiser ne prépare rien',async()=>{
 const prepare=vi.spyOn(checkout,'prepareSittingCheckout').mockRejectedValue(new checkout.SittingCheckoutError('reconciliation_required'));
 const read=vi.spyOn(service,'listMySittings').mockResolvedValue([row()]);render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={vi.fn()}/>);
 fireEvent.click(screen.getByRole('button',{name:'Ouvrir Stripe en mode test'}));await screen.findByText('Vérification du paiement nécessaire');
 expect((screen.getByRole('button',{name:'Réessayer la préparation'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:'Actualiser le suivi du paiement'}));await waitFor(()=>expect(read).toHaveBeenCalledTimes(1));expect(prepare).toHaveBeenCalledTimes(1);
});
it.each([{role:'sitter'},{status:'confirmed'},{paid_at:'2026-12-01T10:00:00Z'},{cancellation_status:'pending'},{cancellation_status:'review'},{starts_at:'2020-01-01T10:00:00Z'}] as Partial<MySitting>[])('demande non payable sans préparation : %j',over=>{
 const prepare=vi.spyOn(checkout,'prepareSittingCheckout');render(<CheckoutPanel client={createFakeSupabase().client} s={row(over)} onChange={vi.fn()}/>);
 expect((screen.getByRole('button',{name:'Ouvrir Stripe en mode test'}) as HTMLButtonElement).disabled).toBe(true);expect(prepare).not.toHaveBeenCalled();
});
it('échec du navigateur distingué et aucun état payé supposé',async()=>{
 vi.spyOn(checkout,'prepareSittingCheckout').mockResolvedValue(link);vi.mocked(openSecureBrowser).mockRejectedValue(Error('private'));const change=vi.fn();
 render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={change}/>);fireEvent.click(screen.getByRole('button',{name:'Ouvrir Stripe en mode test'}));
 expect(await screen.findByText('La page Stripe n’a pas pu s’ouvrir')).toBeTruthy();expect(change).not.toHaveBeenCalled();
});
it('suivi illisible : ne pas inventer de confirmation',async()=>{
 vi.spyOn(service,'listMySittings').mockResolvedValue([]);const change=vi.fn();render(<CheckoutPanel client={createFakeSupabase().client} s={row()} onChange={change}/>);
 fireEvent.click(screen.getByRole('button',{name:'Actualiser le suivi du paiement'}));expect(await screen.findByText('Le suivi n’a pas pu être actualisé')).toBeTruthy();expect(change).not.toHaveBeenCalled();
});

it('parcours complet : le suivi passe à confirmé uniquement après sa relecture en base',async()=>{
 vi.stubEnv('VITE_SITTING_TEST_CHECKOUT','true');vi.stubEnv('VITE_SUPABASE_URL','https://jemikzqgbpaivlujnfgl.supabase.co');
 vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 vi.spyOn(service,'listMySittings').mockResolvedValueOnce([row()]).mockResolvedValue([row({status:'confirmed',paid_at:new Date().toISOString()})]);
 vi.spyOn(checkout,'prepareSittingCheckout').mockResolvedValue(link);let close!:()=>void;vi.mocked(openSecureBrowser).mockImplementation(async(_url,callback)=>{close=callback;return()=>{};});
 const {default:GardeArea}=await import('./Garde');window.history.replaceState(null,'',`/#/garde?vue=paiement&demande=${id}`);
 try{
  render(<GardeArea client={createFakeSupabase().client} ownerId="owner" pets={[]}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Ouvrir Stripe en mode test'}));await waitFor(()=>expect(openSecureBrowser).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('heading',{name:'Réservation confirmée'})).toBeNull();close();
  expect(await screen.findByRole('heading',{name:'Réservation confirmée'})).toBeTruthy();
 }finally{cleanup();vi.unstubAllEnvs();window.history.replaceState(null,'','/');}
});
it('un paramètre de retour navigateur ne confirme pas une garde encore acceptée',async()=>{
 vi.stubEnv('VITE_SITTING_TEST_CHECKOUT','true');vi.stubEnv('VITE_SUPABASE_URL','https://jemikzqgbpaivlujnfgl.supabase.co');vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 vi.spyOn(service,'listMySittings').mockResolvedValue([row()]);const prepare=vi.spyOn(checkout,'prepareSittingCheckout');
 const {default:GardeArea}=await import('./Garde');window.history.replaceState(null,'',`/#/garde?vue=paiement&demande=${id}&paiement=retour`);
 try{render(<GardeArea client={createFakeSupabase().client} ownerId="owner" pets={[]}/>);await screen.findByRole('button',{name:'Ouvrir Stripe en mode test'});
 expect(screen.queryByRole('heading',{name:'Réservation confirmée'})).toBeNull();expect(prepare).not.toHaveBeenCalled();}
 finally{cleanup();vi.unstubAllEnvs();window.history.replaceState(null,'','/');}
});
