import { useEffect, useRef } from "react";
import { Button, Note, StatusBadge } from "../design-system";
import type { FurrixClient } from "../services/supabaseClient";
import type { PetRow } from "../types/database";
import { PetPhoto } from "../pets/PetPhoto";
import type { PublishLostArgs } from "./types";
import "./AlertPreview.css";

const dateLabel = (value: string) => new Date(value).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const coord = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Ce que verront les membres autorisés, tel que la fiche d'alerte l'affichera : nom et espèce de l'animal,
 * photo copiée (si choisie), commune, zone arrondie, date, description et consignes.
 * L'aperçu ne publie rien, ne copie aucune photo et ne prévient personne : seule « Publier » le fait.
 */
export function AlertPreview({ client, pet, args, withPhoto, busy, onEdit }: {
  client: FurrixClient; pet: PetRow; args: Omit<PublishLostArgs, "p_id" | "p_photo">; withPhoto: boolean; busy: boolean; onEdit: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  const photo = withPhoto && !!pet.photos?.[0];
  return (
    <section className="app-lost-preview" aria-labelledby="lost-preview-title">
      <p className="app-lost-preview__tag">Aperçu · pas encore publié</p>
      <h3 id="lost-preview-title" ref={title} tabIndex={-1}>Ton alerte, telle qu’elle sera vue</h3>
      <div className="app-lost-preview__card">
        <h4>{pet.name}</h4>
        <StatusBadge status="alert">Recherché</StatusBadge>
        {photo ? <PetPhoto client={client} pet={pet} /> : <p className="app-lost-preview__muted">{withPhoto ? "Pas de photo : son profil n’en a pas." : "Pas de photo : tu as choisi de ne pas en copier."}</p>}
        <p>{pet.species} · {args.p_city} · Dernière observation : {dateLabel(args.p_seen)}</p>
        <p className="app-lost-text">{args.p_description}</p>
        {args.p_instructions && <p className="app-lost-text">Consignes : {args.p_instructions}</p>}
        <p>
          Zone approximative : {coord(args.p_lat)}, {coord(args.p_lng)} (arrondie à environ 1 km). Diffusion aux membres abonnés
          à moins de {args.p_radius} km.
        </p>
      </div>
      <Note>
        Rien n’est publié et personne n’est prévenu tant que tu n’as pas choisi « Publier l’alerte locale ». Vérifie qu’aucune adresse ni
        aucun numéro de téléphone n’apparaît dans la description ou les consignes.
      </Note>
      <div className="app-lost-actions">
        <Button type="submit" loading={busy}>Publier l’alerte locale</Button>
        <Button variant="out" disabled={busy} onClick={onEdit}>Modifier la déclaration</Button>
      </div>
    </section>
  );
}
