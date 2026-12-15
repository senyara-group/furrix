import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {StrictMode} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
const native=vi.hoisted(()=>({back:null as null|((event:{canGoBack:boolean})=>void),exit:vi.fn(async()=>{}),remove:vi.fn(async()=>{})}));
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:()=>true,getPlatform:()=> 'android'}}));
vi.mock('@capacitor/app',()=>({App:{addListener:vi.fn(async(_event:string,callback:(event:{canGoBack:boolean})=>void)=>{native.back=callback;return {remove:native.remove};}),exitApp:native.exit}}));
import {LeaveGuardHost,useLeaveGuard} from './LeaveGuard';
import { ActionMenu } from '../../design-system/components/Menu';
function Form(){useLeaveGuard(true);return <input aria-label="Saisie" defaultValue="Non enregistré"/>;}
afterEach(()=>{cleanup();native.back=null;native.exit.mockClear();native.remove.mockClear();window.history.replaceState(null,'','/');});
it('Retour Android à la racine : rester conserve la saisie ; quitter appelle exitApp seulement après accord',async()=>{
 render(<><LeaveGuardHost/><Form/></>);await waitFor(()=>expect(native.back).not.toBeNull());
 native.back!({canGoBack:false});await screen.findByRole('alertdialog');expect(native.exit).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Rester sur le formulaire'}));expect((screen.getByLabelText('Saisie') as HTMLInputElement).value).toBe('Non enregistré');
 native.back!({canGoBack:false});await screen.findByRole('alertdialog');fireEvent.click(screen.getByRole('button',{name:'Quitter sans enregistrer'}));expect(native.exit).toHaveBeenCalledTimes(1);
});
it('StrictMode retire les écouteurs simulés et les écouteurs du composant fermé',async()=>{
 const view=render(<StrictMode><LeaveGuardHost/></StrictMode>);await waitFor(()=>expect(native.remove).toHaveBeenCalledTimes(1));view.unmount();expect(native.remove).toHaveBeenCalledTimes(2);
});

it('Retour Android avec historique : aucun déplacement avant confirmation',async()=>{
 const back=vi.spyOn(window.history,'back').mockImplementation(()=>{});
 try{render(<><LeaveGuardHost/><Form/></>);await waitFor(()=>expect(native.back).not.toBeNull());native.back!({canGoBack:true});await screen.findByRole('alertdialog');expect(back).not.toHaveBeenCalled();
 native.back!({canGoBack:true});await waitFor(()=>expect(screen.queryByRole('alertdialog')).toBeNull());expect(back).not.toHaveBeenCalled();
 native.back!({canGoBack:true});await screen.findByRole('alertdialog');fireEvent.click(screen.getByRole('button',{name:'Quitter sans enregistrer'}));expect(back).toHaveBeenCalledTimes(1);expect(native.exit).not.toHaveBeenCalled();}
 finally{back.mockRestore();}
});

it('Retour Android ferme le menu photo avant de quitter ; le retour suivant reste disponible', async () => {
  render(<><LeaveGuardHost /><ActionMenu label="Photo" items={[{ label: 'Galerie', onSelect: vi.fn() }]} /></>);
  await waitFor(() => expect(native.back).not.toBeNull());
  const trigger = screen.getByRole('button', { name: 'Photo' });
  fireEvent.click(trigger);
  expect(screen.getByRole('menu')).toBeTruthy();
  native.back!({ canGoBack: false });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(native.exit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(trigger);
  native.back!({ canGoBack: false });
  expect(native.exit).toHaveBeenCalledTimes(1);
});

it('fermer le menu ne quitte pas le formulaire et le retour suivant protège les modifications', async () => {
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
  try {
    render(<StrictMode><LeaveGuardHost /><Form /><ActionMenu label="Photo" items={[{ label: 'Galerie', onSelect: vi.fn() }]} /></StrictMode>);
    await waitFor(() => expect(native.back).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Photo' }));
    native.back!({ canGoBack: true });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(back).not.toHaveBeenCalled();
    native.back!({ canGoBack: true });
    await screen.findByRole('alertdialog');
    expect(back).not.toHaveBeenCalled();
    expect(native.exit).not.toHaveBeenCalled();
  } finally { back.mockRestore(); }
});
