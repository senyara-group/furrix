import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionNotice } from './ConnectionNotice';
import { LeaveGuardHost, useLeaveGuard } from './tools/LeaveGuard';

const setOnline = (value: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value });
const fire = (type: 'online' | 'offline') => act(() => { setOnline(type === 'online'); window.dispatchEvent(new Event(type)); });

afterEach(() => { cleanup(); vi.restoreAllMocks(); setOnline(true); });

describe('indication de coupure réseau', () => {
  it('ne montre rien quand l’appareil est connecté', () => {
    const view = render(<ConnectionNotice onRefresh={vi.fn()} />);
    expect(view.container.textContent).toBe('');
  });

  it('signale la coupure, puis le retour sans rien rejouer automatiquement', () => {
    const refresh = vi.fn();
    render(<ConnectionNotice onRefresh={refresh} />);
    fire('offline');
    expect(screen.getByRole('status').textContent).toMatch(/Connexion perdue\. Certaines actions peuvent échouer/);
    expect(screen.getByRole('status').textContent).toMatch(/n’est pas enregistré/);
    fire('online');
    expect(screen.getByRole('status').textContent).toMatch(/La connexion semble revenue/);
    // Plusieurs signaux de retour : toujours aucun appel tant que la personne ne le demande pas.
    fire('online');
    fire('online');
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser mes informations' }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('affiche la coupure dès l’ouverture si l’appareil est déjà hors ligne, et se ferme', () => {
    setOnline(false);
    render(<ConnectionNotice />);
    expect(screen.getByText(/Connexion perdue/)).toBeTruthy();
    fire('online');
    expect(screen.queryByRole('button', { name: 'Actualiser mes informations' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('retire ses écouteurs en quittant', () => {
    const add = vi.spyOn(window, 'addEventListener'), remove = vi.spyOn(window, 'removeEventListener');
    const view = render(<ConnectionNotice />);
    const added = add.mock.calls.filter(([t]) => t === 'online' || t === 'offline');
    view.unmount();
    for (const [type, listener] of added) expect(remove).toHaveBeenCalledWith(type, listener);
  });

  it('garde la saisie et la confirmation de sortie d’un formulaire', () => {
    function Form() {
      const [text, setText] = useState('');
      useLeaveGuard(text !== '');
      return <label>Message<textarea value={text} onChange={(e) => setText(e.target.value)} /></label>;
    }
    render(<><LeaveGuardHost /><ConnectionNotice onRefresh={vi.fn()} /><Form /></>);
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Brouillon' } });
    fire('offline');
    fire('online');
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Brouillon');
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
