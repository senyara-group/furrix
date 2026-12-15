import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../icons/Icon';
import { useMediaQuery, DESKTOP_QUERY } from '../hooks';
import { cx } from '../utils';
import { Button, type ButtonSize, type ButtonVariant } from './Button';
import './Menu.css';
import { registerOverlayBack } from '../overlayBack';

export type MenuItem = {
  label: string;
  icon?: IconName;
  /** Action à conséquence (retirer, supprimer) : couleur d'alerte. */
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export interface ActionMenuProps {
  /** Libellé du bouton qui ouvre le menu (« Ajouter une photo »). */
  label: ReactNode;
  /** Titre de la feuille d'actions sur téléphone ; le libellé du bouton par défaut. */
  title?: string;
  items: MenuItem[];
  icon?: IconName;
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Un seul bouton pour plusieurs façons de faire la même chose (photo : appareil ou galerie).
 * Ordinateur : menu sous le bouton. Téléphone : feuille d'actions en bas d'écran, avec « Annuler ».
 * Clavier : flèches, Entrée, Échap (le focus revient au bouton). Aucun élément du système.
 */
export function ActionMenu({ label, title, items, icon, variant = 'out', size = 'md', block, loading, disabled, className }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const id = useId();
  const box = useRef<HTMLDivElement>(null), trigger = useRef<HTMLElement>(null), list = useRef<HTMLDivElement>(null);
  const close = (focus = true) => { setOpen(false); if (focus) trigger.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    // Sans défilement : une carte qui masque ses débordements ne doit pas glisser sous le menu.
    list.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    const away = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !list.current?.contains(t)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    const unregister = registerOverlayBack(() => close());
    return () => { document.removeEventListener('pointerdown', away); unregister(); };
  }, [open]);

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const entries = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); entries[(at + 1) % entries.length]?.focus({ preventScroll: true }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); entries[(at - 1 + entries.length) % entries.length]?.focus({ preventScroll: true }); }
    else if (e.key === 'Home') { e.preventDefault(); entries[0]?.focus({ preventScroll: true }); }
    else if (e.key === 'End') { e.preventDefault(); entries[entries.length - 1]?.focus({ preventScroll: true }); }
    else if (e.key === 'Tab') close(false);
  };
  const pick = (item: MenuItem) => { close(); item.onSelect(); };
  // Téléphone : la feuille est posée au niveau de la page, hors des cartes qui coupent leurs débordements.
  const menuList = <div ref={list} id={id} role="menu" aria-label={title ?? (typeof label === 'string' ? label : undefined)}
        className={cx('fx-menu__list', desktop ? 'fx-menu__list--pop' : 'fx-menu__list--sheet')} onKeyDown={keys}>
        {!desktop && title ? <p className="fx-menu__title" aria-hidden="true">{title}</p> : null}
        {items.map((item) => <button key={item.label} type="button" role="menuitem" disabled={item.disabled}
          className={cx('fx-menu__item', item.danger && 'fx-menu__item--danger')} onClick={() => pick(item)}>
          {item.icon ? <Icon name={item.icon} size={20} /> : null}<span>{item.label}</span>
        </button>)}
        {!desktop && <button type="button" role="menuitem" className="fx-menu__item fx-menu__item--cancel" onClick={() => close()}>Annuler</button>}
      </div>;

  return <div className={cx('fx-menu', block && 'fx-menu--block', className)} ref={box}>
    <Button ref={trigger} variant={variant} size={size} block={block} icon={icon} iconRight="chevronDown" loading={loading}
      disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen((o) => !o)}>{label}</Button>
    {open ? (desktop ? menuList : createPortal(<div className="fx-scope fx-menu__layer">
      <div className="fx-menu__backdrop" aria-hidden="true" onClick={() => close()} />{menuList}
    </div>, document.body)) : null}
  </div>;
}
