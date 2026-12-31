import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '../test/fakeSupabase';
import { ProblemView, SittingView } from './Sitting';
import { PaidCancellationView } from './PaidCancellation';
import GardeArea from './Garde';
import * as service from './service';
import type { MySitting, SittingReport } from './types';

const client = createFakeSupabase().client;
const row = (over: Partial<MySitting> = {}): MySitting => ({
  id:'g1',role:'owner',owner_id:'owner',sitter_id:'sitter',other_name:'Sam',sitter_kind:'particulier',sitter_city:'Lille',pet_id:'p1',pet_name:'Luna',pet_species:'chien',pet_breed:null,pet_age:null,pet_weight:null,pet_photo:null,
  service:'chez_gardien',starts_at:new Date(Date.now()+2*86400_000).toISOString(),ends_at:new Date(Date.now()+3*86400_000).toISOString(),units:1,unit_price_cents:2000,status:'confirmed',message:null,cancelled_by:null,cancel_note:null,responded_at:null,
  paid_at:'2026-12-30T12:00:00Z',created_at:'2026-12-29T12:00:00Z',updated_at:'2026-12-30T12:00:00Z',report_id:null,report_status:null,report_at:null,sitter_photo:null,...over,
});
const reported = (status: MySitting['report_status']) => row({report_id:42,report_status:status,report_at:'2026-12-30T12:15:00Z'});
const saved: SittingReport = {id:43,sitting_id:'g1',reporter_id:'owner',category:'paiement',details:'Je souhaite vérifier le paiement de la garde.',status:'open',created_at:'2026-12-31T12:00:00Z'};
function Scenario({ initial }: { initial: MySitting }) { const [s,setS] = useState(initial); return <ProblemView client={client} s={s} onChange={setS}/>; }
const fill = () => { fireEvent.click(screen.getByRole('button',{name:'Paiement'})); fireEvent.change(screen.getByLabelText('Décris ce qui s’est passé'),{target:{value:saved.details}}); };
const submit = () => screen.getByRole('button',{name:'Envoyer le signalement'}) as HTMLButtonElement;
afterEach(()=>{cleanup();vi.restoreAllMocks();window.history.replaceState(null,'','/');});

it('le dossier clos est présenté comme tel et autorise un nouveau signalement explicite',async()=>{
  const report=vi.spyOn(service,'reportSitting').mockResolvedValue(saved);
  render(<Scenario initial={reported('closed')}/>);
  expect(screen.getByRole('heading',{name:'Litige clos'})).toBeTruthy();
  expect(screen.queryByRole('heading',{name:'Litige ouvert'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Nouveau signalement'}));
  expect(report).not.toHaveBeenCalled();
  fill();fireEvent.click(submit());
  await screen.findByRole('heading',{name:'Litige ouvert'});
  expect(screen.getByText(/Dossier n° 43/)).toBeTruthy();
  expect(report).toHaveBeenCalledTimes(1);
});

it.each([['open','Signalement enregistré'],['reviewing','Signalement en cours d’examen'],['closed','Signalement clos']] as const)('le suivi de garde présente le véritable état %s, sans déduire une décision financière', (status,label)=>{
  render(<SittingView client={client} s={reported(status)} onChange={vi.fn()}/>);
  expect(screen.getByText(new RegExp(label+' \\(dossier n° 42\\)'))).toBeTruthy();
  expect(screen.getByRole('link',{name:'Voir le signalement'})).toBeTruthy();
});

it('le contact depuis une garde payée ouvre le motif paiement, sans aucune demande de remboursement',async()=>{
  const v=render(<PaidCancellationView s={row()}/>);
  const href=screen.getByRole('link',{name:'Contacter l’équipe Furrix'}).getAttribute('href')!;
  expect(href).toBe('#/garde?vue=probleme&demande=g1&motif=paiement');
  v.unmount();vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
  vi.spyOn(service,'listMySittings').mockResolvedValue([row()]);
  const report=vi.spyOn(service,'reportSitting').mockResolvedValue(saved);
  window.history.replaceState(null,'','/'+href);
  render(<GardeArea client={client} ownerId="owner" pets={[]}/>);
  await screen.findByRole('heading',{name:'Signaler un problème'});
  expect(screen.getByRole('button',{name:'Paiement'}).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(/Ce signalement ne déclenche ni annulation ni remboursement/)).toBeTruthy();
  expect(report).not.toHaveBeenCalled();
});

it('envoi incertain : brouillon conservé, relecture du dossier avant toute nouvelle soumission',async()=>{
  let reject!: (e:Error)=>void;
  const report=vi.spyOn(service,'reportSitting').mockImplementation(()=>new Promise((_r,fail)=>{reject=fail;}));
  vi.spyOn(service,'listMySittings').mockResolvedValue([row({report_id:43,report_status:'open',report_at:saved.created_at})]);
  render(<Scenario initial={row()}/>);
  fill();const button=submit();fireEvent.click(button);fireEvent.click(button);
  expect(report).toHaveBeenCalledTimes(1);
  expect((screen.getByLabelText('Décris ce qui s’est passé') as HTMLTextAreaElement).disabled).toBe(true);
  await act(async()=>reject(Error('réseau')));
  expect(screen.getByText('Envoi du signalement non confirmé')).toBeTruthy();
  expect((screen.getByLabelText('Décris ce qui s’est passé') as HTMLTextAreaElement).value).toBe(saved.details);
  expect(submit().disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Actualiser le signalement'}));
  await screen.findByRole('heading',{name:'Litige ouvert'});
  expect(report).toHaveBeenCalledTimes(1);
});

it('un signalement tardif ne rétablit pas un ancien état de la réservation',async()=>{
  let resolve!: (value:SittingReport)=>void;
  vi.spyOn(service,'reportSitting').mockImplementation(()=>new Promise(r=>{resolve=r;}));
  const onChange=vi.fn();
  const v=render(<ProblemView client={client} s={row({status:'accepted',paid_at:null})} onChange={onChange}/>);
  fill();fireEvent.click(submit());
  const confirmed=row();
  v.rerender(<ProblemView client={client} s={confirmed} onChange={onChange}/>);
  await act(async()=>resolve(saved));
  expect(onChange).toHaveBeenLastCalledWith({...confirmed,report_id:saved.id,report_status:saved.status,report_at:saved.created_at});
});
