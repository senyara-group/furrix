import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NativePhotoActions } from './NativePhotoActions';
import { pickNativePetPhoto } from '../platform/nativePhoto';
vi.mock('../platform/nativePhoto',()=>({pickNativePetPhoto:vi.fn()}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const open=(name='Ajouter une photo')=>fireEvent.click(screen.getByRole('button',{name}));
it('un seul bouton : le menu propose l’appareil photo et la galerie',()=>{
 render(<NativePhotoActions busy={false} onPhoto={vi.fn()} hasPhoto/>);
 expect(screen.queryByRole('menu')).toBeNull();
 open('Changer la photo');
 expect(screen.getAllByRole('menuitem').map(i=>i.textContent)).toEqual(expect.arrayContaining(['Prendre une photo','Choisir dans la galerie']));
});
it('ignore une reponse du selecteur apres avoir quitte la fiche',async()=>{
 let finish!: (file:File)=>void;vi.mocked(pickNativePetPhoto).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const save=vi.fn().mockResolvedValue(undefined);const view=render(<NativePhotoActions busy={false} onPhoto={save}/>);
 open();fireEvent.click(screen.getByRole('menuitem',{name:'Choisir dans la galerie'}));view.unmount();
 await act(async()=>finish(new File(['x'],'animal.jpg',{type:'image/jpeg'})));expect(save).not.toHaveBeenCalled();
});
it('evite les doubles choix pendant le transfert de la photo',async()=>{
 vi.mocked(pickNativePetPhoto).mockResolvedValue(new File(['x'],'animal.jpg',{type:'image/jpeg'}));
 let done!:()=>void;const save=vi.fn(()=>new Promise<void>(resolve=>{done=resolve;}));
 render(<NativePhotoActions busy={false} onPhoto={save}/>);
 open();fireEvent.click(screen.getByRole('menuitem',{name:'Prendre une photo'}));
 await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
 // Pendant l'envoi, le bouton est occupé : il n'ouvre plus le menu.
 const busy=screen.getByRole('button',{name:/Ajouter une photo/});expect(busy.getAttribute('aria-busy')).toBe('true');
 fireEvent.click(busy);expect(screen.queryByRole('menu')).toBeNull();
 expect(pickNativePetPhoto).toHaveBeenCalledTimes(1);expect(pickNativePetPhoto).toHaveBeenCalledWith('camera');await act(async()=>done());
});
