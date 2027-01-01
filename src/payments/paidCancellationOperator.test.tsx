import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PaidCancellationOperator } from './PaidCancellationOperator';
import type { FurrixClient } from '../services/supabaseClient';
import type { PaidOperatorRow } from '../sitting/paidCancellationSandbox';

const request='10000000-0000-4000-8000-000000000001',attempt='10000000-0000-4000-8000-000000000002';
const pending:PaidOperatorRow={request_id:request,attempt_id:attempt,actor_role:'owner',state:'submitted',original_amount_cents:4000,proposed_refund_cents:2000,submitted_at:'2027-01-01T10:00:00Z',stripe_status:null,timing_band:'7_days_to_48h',policy_version:'test-v1',refund_application_fee:false,can_approve:true,can_reject:true,can_execute:false};
const approved:PaidOperatorRow={...pending,state:'approved_for_sandbox',can_approve:false,can_reject:false,can_execute:true};
const reply=(data:unknown)=>({data,error:null});
const client=(invoke:ReturnType<typeof vi.fn>)=>({functions:{invoke}} as unknown as FurrixClient);
const mount=(invoke:ReturnType<typeof vi.fn>)=>render(<PaidCancellationOperator client={client(invoke)} dossierHref={id=>'#/payments?dossier='+id}/>);
const open=()=>fireEvent.click(screen.getByRole('button',{name:'Consulter les demandes d’annulation'}));
afterEach(cleanup);

it('ouvre la file à la demande et valide séparément de toute exécution',async()=>{
 let row=pending;
 const invoke=vi.fn(async(_name:string,{body}:{body:Record<string,string>})=>{
  if(body.action==='operator_list')return reply({status:'ok',data:[row],execution_enabled:false});
  if(body.action==='decide'){row=approved;return reply({status:'ok',state:row.state});}
  throw Error('unexpected');
 });
 mount(invoke);expect(invoke).not.toHaveBeenCalled();open();
 fireEvent.click(await screen.findByRole('button',{name:'Valider pour test'}));
 expect(invoke).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Confirmer : Valider pour test'}));
 await screen.findByText('Validée pour test');
 expect(screen.getByText('Exécution de test verrouillée')).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Exécuter le remboursement de test'})).toBeNull();
 expect(invoke.mock.calls.map(c=>c[1].body)).toEqual([{action:'operator_list'},{action:'decide',request_id:request,decision:'approve'},{action:'operator_list'}]);
});

it('exécute uniquement sur autorisation serveur et confirmation explicite, puis relit la file',async()=>{
 let row=approved;
 const invoke=vi.fn(async(_name:string,{body}:{body:Record<string,string>})=>{
  if(body.action==='operator_list')return reply({status:'ok',data:[row],execution_enabled:true});
  if(body.action==='execute'){row={...row,state:'stripe_observed',stripe_status:'pending',can_execute:false};return reply({status:'stripe_observed'});}
  throw Error('unexpected');
 });
 mount(invoke);open();
 fireEvent.click(await screen.findByRole('button',{name:'Exécuter le remboursement de test'}));
 expect(invoke).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Confirmer : Exécuter le remboursement de test'}));
 await screen.findByText('Observation Stripe enregistrée');
 expect(screen.queryByRole('button',{name:'Exécuter le remboursement de test'})).toBeNull();
 expect(invoke.mock.calls.map(c=>c[1].body)).toEqual([{action:'operator_list'},{action:'execute',request_id:request},{action:'operator_list'}]);
});

it('supprime les actions si une décision a un résultat incertain',async()=>{
 const invoke=vi.fn(async(_name:string,{body}:{body:Record<string,string>})=>{
  if(body.action==='operator_list')return reply({status:'ok',data:[pending],execution_enabled:false});
  throw Error('network');
 });
 mount(invoke);open();
 fireEvent.click(await screen.findByRole('button',{name:'Refuser la demande'}));
 fireEvent.click(screen.getByRole('button',{name:'Confirmer : Refuser la demande'}));
 await screen.findByText('File à actualiser');
 expect(screen.queryByRole('button',{name:'Refuser la demande'})).toBeNull();
 expect(invoke).toHaveBeenCalledTimes(2);
});
