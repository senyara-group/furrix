import { useEffect, useState } from 'react';

const TEXT_INPUT = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="file"], [type="range"], [type="button"], [type="submit"], [type="reset"], [type="color"])';

/** Le clavier d'un écran tactile occupe au moins un quart de la hauteur : en deçà, c'est une barre d'outils. */
export function keyboardOpen(height: number, tallest: number, typing: boolean) {
  return typing && tallest > 0 && height < tallest * 0.75;
}

/**
 * Clavier virtuel ouvert : un champ de saisie a le focus ET la zone visible a nettement rétréci.
 * Le focus seul ne suffit pas : sur Android, Retour ferme le clavier sans quitter le champ.
 */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) return;
    let tallest = 0;
    const height = () => Math.min(window.innerHeight, window.visualViewport?.height ?? window.innerHeight);
    const update = () => {
      const h = height();
      const typing = !!document.activeElement?.matches?.(TEXT_INPUT);
      // Sans clavier, la hauteur pleine sert de référence (rotation comprise).
      if (!typing || h > tallest) tallest = h;
      setOpen(keyboardOpen(h, tallest, typing));
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);
  return open;
}
