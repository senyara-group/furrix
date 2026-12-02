import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {useEffect,useState} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {LeaveGuardHost,useLeaveGuard} from './LeaveGuard';
import {removeSitterPhoto} from '../../sitting/service';
import {createFakeSupabase} from '../../test/fakeSupabase';
afterEach(()=>{cleanup();vi.restoreAllMocks();window.history.replaceState(null,'','/');});
function Form(){const[value,setValue]=useState('');useLeaveGuard(!!value);return <input aria-label="Prénom" value={value} onChange={e=>setValue(e.target.value)}/>;}
function App(){const[route,setRoute]=useState(window.location.hash);useEffect(()=>{const read=()=>setRoute(window.location.hash);window.addEventListener('hashchange',read);return()=>window.removeEventListener('hashchange',read);},[]);return <><LeaveGuardHost/>{route==='#/compte'?<Form/>:<p>Accueil</p>}</>;}
it('après annulation du Retour, un nouveau Retour doit encore proposer la sortie vers l’accueil',async()=>{
 window.history.replaceState(null,'','/#/accueil');window.history.pushState(null,'','/#/compte');render(<App/>);
 fireEvent.change(screen.getByLabelText('Prénom'),{target:{value:'Alex'}});
 window.history.back();await screen.findByRole('alertdialog');
 fireEvent.click(screen.getByRole('button',{name:'Rester sur le formulaire'}));
 expect((screen.getByLabelText('Prénom') as HTMLInputElement).value).toBe('Alex');
 window.history.back();await screen.findByRole('alertdialog');
});
it('un échec de nettoyage ne doit pas faire croire que la photo reste publiée après succès du retrait en base',async()=>{
 const fake=createFakeSupabase();fake.raw.rpc.mockResolvedValueOnce({data:'user/gardien/old.jpg',error:null});fake.bucket.remove.mockRejectedValueOnce(Error('nettoyage réseau'));
 await expect(removeSitterPhoto(fake.client,'user')).resolves.toEqual({cleanupPending:true});
});

it('iOS natif sans partage de fichiers : ne pas annoncer un téléchargement web comme un export natif réussi',async()=>{
 const {Capacitor}=await import('@capacitor/core');const {addToCalendar}=await import('../../platform/deviceActions');
 vi.spyOn(Capacitor,'isNativePlatform').mockReturnValue(true);vi.spyOn(Capacitor,'getPlatform').mockReturnValue('ios');
 Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});
 Object.assign(URL,{createObjectURL:vi.fn(()=>'blob:review'),revokeObjectURL:vi.fn()});vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 try{const result=await addToCalendar({uid:'test',title:'Rendez-vous',starts:'2026-12-10T09:00:00Z',ends:'2026-12-10T10:00:00Z'},'furrix-test').catch(()=>'unavailable');expect(result).not.toBe('downloaded');}
 finally{Reflect.deleteProperty(navigator,'canShare');}
});

it('le clavier reste dans la confirmation et le fond ne reçoit pas le focus',async()=>{
 window.history.replaceState(null,'','/#/compte');render(<App/>);fireEvent.change(screen.getByLabelText('Prénom'),{target:{value:'Alex'}});
 const oldURL=window.location.href;window.history.pushState(null,'','/#/accueil');window.dispatchEvent(new HashChangeEvent('hashchange',{oldURL,newURL:window.location.href}));
 await screen.findByRole('alertdialog');const stay=screen.getByRole('button',{name:'Rester sur le formulaire'}),leave=screen.getByRole('button',{name:'Quitter sans enregistrer'});
 leave.focus();fireEvent.keyDown(document,{key:'Tab'});expect(document.activeElement).toBe(stay);
 fireEvent.keyDown(document,{key:'Tab',shiftKey:true});expect(document.activeElement).toBe(leave);
 screen.getByLabelText('Prénom').focus();expect(document.activeElement).toBe(stay);
 fireEvent.keyDown(document,{key:'Escape'});expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('Retour pendant la confirmation annule la fenêtre sans désynchroniser la page',async()=>{
 window.history.replaceState(null,'','/#/accueil');window.history.pushState(null,'','/#/compte');render(<App/>);fireEvent.change(screen.getByLabelText('Prénom'),{target:{value:'Alex'}});
 window.history.back();await screen.findByRole('alertdialog');window.history.back();
 await waitFor(()=>{expect(window.location.hash).toBe('#/compte');expect(screen.queryByRole('alertdialog')).toBeNull();});
 window.history.back();await screen.findByRole('alertdialog');fireEvent.click(screen.getByRole('button',{name:'Quitter sans enregistrer'}));expect(await screen.findByText('Accueil')).toBeTruthy();
});
it('Avancer après un retour au formulaire reste annulable puis confirmable',async()=>{
 window.history.replaceState(null,'','/#/accueil');render(<App/>);window.location.hash='#/compte';await screen.findByLabelText('Prénom');
 window.location.hash='#/accueil';await screen.findByText('Accueil');window.history.back();await screen.findByLabelText('Prénom');
 fireEvent.change(screen.getByLabelText('Prénom'),{target:{value:'Alex'}});window.history.forward();await screen.findByRole('alertdialog');
 fireEvent.click(screen.getByRole('button',{name:'Rester sur le formulaire'}));expect(window.location.hash).toBe('#/compte');
 window.history.forward();await screen.findByRole('alertdialog');fireEvent.click(screen.getByRole('button',{name:'Quitter sans enregistrer'}));expect(await screen.findByText('Accueil')).toBeTruthy();
});
