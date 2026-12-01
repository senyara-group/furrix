import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import FirstSteps from './FirstSteps';
import {journeyPlan} from './journey';
import {loadJourneyRemote} from './service';
import * as service from './service';
import type {FurrixClient} from '../../services/supabaseClient';
const profile={name:'Test',city:'Raismes'};
afterEach(()=>{cleanup();vi.restoreAllMocks();localStorage.clear();});
function clientFor(slotResult:()=>Promise<unknown>, profileError=false):FurrixClient {
 return {from:(table:string)=>{const b={select:()=>b,eq:()=>b,abortSignal:()=>b,maybeSingle:async()=>({data:table==='professional_profiles'?{active:true,services:[{}]}:null,error:profileError?{message:'offline'}:null})};return b;},rpc:()=>({abortSignal:slotResult})} as unknown as FurrixClient;
}
it.each([undefined,null])('ne confond pas un profil inconnu avec une absence vérifiée : %s',sitter=>{
 const plan=journeyPlan({profile,pets:[],sitter,pro:undefined});
 expect(plan.undecided).toBe(false);expect(plan.unavailable).toBe(true);
});
it('garde le parcours professionnel connu sans inventer des créneaux manquants',()=>{
 const plan=journeyPlan({profile,pets:[],sitter:null,pro:{active:true,services:1,slots:undefined}});
 expect(plan.unavailable).toBe(true);expect(plan.next).toBeNull();
 expect(plan.journeys[0]?.steps.map(s=>s.done)).toEqual([true,true,undefined]);
 expect(plan.journeys[0]?.complete).toBe(false);
});
it.each(['reponse','rejet'])('conserve activité et prestations quand seuls les créneaux échouent : %s',async failure=>{
 const client=clientFor(async()=>{if(failure==='rejet')throw Error('offline');return {data:null,error:{message:'offline'}};});
 const result=await loadJourneyRemote(client,'owner',new AbortController().signal);
 expect(result).toEqual({sitter:null,pro:{active:true,services:1,slots:undefined}});
});
it('une lecture des profils en échec ne prétend pas qu’ils sont absents',async()=>{
 const result=await loadJourneyRemote(clientFor(async()=>({data:[],error:null}),true),'owner',new AbortController().signal);
 expect(result).toEqual({sitter:undefined,pro:undefined});
});
it('une liste vide réussie permet de proposer le premier créneau',async()=>{
 const result=await loadJourneyRemote(clientFor(async()=>({data:[],error:null})),'owner',new AbortController().signal);
 expect(result.pro?.slots).toBe(0);
 expect(journeyPlan({profile,pets:[],...result}).next?.id).toBe('creneau');
});
it('permet de relire après une panne sans proposer de recréer les profils inconnus',async()=>{
 const load=vi.spyOn(service,'loadJourneyRemote').mockResolvedValueOnce({}).mockResolvedValueOnce({sitter:null,pro:{active:true,services:1,slots:0}});
 render(<FirstSteps client={{} as FurrixClient} owner="owner" profile={profile} pets={[]}/>);
 expect(await screen.findByText('Ton parcours n’a pas pu être entièrement chargé')).toBeTruthy();
 expect(screen.queryByText('Par quoi veux-tu commencer ?')).toBeNull();
 expect(screen.queryByRole('link',{name:'Proposer des gardes'})).toBeNull();
 expect(screen.queryByRole('link',{name:'Créer mon activité'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Réessayer le chargement du parcours'}));
 expect(await screen.findByRole('link',{name:'Publier mon premier créneau'})).toBeTruthy();
 expect(screen.queryByText('Ton parcours n’a pas pu être entièrement chargé')).toBeNull();
 expect(load).toHaveBeenCalledTimes(2);
});
it('affiche les étapes connues mais ne propose pas de publier avant de lire les créneaux',async()=>{
 vi.spyOn(service,'loadJourneyRemote').mockResolvedValue({sitter:null,pro:{active:true,services:1,slots:undefined}});
 render(<FirstSteps client={{} as FurrixClient} owner="owner" profile={profile} pets={[]}/>);
 const region=await screen.findByRole('region',{name:'Parcours professionnel'});
 expect(within(region).getAllByText('Fait')).toHaveLength(2);
 expect(within(region).getByText('À vérifier')).toBeTruthy();
 expect(screen.queryByRole('link',{name:'Publier mon premier créneau'})).toBeNull();
});
it('ignore une ancienne réponse quand le compte change pendant une reprise',async()=>{
 let finish!:(value:service.JourneyRemote)=>void;
 vi.spyOn(service,'loadJourneyRemote').mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce({sitter:null,pro:null});
 const view=render(<FirstSteps client={{} as FurrixClient} owner="a" profile={profile} pets={[]}/>);
 view.rerender(<FirstSteps client={{} as FurrixClient} owner="b" profile={profile} pets={[]}/>);
 await screen.findByRole('heading',{name:/Par quoi veux-tu commencer/});
 await act(async()=>{finish({sitter:null,pro:{active:true,services:0,slots:0}});});
 await vi.waitFor(()=>expect(screen.queryByRole('link',{name:'Ajouter mes prestations'})).toBeNull());
});
