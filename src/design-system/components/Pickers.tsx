import {
  Children, forwardRef, isValidElement, useEffect, useId, useImperativeHandle, useRef, useState,
  type ButtonHTMLAttributes, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode,
} from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../utils';

/* ───────── Liste de choix ───────── */

type Option = { value: string; label: ReactNode; text: string; disabled: boolean };
const textOf = (node: ReactNode): string =>
  typeof node === 'string' || typeof node === 'number' ? String(node)
    : Array.isArray(node) ? node.map(textOf).join('')
    : isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
/** Les `<option>` passées en enfants, comme pour une liste native (fragments et tableaux compris). */
function readOptions(children: ReactNode): Option[] {
  const out: Option[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>;
    if (el.type === 'option') out.push({ value: String(el.props.value ?? textOf(el.props.children)), label: el.props.children, text: textOf(el.props.children), disabled: !!el.props.disabled });
    else out.push(...readOptions(el.props.children));
  });
  return out;
}

export interface SelectProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'value' | 'defaultValue' | 'type' | 'children'> {
  value?: string | number;
  defaultValue?: string | number;
  /** Même forme qu'une liste native : `e.target.value`. */
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  name?: string;
  required?: boolean;
  /** Des `<option value="…">Libellé</option>`, comme une liste native. */
  children?: ReactNode;
}

/**
 * Liste de choix dessinée par Furrix (pas le menu du système) : un champ de 52 px qui ouvre une liste sous lui.
 * Clavier : flèches, Début/Fin, Entrée ou Espace pour choisir, Échap pour fermer, première lettre pour aller à un choix.
 * Garde l'interface d'une liste native (`value`, `onChange(e)`, `<option>`), à placer dans un `Field`.
 */
export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select(
  { value, defaultValue, onChange, name, required, children, className, disabled, onKeyDown, onBlur, ...rest }, ref,
) {
  const options = readOptions(children);
  const [own, setOwn] = useState(() => String(defaultValue ?? options[0]?.value ?? ''));
  const current = value !== undefined ? String(value) : own;
  const index = Math.max(0, options.findIndex((o) => o.value === current));
  const shown = options[index];
  const [open, setOpen] = useState(false), [up, setUp] = useState(false), [active, setActive] = useState(index);
  const button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();
  useImperativeHandle(ref, () => button.current!);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const enabled = (i: number) => !!options[i] && !options[i]!.disabled;
  const step = (from: number, dir: 1 | -1) => { for (let i = from + dir; i >= 0 && i < options.length; i += dir) if (enabled(i)) return i; return from; };
  const show = () => {
    // Ouvre vers le haut quand la place manque sous le champ (bas d'écran, clavier du téléphone).
    const rect = button.current?.getBoundingClientRect();
    setUp(!!rect && window.innerHeight - rect.bottom < 280 && rect.top > window.innerHeight - rect.bottom);
    setActive(index); setOpen(true);
  };
  const choose = (i: number) => {
    const o = options[i];
    setOpen(false);
    if (!o || o.disabled) return;
    if (o.value !== current) {
      if (value === undefined) setOwn(o.value);
      const target = { value: o.value, name: name ?? '' };
      onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
    }
  };
  const keys = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || disabled) return;
    const k = e.key;
    if (!open) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { e.preventDefault(); show(); }
    } else if (k === 'ArrowDown') { e.preventDefault(); setActive((a) => step(a, 1)); }
    else if (k === 'ArrowUp') { e.preventDefault(); setActive((a) => step(a, -1)); }
    else if (k === 'Home') { e.preventDefault(); setActive(step(-1, 1)); }
    else if (k === 'End') { e.preventDefault(); setActive(step(options.length, -1)); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(active); }
    else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (k === 'Tab') choose(active);
    if (k.length === 1 && k !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Saisie au clavier : va au premier choix qui commence par les lettres tapées.
      const now = Date.now(), t = typed.current;
      t.text = (now - t.at < 700 ? t.text : '') + k.toLocaleLowerCase('fr-FR'); t.at = now;
      const from = open ? active : index;
      const order = [...options.keys()].map((i) => (from + 1 + i) % options.length);
      const hit = order.find((i) => enabled(i) && options[i]!.text.toLocaleLowerCase('fr-FR').startsWith(t.text));
      if (hit !== undefined) { if (open) setActive(hit); else choose(hit); }
    }
  };

  return <div className={cx('fx-selectbox', open && 'fx-selectbox--open')} ref={box}>
    <button ref={button} type="button" role="combobox" className={cx('fx-input', 'fx-select', className)} disabled={disabled}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-required={required || undefined}
      aria-activedescendant={open ? `${listId}-${active}` : undefined}
      onClick={() => (open ? setOpen(false) : show())} onKeyDown={keys}
      onBlur={(e) => { onBlur?.(e); if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false); }} {...rest}>
      <span className={cx('fx-select__value', !shown?.value && 'fx-select__value--empty')}>{shown?.label}</span>
    </button>
    {name ? <input type="hidden" name={name} value={current} /> : null}
    <ul ref={list} id={listId} role="listbox" className={cx('fx-select__list', up && 'fx-select__list--up')} hidden={!open} tabIndex={-1}>
      {options.map((o, i) => <li key={o.value + i} id={`${listId}-${i}`} data-index={i} data-value={o.value} role="option" aria-selected={i === index}
        aria-disabled={o.disabled || undefined} className={cx('fx-select__opt', i === active && 'fx-select__opt--active')}
        onPointerDown={(e) => e.preventDefault()} onMouseEnter={() => !o.disabled && setActive(i)}
        onClick={() => { choose(i); button.current?.focus(); }}>
        <span>{o.label}</span>{i === index ? <Icon name="check" size={18} /> : null}
      </li>)}
    </ul>
  </div>;
});

/* ───────── Calendrier ───────── */

const pad = (n: number) => String(n).padStart(2, '0');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** « AAAA-MM-JJ » à l'heure locale. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Heures pleines de 8 h à 19 h (rendez-vous de journée). */
export const DAY_HOURS: readonly string[] = Array.from({ length: 12 }, (_, i) => `${pad(8 + i)}:00`);
/** Demi-heures, de `from` à `to` heures incluses (toute la journée par défaut). */
export const halfHours = (from = 0, to = 23): string[] => Array.from({ length: (to - from + 1) * 2 }, (_, i) => `${pad(from + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', o);
const parse = (s: string | undefined) => {
  if (!s) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00` : s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const label = (s: string, mode: 'date' | 'datetime') => {
  const d = parse(s)!;
  return mode === 'date'
    ? cap(fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(d))
    : cap(fmt({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d));
};

export interface DateFieldProps {
  /** « AAAA-MM-JJ » (jour) ou « AAAA-MM-JJTHH:MM » (jour et heure), heure locale ; vide si rien n'est choisi. */
  value: string;
  onChange: (value: string) => void;
  /** Nom du champ : étiquette du bouton hors `Field` et titre du calendrier. */
  label: string;
  mode?: 'date' | 'datetime';
  /** Bornes incluses, au même format que `value`. */
  min?: string;
  max?: string;
  /** Heures proposées (« HH:MM »), en mode jour et heure. */
  times?: readonly string[];
  /** Permet aussi de saisir une heure à la minute, sans limiter les horaires professionnels. */
  allowCustomTime?: boolean;
  placeholder?: string;
  /** Propose « Effacer » quand une valeur est choisie (champ facultatif). */
  clearable?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  className?: string;
}

/**
 * Calendrier Furrix : le champ ouvre un calendrier sous lui (le jour, puis l'heure en mode jour et heure).
 * Remplace les sélecteurs de date du système. Dans un `Field`, l'étiquette est reliée par `id`.
 */
export function DateField({
  value, onChange, label: name, mode = 'datetime', min, max, times = DAY_HOURS, allowCustomTime = false, placeholder, clearable, disabled, id, className,
  'aria-describedby': describedBy, 'aria-invalid': invalid,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(''), [minutes, setMinutes] = useState('');
  const hoursId = useId(), minutesId = useId();
  const box = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const lo = parse(min), hi = parse(max), current = parse(value);
  const start = current ?? (lo && lo > today ? lo : hi && hi < today ? hi : today);
  const [month, setMonth] = useState(() => new Date(start.getFullYear(), start.getMonth(), 1));
  const [picked, setPicked] = useState(() => dayKey(start));
  const [step, setStep] = useState<'day' | 'hour'>('day');
  // Un jour n'apparaît choisi qu'une fois une valeur choisie, ou cliqué pendant ce choix.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  // À l'ouverture et à chaque étape, le focus va au choix courant (ou au premier possible).
  useEffect(() => {
    if (!open) return;
    const all = [...(panel.current?.querySelectorAll<HTMLButtonElement>('.fx-cal__day:not([disabled]), .fx-cal__hour:not([disabled])') ?? [])];
    // Date passée (seulement une borne haute) : l'heure utile est la plus récente, en fin de liste.
    const el = panel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]:not([disabled])')
      ?? panel.current?.querySelector<HTMLButtonElement>('[data-today]:not([disabled])')
      ?? (step === 'hour' && max && !min ? all[all.length - 1] : all[0]);
    el?.focus?.({ preventScroll: true });
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [open, step, max, min]);

  const okTime = (t: Date) => (!lo || t >= lo) && (!hi || t <= hi);
  const customDay = (d: Date) => {
    const from = d.getTime(), to = new Date(d.getFullYear(), d.getMonth(), d.getDate()+1).getTime();
    const candidate = new Date(Math.ceil(Math.max(from, lo?.getTime() ?? from)/60_000)*60_000);
    return candidate.getTime() < to && okTime(candidate);
  };
  const okDay = (d: Date) => mode === 'date'
    ? (!min || dayKey(d) >= min.slice(0, 10)) && (!max || dayKey(d) <= max.slice(0, 10))
    : allowCustomTime ? customDay(d) : times.some((h) => okTime(new Date(`${dayKey(d)}T${h}`)));
  const toggle = () => {
    if (!open) { const d = current ?? start; setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setPicked(dayKey(d)); setHours(current ? pad(current.getHours()) : ''); setMinutes(current ? pad(current.getMinutes()) : ''); }
    setStep('day'); setTouched(false); setOpen((o) => !o);
  };
  const done = (v: string) => { onChange(v); setOpen(false); trigger.current?.focus(); };
  const lead = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  const first = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
  const shown = current ? label(value, mode) : placeholder ?? (mode === 'date' ? 'Choisir un jour' : 'Choisir un jour et une heure');
  const pickedDate = new Date(`${picked}T00:00`);
  const customSlot = `${picked}T${pad(Number(hours))}:${pad(Number(minutes))}`;
  const customDate = new Date(customSlot);
  const customOk = /^\d{1,2}$/.test(hours) && /^\d{1,2}$/.test(minutes)
    && Number(hours)<24 && Number(minutes)<60 && customDate.getHours()===Number(hours)
    && customDate.getMinutes()===Number(minutes) && okTime(customDate);
  const footer = clearable && value ? <button type="button" className="fx-cal__clear" onClick={() => done('')}>Effacer</button> : null;

  return <div className={cx('fx-datefield', className)} ref={box}>
    <button ref={trigger} type="button" id={id} className="fx-input fx-datefield__btn" disabled={disabled}
      aria-label={id ? undefined : name} aria-describedby={describedBy} aria-invalid={invalid}
      aria-expanded={open} aria-haspopup="dialog" onClick={toggle}>
      <Icon name="calendar" size={18} />
      <span className={current ? 'fx-num' : 'fx-datefield__placeholder'}>{shown}</span>
    </button>
    {open && step === 'hour' ? <div ref={panel} className="fx-cal" role="dialog" aria-label={`${name} : heure`}>
      <div className="fx-cal__head">
        <button type="button" className="fx-cal__nav" aria-label="Changer de jour" onClick={() => setStep('day')}>‹</button>
        <b>{cap(fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(pickedDate))}</b>
        <span className="fx-cal__spacer" aria-hidden="true" />
      </div>
      <p className="fx-cal__label">Choisis l’heure</p>
      {allowCustomTime && <div className="fx-cal__custom">
        <label htmlFor={hoursId}>Heures<input id={hoursId} className="fx-input fx-num" type="number" inputMode="numeric" min={0} max={23} step={1} value={hours} disabled={disabled} onChange={e=>setHours(e.target.value)} /></label>
        <label htmlFor={minutesId}>Minutes<input id={minutesId} className="fx-input fx-num" type="number" inputMode="numeric" min={0} max={59} step={1} value={minutes} disabled={disabled} onChange={e=>setMinutes(e.target.value)} /></label>
        <button type="button" className="fx-cal__clear" disabled={disabled || !customOk} onClick={()=>done(customSlot)}>Choisir cette heure</button>
      </div>}
      <div className="fx-cal__hours" role="group" aria-label="Heure">
        {times.map((h) => { const slot = `${picked}T${h}`; return <button key={h} type="button" className="fx-cal__hour fx-num"
          aria-pressed={value === slot} disabled={!okTime(new Date(slot))} onClick={() => done(slot)}>{h}</button>; })}
      </div>
      {footer}
    </div> : open ? <div ref={panel} className="fx-cal" role="dialog" aria-label={`${name} : jour`}>
      <div className="fx-cal__head">
        <button type="button" className="fx-cal__nav" aria-label="Mois précédent" disabled={!!lo && month <= first(lo)}
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
        <b>{cap(fmt({ month: 'long', year: 'numeric' }).format(month))}</b>
        <button type="button" className="fx-cal__nav" aria-label="Mois suivant" disabled={!!hi && month >= first(hi)}
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
      </div>
      <div className="fx-cal__grid" role="group" aria-label="Jour">
        {WEEKDAYS.map((w, i) => <span key={i} className="fx-cal__wd" aria-hidden="true">{w}</span>)}
        {cells.map((d, i) => d ? <button key={i} type="button" className="fx-cal__day fx-num"
          aria-pressed={mode === 'date' ? value === dayKey(d) : (!!current || touched) && dayKey(d) === picked}
          aria-label={fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(d)}
          data-today={dayKey(d) === dayKey(today) || undefined} disabled={!okDay(d)}
          onClick={() => { if (mode === 'date') done(dayKey(d)); else { setPicked(dayKey(d)); setTouched(true); setStep('hour'); } }}>{d.getDate()}</button>
          : <span key={i} />)}
      </div>
      {footer}
    </div> : null}
  </div>;
}
