import { useEffect, useRef, useState } from "react";
import { Alert, Button, Loading, Note } from "../../design-system";
/** Chargement annulé logiquement quand on quitte l’écran ; reprise explicite en cas d’échec. */
/**
 * Lecture serveur d'un écran. Une actualisation (`reload`) garde les données affichées jusqu'à la réponse :
 * l'écran ne se démonte pas, et un échec (réseau coupé) laisse visible ce qui était chargé, avec `error`.
 * Seul un changement de dépendances (autre compte, autre demande) repart de zéro.
 */
export function useRemote<T>(load: () => Promise<T>, dependencies: unknown[]) {
  const [data, setData] = useState<T>(),
    [error, setError] = useState(""),
    [version, setVersion] = useState(0);
  const loaded = useRef<unknown[] | null>(null);
  useEffect(() => {
    let current = true;
    const same = loaded.current !== null && loaded.current.length === dependencies.length
      && loaded.current.every((d, i) => Object.is(d, dependencies[i]));
    if (!same) setData(undefined);
    loaded.current = dependencies;
    setError("");
    void load()
      .then((value) => {
        if (current) setData(value);
      })
      .catch(() => {
        if (current)
          setError(
            "Le chargement a échoué. Vérifie ta connexion puis réessaie.",
          );
      });
    return () => {
      current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- dépendances transmises par l'appelant ; load est volontairement figé
  }, [...dependencies, version]);
  return { data, error, reload: () => setVersion((v) => v + 1) };
}
export function RemoteState({
  error,
  reload,
}: {
  error: string;
  reload: () => void;
}) {
  return error ? (
    <Alert
      tone="err"
      title={error}
      actions={
        <Button variant="out" onClick={reload}>
          Réessayer
        </Button>
      }
    />
  ) : (
    <Loading label="Chargement des rendez-vous…" />
  );
}
export const mutationError = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "L’action n’a pas pu être confirmée. Actualise avant de réessayer.";
export function AppointmentNotice() {
  return (
    <Note>
      Une demande attend la confirmation de l’établissement. Furrix n’encaisse
      aucun paiement. Le tarif affiché est indicatif, à confirmer directement
      avec l’établissement.
    </Note>
  );
}
