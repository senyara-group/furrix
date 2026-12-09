import type { ReactNode } from "react";
import { Button, Card, Note, Stack } from "../design-system";
import { safeWebsite, servicePrice, type ProfessionalService } from "./types";

export const speciesLabel: Record<string, string> = {
  chien: "Chiens",
  chat: "Chats",
  autre: "Autres animaux",
};

/** Ce que l'annuaire montre d'une activité : la fiche publiée, ou son aperçu avant enregistrement. */
export type CardContent = {
  bio: string;
  species: string[];
  hours: string;
  accessibility: string;
  phone: string | null;
  website: string | null;
  services: ProfessionalService[];
};

/**
 * Corps de la fiche professionnelle (présentation, prestations, contact), commun à la fiche publiée et à l'aperçu.
 * En aperçu, aucun lien d'appel ni de site n'est actif : les coordonnées sont seulement montrées telles qu'elles s'afficheront.
 */
export function ProfessionalCard({
  profile,
  preview = false,
  directions,
}: {
  profile: CardContent;
  preview?: boolean;
  directions?: ReactNode;
}) {
  const site = profile.website ? safeWebsite(profile.website) : null;
  return (
    <>
      <Note>
        Activité déclarée par son titulaire. Les qualifications n’ont pas été
        vérifiées par Furrix.
      </Note>
      <div className="app-pro-detail">
        <Card>
          <Stack gap={3}>
            <h2>Présentation</h2>
            <p className="app-pro-text">{profile.bio}</p>
            <p>{profile.species.map((s) => speciesLabel[s] ?? s).join(" · ")}</p>
            {profile.hours && (
              <>
                <h3>Horaires</h3>
                <p className="app-pro-text">{profile.hours}</p>
              </>
            )}
            {profile.accessibility && (
              <>
                <h3>Accès et accueil</h3>
                <p className="app-pro-text">{profile.accessibility}</p>
              </>
            )}
          </Stack>
        </Card>
        <Card>
          <Stack gap={3}>
            <h2>Prestations</h2>
            {profile.services.map((s, i) => (
              <div className="app-pro-price" key={i}>
                <span>{s.name}</span>
                <strong>{servicePrice(s)}</strong>
              </div>
            ))}
            <Note>
              Tarifs indicatifs déclarés par l’établissement. Confirme la
              prestation et son montant directement avec lui.
            </Note>
          </Stack>
        </Card>
      </div>
      <Card>
        <Stack gap={3}>
          <h2>Contacter l’établissement</h2>
          <p>
            Tu peux aussi contacter directement l’établissement. Un appel ou
            l’ouverture de son site ne réserve aucun rendez-vous dans Furrix.
          </p>
          {preview ? (
            <ul className="app-pro-preview-contact">
              {profile.phone && <li>Bouton « Appeler {profile.phone} »</li>}
              {site && <li>Bouton « Ouvrir son site » vers {site}</li>}
            </ul>
          ) : (
            <div className="app-pro-actions">
              {profile.phone && (
                <Button
                  as="a"
                  variant="out"
                  href={"tel:" + profile.phone.replace(/[^+0-9]/g, "")}
                >
                  Appeler {profile.phone}
                </Button>
              )}
              {site && (
                <Button
                  as="a"
                  variant="out"
                  href={site}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ouvrir son site
                </Button>
              )}
            </div>
          )}
          {!profile.phone && !site && (
            <Note>
              Aucune coordonnée professionnelle n’a encore été renseignée.
            </Note>
          )}
          {directions}
        </Stack>
      </Card>
    </>
  );
}
