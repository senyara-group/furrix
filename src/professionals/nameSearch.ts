import type { Professional } from "./types";

/** Minuscules sans accents ni ponctuation : « Clinique Vétérinaire » = « clinique veterinaire ». */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Filtre local par nom d'établissement ou de service, sur les résultats déjà chargés (ville, catégorie, rayon).
 * Chaque mot doit apparaître dans le nom de l'établissement ou dans le nom d'un de ses services ; l'ordre (distance) est conservé.
 */
export function matchProfessionals(list: Professional[], query: string): Professional[] {
  const words = fold(query).split(" ").filter(Boolean);
  if (!words.length) return list;
  return list.filter((p) => {
    const text = fold([p.name, ...p.services.map((s) => s.name)].join(" "));
    return words.every((w) => text.includes(w));
  });
}
