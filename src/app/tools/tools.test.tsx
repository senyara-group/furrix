import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarButton, DirectionsLink, ShareLinks } from './DeviceActions';
import { HelpPage, topics } from './Help';
import { LeaveGuardHost, useLeaveGuard } from './LeaveGuard';
import { directionsHref, icsFile } from '../../platform/deviceActions';
import { furrixLink } from '../../platform/links';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'clipboard');
  window.history.replaceState(null, '', '/');
});

describe('agenda', () => {
  const event = {
    uid: 'rendez-vous-42', title: 'Rendez-vous : Toilettage; complet, chien', starts: '2026-12-10T09:30:00+01:00', ends: '2026-12-10T10:15:00+01:00',
    location: 'Lille', description: 'Ligne 1\nLigne 2', url: furrixLink('#/services?vue=rendez-vous&rendezvous=42'),
  };
  it('produit un événement iCalendar aux horaires UTC exacts, échappé et plié', () => {
    const ics = icsFile(event, new Date('2026-12-01T08:00:00Z'));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART:20261210T083000Z\r\n');
    expect(ics).toContain('DTEND:20261210T091500Z\r\n');
    expect(ics).toContain('DTSTAMP:20261201T080000Z\r\n');
    expect(ics).toContain('UID:rendez-vous-42@furrix.fr\r\n');
    expect(ics).toContain('SUMMARY:Rendez-vous : Toilettage\\; complet\\, chien\r\n');
    expect(ics).toContain('DESCRIPTION:Ligne 1\\nLigne 2\r\n');
    expect(ics).toContain('LOCATION:Lille\r\n');
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    // L'URL longue est pliée puis se recompose à la lecture.
    expect(ics.replace(/\r\n /g, '')).toContain('URL:https://furrix.fr/#/services?vue=rendez-vous&rendezvous=42');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('échappe aussi un retour chariot isolé dans un titre',()=>{
    const ics=icsFile({...event,title:'Première ligne\rSeconde ligne'});
    expect(ics).toContain('SUMMARY:Première ligne\\nSeconde ligne\r\n');
  });
  it('télécharge le fichier sur le web et le dit', async () => {
    const created = vi.fn(() => 'blob:agenda');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<CalendarButton event={event} filename="furrix-rendez-vous" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter à mon agenda' }));
    expect(await screen.findByText(/Fichier d’agenda téléchargé/)).toBeTruthy();
    expect(click).toHaveBeenCalledTimes(1);
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe('furrix-rendez-vous.ics');
    expect(link.href).toBe('blob:agenda');
  });
});

describe('itinéraire', () => {
  it('ouvre la navigation vers la commune, sans demander la position, et précise que seule la commune est connue', () => {
    render(<DirectionsLink city="Lille" detail="l’adresse exacte se confirme avec l’établissement." />);
    const link = screen.getByRole('link', { name: 'Itinéraire vers Lille' });
    expect(link.getAttribute('href')).toBe('https://www.google.com/maps/dir/?api=1&destination=Lille');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.getByText(/Seule la commune est connue/)).toBeTruthy();
    expect(directionsHref('Saint-Étienne')).toContain('destination=Saint-%C3%89tienne');
  });
  it('ne montre rien sans commune', () => {
    const view = render(<DirectionsLink city=" " detail="" />);
    expect(view.container.textContent).toBe('');
  });
});

describe('partage d’une fiche', () => {
  const url = furrixLink('#/garde?vue=fiche&gardien=abc');
  it('partage par le téléphone, et dit clairement quand le partage est annulé ou échoue', async () => {
    const share = vi.fn()
      .mockRejectedValueOnce(new DOMException('annulé', 'AbortError'))
      .mockRejectedValueOnce(new Error('refus'))
      .mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    render(<ShareLinks title="Alex, gardien sur Furrix" url={url} label="Lien de la fiche" what="cette fiche" />);
    fireEvent.click(screen.getByRole('button', { name: 'Partager' }));
    expect(await screen.findByText('Partage annulé : rien n’a été envoyé.')).toBeTruthy();
    expect(screen.queryByLabelText('Lien de la fiche')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Partager' }));
    expect(await screen.findByText(/Le partage n’a pas abouti/)).toBeTruthy();
    expect((screen.getByLabelText('Lien de la fiche') as HTMLInputElement).value).toBe('https://furrix.fr/#/garde?vue=fiche&gardien=abc');
    fireEvent.click(screen.getByRole('button', { name: 'Partager' }));
    await vi.waitFor(() => expect(share).toHaveBeenLastCalledWith({ title: 'Alex, gardien sur Furrix', url }));
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('sans partage du navigateur : seulement « Copier le lien », avec copie manuelle si elle échoue', async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error('permission')).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } });
    render(<ShareLinks title="Cabinet" url={url} label="Lien de la fiche" what="cette fiche" />);
    expect(screen.queryByRole('button', { name: 'Partager' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copier le lien' }));
    expect(await screen.findByText('Copie le lien ci-dessous pour partager cette fiche.')).toBeTruthy();
    expect(screen.queryByText('Lien copié.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copier le lien' }));
    expect(await screen.findByText('Lien copié.')).toBeTruthy();
    expect(write).toHaveBeenLastCalledWith(url);
    expect(screen.getByText(/membres connectés autorisés à la bêta/)).toBeTruthy();
  });
});

describe('sortie d’un formulaire modifié', () => {
  function Form() {
    const [value, setValue] = useState('');
    useLeaveGuard(value !== '');
    return <label>Prénom<input value={value} onChange={(e) => setValue(e.target.value)} /></label>;
  }
  function App() {
    const [route, setRoute] = useState(window.location.hash);
    // Le routeur de l'application écoute aussi les changements d'adresse.
    useEffect(() => { const read=()=>setRoute(window.location.hash);window.addEventListener('hashchange',read);return()=>window.removeEventListener('hashchange',read); },[]);
    return <><LeaveGuardHost />{route === '#/compte' ? <Form /> : <p>Accueil</p>}</>;
  }
  const go = (hash: string) => act(() => {
    const oldURL = window.location.href;
    window.history.pushState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }));
  });

  it('laisse partir sans question quand rien n’a changé', () => {
    window.history.replaceState(null, '', '/#/compte');
    render(<App />);
    go('#/accueil');
    expect(screen.getByText('Accueil')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('avertit, garde la saisie si l’on reste, et part seulement sur confirmation', async () => {
    window.history.replaceState(null, '', '/#/compte');
    render(<App />);
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alex' } });
    go('#/accueil');
    const dialog = screen.getByRole('alertdialog', { name: 'Quitter sans enregistrer ?' });
    expect(window.location.hash).toBe('#/compte');
    expect((screen.getByLabelText('Prénom') as HTMLInputElement).value).toBe('Alex');
    expect(document.activeElement?.textContent).toBe('Rester sur le formulaire');
    fireEvent.click(screen.getByRole('button', { name: 'Rester sur le formulaire' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect((screen.getByLabelText('Prénom') as HTMLInputElement).value).toBe('Alex');
    expect(dialog.isConnected).toBe(false);

    go('#/accueil');
    fireEvent.click(screen.getByRole('button', { name: 'Quitter sans enregistrer' }));
    expect(await screen.findByText('Accueil')).toBeTruthy();
    expect(window.location.hash).toBe('#/accueil');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('demande confirmation avant de fermer la page, sans rien enregistrer', () => {
    window.history.replaceState(null, '', '/#/compte');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<App />);
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alex' } });
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe('aide', () => {
  it('explique les cinq parcours avec un lien vers chaque écran', () => {
    render(<HelpPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Comment faire ?' })).toBeTruthy();
    for (const t of topics) expect(screen.getByRole('heading', { level: 2, name: t.title })).toBeTruthy();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining(['#/garde?vue=profil', '#/services?vue=profil', '#/garde?vue=mes-gardes', '#/services?vue=rendez-vous', '#/messages', '#/animaux-perdus?vue=new']));
    // Rien sur des conditions commerciales.
    expect(document.body.textContent).not.toMatch(/commission|frais|prix|abonnement|€/i);
  });
});
