import { useEffect, useRef } from 'react';
import { Icon } from '../design-system';
import './errorSummary.css';

/** Un champ refusé : `id` est celui du contrôle (ou d'un groupe de choix) dans la page. */
export type FieldProblem = { id: string; label: string; message: string };

/**
 * Amène un champ à l'écran, son étiquette visible sous l'en-tête collant, puis lui donne le focus.
 * Un groupe de choix (sans contrôle propre) donne le focus à sa première option.
 */
export function focusField(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  const control = target.matches('input, select, textarea, button, [tabindex]') ? target
    : target.querySelector<HTMLElement>('input, select, textarea, button, [tabindex]') ?? target;
  const label = [...document.querySelectorAll('label')].find((l) => l.htmlFor === id);
  const anchor = label ?? target.closest('.fx-field') ?? target;
  control.focus({ preventScroll: true });
  // « center » garde l'étiquette sous l'en-tête et loin du clavier virtuel, en bas de l'écran.
  anchor.scrollIntoView?.({ block: 'center' });
}

/**
 * Résumé court après une validation refusée, avec un lien vers chaque champ.
 * À chaque nouvel envoi refusé (`attempt`), le focus va au premier champ en erreur — jamais pendant la frappe.
 */
export function ErrorSummary({ problems, attempt, title = 'Corrige ces informations avant d’enregistrer' }: {
  problems: FieldProblem[]; attempt: number; title?: string;
}) {
  const first = useRef(problems[0]?.id);
  first.current = problems[0]?.id;
  useEffect(() => {
    if (attempt && first.current) focusField(first.current);
  }, [attempt]);
  if (!problems.length) return null;
  return <div className="app-error-summary" role="alert" aria-labelledby="app-error-summary-title">
    <p id="app-error-summary-title" className="app-error-summary__title"><Icon name="warning" size={18} />{title}</p>
    <ul>
      {problems.map((p) => <li key={p.id}>
        <a href={`#${p.id}`} onClick={(e) => { e.preventDefault(); focusField(p.id); }}>{p.label} : {p.message}</a>
      </li>)}
    </ul>
  </div>;
}
