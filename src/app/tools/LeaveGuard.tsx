import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Button, FurrixScope } from '../../design-system';
import './tools.css';
import { dismissTopOverlay } from '../../design-system/overlayBack';
const dirty = new Set<symbol>();
const changes = new Set<()=>void>();
const notify = () => changes.forEach(read=>read());
const INDEX = '__furrixFormHistory';
const indexOf = (state: unknown): number | null => state && typeof state === 'object' && INDEX in state && Number.isSafeInteger(state[INDEX]) ? state[INDEX] as number : null;
const stamped = (state: unknown, index: number) => ({ ...(state && typeof state === 'object' ? state : {}), [INDEX]: index });
/** Ne conserve aucune saisie, seulement la présence de modifications non enregistrées. */
export function useLeaveGuard(unsaved: boolean) {
  useEffect(() => { if (!unsaved) return; const key=Symbol('formulaire');dirty.add(key);notify();return()=>{dirty.delete(key);notify();}; },[unsaved]);
}
export const hasUnsavedForm = () => dirty.size > 0;
type Target = {kind:'history';url:string;delta:number} | {kind:'native';back:boolean};
/** Restaure la position de l'historique avant de proposer de partir : aucune entrée précédente écrasée. */
export function LeaveGuardHost() {
  const [target,setTarget]=useState<Target|null>(null);
  const pending=useRef<Target|null>(null),restoring=useRef<{index:number;target:Target|null}|null>(null);
  const allowed=useRef<string|null>(null),nativeApproved=useRef(false),leavingApp=useRef(false);
  const stay=useRef<HTMLElement>(null),box=useRef<HTMLDivElement>(null),opener=useRef<Element|null>(null);
  const present=(to:Target)=>{opener.current=document.activeElement;pending.current=to;setTarget(to);};
  const close=()=>{pending.current=null;setTarget(null);};
  useEffect(()=>{
    let position=indexOf(window.history.state)??0;
    window.history.replaceState(stamped(window.history.state,position),'');
    const onPop=()=>{if(nativeApproved.current){nativeApproved.current=false;allowed.current=window.location.href;}};
    const onHash=(event:HashChangeEvent)=>{
      let next=indexOf(window.history.state);
      if(restoring.current){
        event.stopImmediatePropagation();
        if(next===restoring.current.index){const to=restoring.current.target;restoring.current=null;if(to)present(to);}
        return;
      }
      const permitted=allowed.current===event.newURL;allowed.current=null;
      if(!dirty.size||permitted||event.newURL===event.oldURL){
        position=next??position+1;
        if(next===null)window.history.replaceState(stamped(window.history.state,position),'');
        return;
      }
      event.stopImmediatePropagation();
      const cancelDialog=pending.current!==null;
      if(cancelDialog)close();
      if(next===null||next===position){
        // Entrée antérieure au suivi, ou nouveau lien hash sans état : conserver sa destination
        // puis recréer l'entrée du formulaire. Ne jamais remplacer son URL par celle du formulaire.
        next=position+1;
        window.history.replaceState(stamped(window.history.state,next),'');
        position=next+1;
        window.history.pushState(stamped(null,position),'',event.oldURL);
        if(!cancelDialog)present({kind:'history',url:event.newURL,delta:-1});
      }else{
        const to:Target|null=cancelDialog?null:{kind:'history',url:event.newURL,delta:next-position};
        restoring.current={index:position,target:to};
        window.history.go(position-next);
      }
    };
    const onUnload=(event:BeforeUnloadEvent)=>{if(!dirty.size||leavingApp.current)return;event.preventDefault();event.returnValue='';};
    const onClean=()=>{if(!dirty.size&&pending.current)close();};changes.add(onClean);
    window.addEventListener('popstate',onPop,true);
    window.addEventListener('hashchange',onHash,true);
    window.addEventListener('beforeunload',onUnload);
    let disposed=false,detach:(()=>Promise<void>)|undefined;
    if(Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android'){
      void App.addListener('backButton',({canGoBack})=>{
        if(restoring.current)return;
        if(pending.current){close();return;}
        if(dismissTopOverlay())return;
        if(dirty.size){present({kind:'native',back:canGoBack});return;}
        if(canGoBack)window.history.back();else void App.exitApp().catch(()=>{});
      }).then(handle=>{if(disposed)void handle.remove();else detach=()=>handle.remove();}).catch(()=>{});
    }
    return()=>{disposed=true;changes.delete(onClean);void detach?.();window.removeEventListener('popstate',onPop,true);window.removeEventListener('hashchange',onHash,true);window.removeEventListener('beforeunload',onUnload);};
  },[]);
  const showing=target!==null;
  useEffect(()=>{
    if(!showing||!box.current)return;
    const layer=box.current.closest('.app-leave');
    const siblings=Array.from(layer?.parentElement?.children??[]).filter((el):el is HTMLElement=>el instanceof HTMLElement&&el!==layer);
    const inert=siblings.map(el=>el.inert);siblings.forEach(el=>{el.inert=true;});
    stay.current?.focus();
    const keys=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();close();return;}
      if(event.key!=='Tab')return;
      const buttons=Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);
      const first=buttons[0],last=buttons[buttons.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    };
    const focus=(event:FocusEvent)=>{if(!box.current?.contains(event.target as Node))stay.current?.focus();};
    document.addEventListener('keydown',keys);document.addEventListener('focusin',focus);
    return()=>{document.removeEventListener('keydown',keys);document.removeEventListener('focusin',focus);siblings.forEach((el,i)=>{el.inert=inert[i]??false;});if(opener.current instanceof HTMLElement&&opener.current.isConnected)opener.current.focus();};
  },[showing]);
  const leave=()=>{
    const to=pending.current;close();if(!to)return;
    if(to.kind==='history'){allowed.current=to.url;window.history.go(to.delta);}
    else if(to.back){nativeApproved.current=true;window.history.back();}
    else{leavingApp.current=true;void App.exitApp().catch(()=>{leavingApp.current=false;});}
  };
  if(!target)return null;
  return <FurrixScope className="app-leave">
    <div className="app-leave__backdrop" onClick={close}/>
    <div ref={box} className="app-leave__box" role="alertdialog" aria-modal="true" aria-labelledby="app-leave-title" aria-describedby="app-leave-text">
      <h2 id="app-leave-title">Quitter sans enregistrer ?</h2>
      <p id="app-leave-text">Tes modifications ne sont pas enregistrées. Si tu quittes ce formulaire, elles seront perdues.</p>
      <div className="app-leave__actions"><Button ref={stay} onClick={close}>Rester sur le formulaire</Button><Button variant="quiet" onClick={leave}>Quitter sans enregistrer</Button></div>
    </div>
  </FurrixScope>;
}
