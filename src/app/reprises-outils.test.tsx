import {StrictMode} from 'react';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {createFakeSupabase} from '../test/fakeSupabase';
import {pickDate,chooseValue} from '../test/pickers';
import {AppError} from '../services/errors';
import * as slots from '../professionals/appointments/service';
import * as profiles from '../professionals/service';
import {SlotManager} from '../professionals/appointments/Slots';
import type {OwnProfessional} from '../professionals/types';
import {SlotBatch,useSlotBatchState} from '../professionals/appointments/SlotBatch';
import {PetPhoto} from '../pets/PetPhoto';
import * as privatePhotos from '../pets/privatePhotos';
import {setSitterPhoto} from '../sitting/service';
import type {PetRow} from '../types/database';
const professional: OwnProfessional={user_id:'moi',name:'Activité de test',category:'toilettage',city:'Lille',bio:'Présentation de test',species:['chien'],hours:'',accessibility:'',phone:null,website:null,services:[],latitude:50.63,longitude:3.06,active:true,updated_at:'2026-12-07T10:00:00Z'};

afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();window.history.replaceState(null,'','/');});
it('le lot partiellement publié reste reprenable dans le vrai gestionnaire',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2030-12-01T08:00:00'));
 let finishReload!: (value: OwnProfessional | null)=>void;
 vi.spyOn(profiles,'ownProfessional').mockResolvedValue(professional).mockResolvedValueOnce(professional).mockImplementationOnce(()=>new Promise(resolve=>{finishReload=resolve;}));
 vi.spyOn(slots,'listSlots').mockResolvedValue([]);
 const publish=vi.spyOn(slots,'publishSlot').mockResolvedValueOnce().mockRejectedValueOnce(new AppError('network','Réponse perdue'));
 render(<SlotManager client={createFakeSupabase().client} owner="moi"/>);
 await screen.findByRole('button',{name:'Préparer les créneaux'});
 pickDate('Jour','2030-12-02');chooseValue('Début','09:00');chooseValue('Fin','10:00');
 fireEvent.click(screen.getByRole('button',{name:'Préparer les créneaux'}));
 fireEvent.click(screen.getByRole('button',{name:'Publier 2 créneaux'}));
 await waitFor(()=>expect(publish).toHaveBeenCalledTimes(2));
 await waitFor(()=>expect(profiles.ownProfessional).toHaveBeenCalledTimes(2));
 await act(async()=>{});
 await act(async()=>{finishReload(professional);});
 // L'actualisation de la liste de créneaux ne doit pas détruire le lot encore incertain.
 const resume=await screen.findByRole('button',{name:'Reprendre la publication (1)'});
 const id=publish.mock.calls[1]![1].p_id;
 publish.mockResolvedValue();
 fireEvent.click(resume);
 await waitFor(()=>expect(publish).toHaveBeenCalledTimes(3));
 expect(publish.mock.calls[2]![1].p_id).toBe(id);
});
it('fermer la photo sous StrictMode ne laisse pas une entrée fantôme',async()=>{
 Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=>'blob:test')});
 Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
 vi.spyOn(privatePhotos,'downloadPrivatePetPhoto').mockResolvedValue(new Blob(['x'],{type:'image/jpeg'}));
 window.history.replaceState(null,'','/#/accueil');window.history.pushState(null,'','/#/animaux');
 render(<StrictMode><PetPhoto client={createFakeSupabase().client} pet={{id:'p',owner_id:'moi',name:'Luna',photos:['moi/p/1.jpg']} as PetRow}/></StrictMode>);
 fireEvent.click(await screen.findByRole('button',{name:'Agrandir la photo de Luna'}));
 const close=screen.getByRole('button',{name:'Fermer'});
 fireEvent.click(close);fireEvent.click(close);
 await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
 window.history.back();
 await waitFor(()=>expect(window.location.hash).toBe('#/accueil'));
});
it('le remplacement confirmé ne devient pas un échec si le nettoyage ancien rejette',async()=>{
 const fake=createFakeSupabase();
 fake.raw.rpc.mockResolvedValue({data:'moi/gardien/ancienne.jpg',error:null});
 fake.bucket.remove.mockRejectedValue(new Error('Nettoyage indisponible'));
 const saved=await setSitterPhoto(fake.client,'moi',new File(['x'],'photo.jpg',{type:'image/jpeg'}));
 expect(saved).toEqual({path:fake.lastUploadedPath(),cleanupPending:true});
});

it('un changement de compte ne reprend pas le lot du compte précédent',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2030-12-01T08:00:00'));
 vi.spyOn(profiles,'ownProfessional').mockResolvedValue(professional);
 vi.spyOn(slots,'listSlots').mockResolvedValue([]);
 const publish=vi.spyOn(slots,'publishSlot').mockRejectedValue(new AppError('network','Réponse perdue'));
 const client=createFakeSupabase().client;
 const view=render(<SlotManager client={client} owner="premier"/>);
 await screen.findByRole('button',{name:'Préparer les créneaux'});
 pickDate('Jour','2030-12-02');chooseValue('Début','09:00');chooseValue('Fin','10:00');
 fireEvent.click(screen.getByRole('button',{name:'Préparer les créneaux'}));
 fireEvent.click(screen.getByRole('button',{name:'Publier 2 créneaux'}));
 await screen.findByRole('button',{name:'Reprendre la publication (2)'});
 view.rerender(<SlotManager client={client} owner="second"/>);
 await screen.findByRole('button',{name:'Préparer les créneaux'});
 expect(screen.queryByRole('button',{name:/Reprendre la publication/})).toBeNull();
 expect(publish).toHaveBeenCalledTimes(2);
});

it('un démontage réel de la photo retire son entrée sans quitter la fiche',async()=>{
 Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=>'blob:test')});
 Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
 vi.spyOn(privatePhotos,'downloadPrivatePetPhoto').mockResolvedValue(new Blob(['x'],{type:'image/jpeg'}));
 window.history.replaceState(null,'','/#/accueil');window.history.pushState(null,'','/#/animaux');
 const view=render(<StrictMode><PetPhoto client={createFakeSupabase().client} pet={{id:'p',owner_id:'moi',name:'Luna',photos:['moi/p/1.jpg']} as PetRow}/></StrictMode>);
 fireEvent.click(await screen.findByRole('button',{name:'Agrandir la photo de Luna'}));
 view.unmount();
 await waitFor(()=>expect(window.history.state?.furrixPhoto).not.toBe(true));
 expect(window.location.hash).toBe('#/animaux');
 window.history.back();
 await waitFor(()=>expect(window.location.hash).toBe('#/accueil'));
});

it('une navigation déjà effectuée n’est pas annulée par le nettoyage de la photo',async()=>{
 Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=>'blob:test')});
 Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
 vi.spyOn(privatePhotos,'downloadPrivatePetPhoto').mockResolvedValue(new Blob(['x'],{type:'image/jpeg'}));
 window.history.replaceState(null,'','/#/animaux');
 const view=render(<StrictMode><PetPhoto client={createFakeSupabase().client} pet={{id:'p',owner_id:'moi',name:'Luna',photos:['moi/p/1.jpg']} as PetRow}/></StrictMode>);
 fireEvent.click(await screen.findByRole('button',{name:'Agrandir la photo de Luna'}));
 window.history.pushState(null,'','/#/compte');
 view.unmount();await act(async()=>{});
 expect(window.location.hash).toBe('#/compte');
});

it('un envoi interrompu reste à vérifier avec le même identifiant après remontage',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2030-12-01T08:00:00'));
 const client=createFakeSupabase().client, done=vi.fn();
 let finish!: ()=>void;
 const publish=vi.spyOn(slots,'publishSlot').mockResolvedValue().mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
 function Host({visible}:{visible:boolean}) {
   const state=useSlotBatchState();
   return visible ? <SlotBatch client={client} onPublished={done} state={state}/> : null;
 }
 const view=render(<Host visible/>);
 pickDate('Jour','2030-12-02');chooseValue('Début','09:00');chooseValue('Fin','10:00');
 fireEvent.click(screen.getByRole('button',{name:'Préparer les créneaux'}));
 fireEvent.click(screen.getByRole('button',{name:'Publier 2 créneaux'}));
 await waitFor(()=>expect(publish).toHaveBeenCalledTimes(1));
 const id=publish.mock.calls[0]![1].p_id;
 view.rerender(<Host visible={false}/>);
 await act(async()=>{finish();});
 expect(done).not.toHaveBeenCalled();
 expect(publish).toHaveBeenCalledTimes(1);
 view.rerender(<Host visible/>);
 fireEvent.click(await screen.findByRole('button',{name:'Reprendre la publication (2)'}));
 await waitFor(()=>expect(publish).toHaveBeenCalledTimes(3));
 expect(publish.mock.calls[1]![1].p_id).toBe(id);
 expect(done).toHaveBeenCalledTimes(1);
});
