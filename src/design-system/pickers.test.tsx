import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DateField, dayKey, Field, halfHours, Select, Textarea } from './index';

afterEach(() => { cleanup(); vi.useRealTimers(); });
const longDay = (d: Date) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);

function Species({ onChange = vi.fn() }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState('');
  return <Field label="Espèce"><Select value={value} name="species" onChange={(e) => { setValue(e.target.value); onChange(e.target.value); }}>
    <option value="">Choisir</option><option value="chien">Chien</option><option value="chat" disabled>Chat</option><option value="cheval">Cheval</option>
  </Select></Field>;
}

describe('liste de choix maison', () => {
  it('s’ouvre sous le champ, choisit à la souris et renvoie e.target.value', () => {
    const onChange = vi.fn();
    render(<Species onChange={onChange} />);
    const box = screen.getByRole('combobox', { name: 'Espèce' });
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(box);
    expect(box.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('option', { name: 'Chien' }));
    expect(onChange).toHaveBeenCalledWith('chien');
    expect(box.textContent).toBe('Chien');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect((document.querySelector('input[name="species"]') as HTMLInputElement).value).toBe('chien');
  });

  it('se pilote au clavier, saute les choix indisponibles et se ferme avec Échap', () => {
    const onChange = vi.fn();
    render(<Species onChange={onChange} />);
    const box = screen.getByRole('combobox', { name: 'Espèce' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(document.getElementById(box.getAttribute('aria-activedescendant')!)?.textContent).toBe('Cheval');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('cheval');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    // Lettres tapées, liste fermée : choisit directement, comme une liste native.
    for (const key of ['c', 'h', 'i']) fireEvent.keyDown(box, { key });
    expect(onChange).toHaveBeenLastCalledWith('chien');
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('option', { name: 'Chat' }));
    expect(onChange).toHaveBeenLastCalledWith('chien');
  });

  it('reste inerte dans un groupe désactivé', () => {
    render(<fieldset disabled><Species /></fieldset>);
    const box = screen.getByRole('combobox', { name: 'Espèce' }) as HTMLButtonElement;
    expect(box.matches(':disabled')).toBe(true);
  });
});

describe('calendrier maison', () => {
  it('mode jour : bornes incluses, choix direct et « Effacer » quand le champ est facultatif', () => {
    // Date figée en milieu de mois : le calendrier s'ouvre sur le mois de « min », qui doit contenir aujourd'hui.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 18, 10, 0));
    const today = new Date(2026, 10, 18);
    const tomorrow = new Date(2026, 10, 19);
    function Absence() {
      const [value, setValue] = useState('');
      return <Field label="Au" optional><DateField mode="date" label="Au" clearable value={value} min={dayKey(tomorrow)} onChange={setValue} /></Field>;
    }
    render(<Absence />);
    const field = screen.getByRole('button', { name: /^Au/ });
    expect(field.textContent).toContain('Choisir un jour');
    fireEvent.click(field);
    const dialog = screen.getByRole('dialog', { name: 'Au : jour' });
    expect((within(dialog).getByRole('button', { name: longDay(today) }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getByRole('button', { name: 'Mois précédent' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: longDay(tomorrow) }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field.textContent).toContain(String(tomorrow.getDate()));
    fireEvent.click(field);
    fireEvent.click(screen.getByRole('button', { name: 'Effacer' }));
    expect(field.textContent).toContain('Choisir un jour');
  });

  it('mode jour et heure dans le passé : rien après « max », demi-heures proposées', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 14, 10));
    const onChange = vi.fn();
    render(<Field label="Vu pour la dernière fois"><DateField label="Vu pour la dernière fois" value="" max="2026-11-26T14:10" times={halfHours()} onChange={onChange} /></Field>);
    fireEvent.click(screen.getByRole('button', { name: 'Vu pour la dernière fois' }));
    const days = screen.getByRole('dialog', { name: 'Vu pour la dernière fois : jour' });
    expect((within(days).getByRole('button', { name: longDay(new Date(2026, 10, 27)) }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(days).getByRole('button', { name: 'Mois suivant' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(within(days).getByRole('button', { name: longDay(new Date(2026, 10, 26)) }));
    const hours = screen.getByRole('dialog', { name: 'Vu pour la dernière fois : heure' });
    expect(within(hours).getAllByRole('button').filter((b) => /^\d\d:\d\d$/.test(b.textContent ?? ''))).toHaveLength(48);
    expect((within(hours).getByRole('button', { name: '14:30' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(hours).getByRole('button', { name: '14:00' }));
    expect(onChange).toHaveBeenCalledWith('2026-11-26T14:00');
  });
});

describe('zone de texte', () => {
  it('ne se redimensionne pas à la main et suit la hauteur de son contenu', () => {
    render(<Field label="Présentation"><Textarea defaultValue="" /></Field>);
    const area = screen.getByLabelText('Présentation') as HTMLTextAreaElement;
    Object.defineProperty(area, 'scrollHeight', { configurable: true, get: () => 240 });
    fireEvent.input(area, { target: { value: 'Une ligne\nPuis une autre\nEt encore une' } });
    expect(area.style.height).toBe('240px');
  });
});

it('heure précise : bornes respectées, un jour reste disponible après sa dernière demi-heure',()=>{
 const change=vi.fn();
 render(<DateField label="Créneau précis" value="" min="2030-12-02T23:45" max="2030-12-02T23:59" times={halfHours()} allowCustomTime onChange={change}/>);
 fireEvent.click(screen.getByRole('button',{name:'Créneau précis'}));
 const day=screen.getByRole('button',{name:'lundi 2 décembre'}) as HTMLButtonElement;
 expect(day.disabled).toBe(false);fireEvent.click(day);
 const hour=screen.getByLabelText('Heures'),minute=screen.getByLabelText('Minutes');
 fireEvent.change(hour,{target:{value:'23'}});fireEvent.change(minute,{target:{value:'44'}});
 const choose=screen.getByRole('button',{name:'Choisir cette heure'}) as HTMLButtonElement;
 expect(choose.disabled).toBe(true);
 fireEvent.change(minute,{target:{value:'60'}});expect(choose.disabled).toBe(true);
 fireEvent.change(minute,{target:{value:'50'}});expect(choose.disabled).toBe(false);fireEvent.click(choose);
 expect(change).toHaveBeenCalledWith('2030-12-02T23:50');
});
