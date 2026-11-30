// Aides de test pour les contrôles maison du design system (liste de choix, calendrier).
import { fireEvent, screen, within } from '@testing-library/react';

type Name = string | RegExp;

/** Ouvre la liste de choix nommée `name` et choisit l'option de valeur `value`. */
export function chooseValue(name: Name, value: string) {
  fireEvent.click(screen.getByRole('combobox', { name }));
  const option = within(screen.getByRole('listbox')).getAllByRole('option').find((o) => o.getAttribute('data-value') === value);
  if (!option) throw new Error(`Option « ${value} » absente de « ${String(name)} »`);
  fireEvent.click(option);
}

/** Textes (ou valeurs) des options d'une liste de choix : l'ouvre puis la referme. */
export function optionsOf(name: Name, attribute: 'text' | 'value' = 'text') {
  const box = screen.getByRole('combobox', { name });
  fireEvent.click(box);
  const values = within(screen.getByRole('listbox')).getAllByRole('option')
    .map((o) => (attribute === 'value' ? o.getAttribute('data-value') : o.textContent));
  fireEvent.click(box);
  return values;
}

const MONTHS = Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(new Date(2000, m, 1)));

/** Ouvre le calendrier nommé `name` et choisit le jour « AAAA-MM-JJ », puis l'heure « HH:MM » si elle est donnée. */
export function pickDate(name: Name, day: string, time?: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  const target = new Date(`${day}T00:00`), wanted = target.getFullYear() * 12 + target.getMonth();
  const dialog = () => screen.getByRole('dialog', { name: / : jour$/ });
  for (let i = 0; i < 48; i++) {
    const [month = '', year = ''] = (within(dialog()).getByText(/\d{4}$/).textContent ?? '').toLocaleLowerCase('fr-FR').split(' ');
    const shown = Number(year) * 12 + MONTHS.indexOf(month);
    if (shown === wanted) break;
    fireEvent.click(within(dialog()).getByRole('button', { name: shown < wanted ? 'Mois suivant' : 'Mois précédent' }));
  }
  const label = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(target);
  fireEvent.click(within(dialog()).getByRole('button', { name: label }));
  if (time) fireEvent.click(within(screen.getByRole('dialog', { name: / : heure$/ })).getByRole('button', { name: time }));
}
