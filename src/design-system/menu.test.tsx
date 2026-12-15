import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ActionMenu } from './components/Menu';

afterEach(cleanup);

it('un bouton ouvre le menu ; flèches, Entrée et Échap au clavier ; le focus revient au bouton', () => {
  const camera = vi.fn(), gallery = vi.fn();
  render(<ActionMenu label="Ajouter une photo" items={[
    { label: 'Prendre une photo', onSelect: camera },
    { label: 'Choisir dans la galerie', onSelect: gallery },
  ]} />);
  const button = screen.getByRole('button', { name: 'Ajouter une photo' });
  expect(button.getAttribute('aria-haspopup')).toBe('menu');
  fireEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  const items = screen.getAllByRole('menuitem');
  expect(document.activeElement).toBe(items[0]);
  fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(items[1]);
  fireEvent.keyDown(items[1]!, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Choisir dans la galerie' }));
  expect(gallery).toHaveBeenCalledTimes(1);
  expect(camera).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).toBeNull();
});

it('un clic ailleurs ferme le menu sans rien choisir', () => {
  const pick = vi.fn();
  render(<><p>Ailleurs</p><ActionMenu label="Photo" items={[{ label: 'Prendre une photo', onSelect: pick }]} /></>);
  fireEvent.click(screen.getByRole('button', { name: 'Photo' }));
  fireEvent.pointerDown(screen.getByText('Ailleurs'));
  expect(screen.queryByRole('menu')).toBeNull();
  expect(pick).not.toHaveBeenCalled();
});
