import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PaidCancellationView } from './PaidCancellation';
import { PaidCancellationSandboxView } from './PaidCancellationSandboxView';
import { paidCancellationSandboxEnabled, type PaidReview } from './paidCancellationSandbox';
import type { MySitting } from './types';
import type { FurrixClient } from '../services/supabaseClient';

const id = '10000000-0000-4000-8000-000000000001';
const row = (over: Partial<MySitting> = {}): MySitting => ({ id, role: 'owner', owner_id: 'o', sitter_id: 's', other_name: 'Sam', sitter_kind: 'particulier', sitter_city: 'Lille', pet_id: 'p', pet_name: 'Pépite', pet_species: 'chien', pet_breed: null, pet_age: null, pet_weight: null, pet_photo: null, service: 'chez_gardien',
  starts_at: new Date(Date.now() + 2 * 86400000).toISOString(), ends_at: new Date(Date.now() + 3 * 86400000).toISOString(), units: 2, unit_price_cents: 2000, status: 'confirmed', message: null, cancelled_by: null, cancel_note: null, responded_at: null, paid_at: '2026-12-15T10:00:00Z',
  created_at: '2026-11-19T10:00:00Z', updated_at: '2026-11-19T10:00:00Z', report_id: null, report_status: null, report_at: null, sitter_photo: null, ...over });

const now='2027-01-01T10:00:00Z';
const reply=(data:unknown)=>({data,error:null});
const client=(invoke:ReturnType<typeof vi.fn>)=>({functions:{invoke}} as unknown as FurrixClient);
afterEach(()=>{cleanup();sessionStorage.clear();vi.unstubAllEnvs();});

it('garde le parcours sans remboursement hors du projet DEV et du flag exact',()=>{
 expect(paidCancellationSandboxEnabled('true','https://jemikzqgbpaivlujnfgl.supabase.co')).toBe(true);
 expect(paidCancellationSandboxEnabled('true','https://production.supabase.co')).toBe(false);
 expect(paidCancellationSandboxEnabled('false','https://jemikzqgbpaivlujnfgl.supabase.co')).toBe(false);
 const invoke=vi.fn();
 vi.stubEnv('VITE_SITTING_TEST_PAID_CANCELLATION','true');
 vi.stubEnv('VITE_SUPABASE_URL','https://production.supabase.co');
 render(<PaidCancellationView s={row()} client={client(invoke)}/>);
 expect(screen.getByText('L’annulation d’une garde payée n’est pas encore ouverte')).toBeTruthy();
 expect(invoke).not.toHaveBeenCalled();
});

it.each(['owner','sitter'] as const)('permet au %s de simuler puis soumettre avec confirmation par relecture',async(role)=>{
 let review:PaidReview|null=null;let request='';
 const invoke=vi.fn(async(_name:string,{body}: {body:Record<string,string>})=>{
  if(body.action==='read')return reply({status:'ok',data:{can_quote:!review,review}});
  if(body.action==='quote'){
   request=body.request_id!;
   return reply({status:'ok',data:{request_id:request,state:'simulation_only',actor_role:role,policy_version:'test-v1',timing_band:'under_48h',currency:'eur',original_amount_cents:4000,proposed_refund_cents:role==='owner'?0:4000,refund_application_fee:false,created_at:now}});
  }
  if(body.action==='submit'){review={request_id:request,state:'submitted',actor_role:role,original_amount_cents:4000,proposed_refund_cents:role==='owner'?0:4000,submitted_at:now,stripe_status:null};return reply({status:'ok',state:'submitted'});}
  throw Error('unexpected');
 });
 render(<PaidCancellationSandboxView client={client(invoke)} s={row({role})}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Calculer le devis de test'}));
 await screen.findByText('Ton devis de test');
 expect(invoke.mock.calls.map(c=>c[1].body.action)).toEqual(['read','quote']);
 fireEvent.click(screen.getByRole('button',{name:'Envoyer la demande de test'}));
 await screen.findByText('Demande à examiner');
 expect(invoke.mock.calls.map(c=>c[1].body)).toEqual([{action:'read',sitting_id:id},{action:'quote',sitting_id:id,request_id:request},{action:'submit',request_id:request},{action:'read',sitting_id:id}]);
 expect(screen.queryByRole('button',{name:'Envoyer la demande de test'})).toBeNull();
});

it('une réponse perdue bloque une resoumission avant relecture du dossier partagé',async()=>{
 let request='';let submitted=false;
 const invoke=vi.fn(async(_name:string,{body}: {body:Record<string,string>})=>{
  if(body.action==='read')return reply({status:'ok',data:{can_quote:!submitted,review:submitted?{request_id:request,state:'submitted',actor_role:'owner',original_amount_cents:4000,proposed_refund_cents:2000,submitted_at:now,stripe_status:null}:null}});
  if(body.action==='quote'){request=body.request_id!;return reply({status:'ok',data:{request_id:request,state:'simulation_only',actor_role:'owner',policy_version:'test-v1',timing_band:'7_days_to_48h',currency:'eur',original_amount_cents:4000,proposed_refund_cents:2000,refund_application_fee:false,created_at:now}});}
  if(body.action==='submit'){submitted=true;throw Error('network');}
  throw Error('unexpected');
 });
 render(<PaidCancellationSandboxView client={client(invoke)} s={row()}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Calculer le devis de test'}));
 fireEvent.click(await screen.findByRole('button',{name:'Envoyer la demande de test'}));
 await screen.findByText('Suivi à vérifier');
 expect(screen.queryByRole('button',{name:'Envoyer la demande de test'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Actualiser le suivi de test'}));
 await screen.findByText('Demande à examiner');
 expect(invoke.mock.calls.filter(c=>c[1].body.action==='submit')).toHaveLength(1);
});

it('reporte une demande du propriétaire côté gardien, sans recréer un devis',async()=>{
 const invoke=vi.fn(async()=>reply({status:'ok',data:{can_quote:false,review:{request_id:id,state:'approved_for_sandbox',actor_role:'owner',original_amount_cents:4000,proposed_refund_cents:0,submitted_at:now,stripe_status:null}}}));
 render(<PaidCancellationSandboxView client={client(invoke)} s={row({role:'sitter'})}/>);
 await screen.findByText('Validée pour test');
 expect(screen.queryByRole('button',{name:'Calculer le devis de test'})).toBeNull();
 expect(invoke).toHaveBeenCalledTimes(1);
});
