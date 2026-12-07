import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelpPage, searchTopics, topics } from './Help';
import { fold, helpHref, readHelpTopic } from './helpLinks';
import { HelpLink } from './HelpLink';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});
const titles = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const frame = () => act(async () => { await new Promise((r) => window.requestAnimationFrame(() => r(null))); });

describe('recherche dans l’aide', () => {
  it('ignore accents et majuscules, et exige tous les mots tapés', () => {
    expect(fold('Créneau ÉTAPE')).toBe('creneau etape');
    expect(searchTopics('CRENEAUX').map((t) => t.id)).toEqual(['rendez-vous', 'services']);
    expect(searchTopics('créneaux publiés').map((t) => t.id)).toEqual(['rendez-vous']);
    expect(searchTopics('   ')).toHaveLength(topics.length);
  });

  it('filtre les rubriques, annonce le nombre de résultats et se vide', () => {
    render(<HelpPage />);
    const box = screen.getByRole('searchbox', { name: 'Rechercher dans l’aide' });
    fireEvent.change(box, { target: { value: 'disparition' } });
    expect(titles()).toEqual(['Déclarer un animal perdu']);
    expect(screen.getByRole('status').textContent).toBe('1 rubrique correspond à « disparition ».');
    expect(screen.queryByRole('navigation', { name: 'Rubriques de l’aide' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
    expect(titles()).toHaveLength(topics.length);
    expect(document.activeElement).toBe(box);
  });

  it('affiche un état clair sans résultat, et Échap vide la recherche', () => {
    render(<HelpPage />);
    const box = screen.getByRole('searchbox', { name: 'Rechercher dans l’aide' });
    fireEvent.change(box, { target: { value: 'remboursement' } });
    expect(screen.getByRole('heading', { name: 'Aucune rubrique ne correspond' })).toBeTruthy();
    expect(screen.getByText(/Rien ne correspond à « remboursement »/)).toBeTruthy();
    expect(titles().filter((t) => t !== 'Aucune rubrique ne correspond')).toEqual([]);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect((box as HTMLInputElement).value).toBe('');
    expect(titles()).toHaveLength(topics.length);
  });
});

describe('arrivée sur une rubrique', () => {
  it('lit la rubrique de l’adresse et ignore une valeur inconnue', () => {
    expect(readHelpTopic(helpHref('suivi'))).toBe('suivi');
    expect(readHelpTopic('#/aide?rubrique=https://exemple.fr')).toBeNull();
    expect(helpHref()).toBe('#/aide');
  });

  it('ouvre directement la rubrique demandée, titre en focus, même après une recherche', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.history.replaceState(null, '', '/' + helpHref('services'));
    render(<HelpPage />);
    await frame();
    const title = screen.getByRole('heading', { level: 2, name: 'Proposer mes services' });
    expect(document.activeElement).toBe(title);
    expect(scroll).toHaveBeenCalled();
    const index = screen.getByRole('navigation', { name: 'Rubriques de l’aide' });
    expect(within(index).getByRole('link', { name: 'Proposer mes services' }).getAttribute('aria-current')).toBe('location');

    // Une recherche en cours est vidée quand on choisit une autre rubrique.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'perdu' } });
    act(() => {
      window.history.pushState(null, '', helpHref('perdu'));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await frame();
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Déclarer un animal perdu' }));
  });

  it('les liens contextuels mènent à la bonne rubrique', () => {
    render(<HelpLink topic="trouver-garde">Aide : trouver une garde</HelpLink>);
    expect(screen.getByRole('link', { name: 'Aide : trouver une garde' }).getAttribute('href')).toBe('#/aide?rubrique=trouver-garde');
  });

  it('n’annonce ni remboursement, ni paiement actif, ni garantie d’import dans l’agenda', () => {
    const text = fold(topics.map((t) => [t.title, ...t.steps].join(' ')).join(' '));
    expect(text).not.toMatch(/rembours|paiement|payer|garanti|commission|frais|€/);
  });
});
