import type { FurrixClient } from "../services/supabaseClient";
import { AppError, toDataError } from "../services/errors";
import { uploadPetPhoto } from "../services/petPhotos";
import { downloadPrivatePetPhoto } from "../pets/privatePhotos";
import type { PetRow } from "../types/database";
import type { LostForm, PublishLostArgs } from "./types";
import { cityTextError } from "../places/cities";

export type LostField = "petId" | "city" | "seenAt" | "radius" | "latitude" | "longitude" | "description" | "instructions";
/**
 * Les règles de validation, champ par champ, dans l'ordre du formulaire : la même source sert au résumé
 * des erreurs et au refus avant envoi. Le serveur vérifie à nouveau.
 */
export function lostFormProblems(values: LostForm, now = Date.now()): { field: LostField; message: string }[] {
  const list: { field: LostField; message: string }[] = [];
  const lat = Number(values.latitude), lng = Number(values.longitude), date = new Date(values.seenAt), radius = Number(values.radius);
  if (!values.petId) list.push({ field: "petId", message: "Choisis ton animal." });
  const city = values.city.trim();
  if (!city) list.push({ field: "city", message: "Indique la ville ou commune." });
  else if (city.length > 80) list.push({ field: "city", message: "80 caractères au plus." });
  else { const problem = cityTextError(values.city); if (problem) list.push({ field: "city", message: problem }); }
  if (!Number.isFinite(date.getTime()) || date.getTime() > now + 5 * 60_000)
    list.push({ field: "seenAt", message: "Indique une date passée pour la dernière observation." });
  if (!Number.isInteger(radius) || radius < 1 || radius > 50) list.push({ field: "radius", message: "Choisis un rayon entre 1 et 50 km." });
  if (!values.latitude.trim() || !Number.isFinite(lat) || Math.abs(lat) > 90)
    list.push({ field: "latitude", message: "Indique une latitude entre -90 et 90, ou utilise une des aides de position." });
  if (!values.longitude.trim() || !Number.isFinite(lng) || Math.abs(lng) > 180)
    list.push({ field: "longitude", message: "Indique une longitude entre -180 et 180, ou utilise une des aides de position." });
  if (!values.description.trim()) list.push({ field: "description", message: "Décris ton animal et ses signes distinctifs." });
  else if (values.description.trim().length > 1500) list.push({ field: "description", message: "1 500 caractères au plus." });
  if (values.instructions.length > 500) list.push({ field: "instructions", message: "500 caractères au plus." });
  return list;
}

/** Validation avant toute requête, dont la copie de la photo. Le serveur vérifie à nouveau. */
export function validateLostForm(
  values: LostForm,
  now = Date.now(),
): Omit<PublishLostArgs, "p_id" | "p_photo"> {
  const problems = lostFormProblems(values, now);
  if (problems.length) throw new AppError("validation", problems[0]!.message);
  const lat = Number(values.latitude),
    lng = Number(values.longitude),
    date = new Date(values.seenAt),
    radius = Number(values.radius);
  return {
    p_pet: values.petId,
    p_city: values.city.trim(),
    p_lat: Math.round(lat * 100) / 100,
    p_lng: Math.round(lng * 100) / 100,
    p_seen: date.toISOString(),
    p_description: values.description.trim(),
    p_instructions: values.instructions.trim(),
    p_radius: radius,
  };
}
/** Copie indépendante du portrait : remplacer la photo du profil ne casse pas l'alerte. */
export async function snapshotLostPhoto(
  client: FurrixClient,
  pet: PetRow,
  alertId: string,
) {
  const source = pet.photos?.[0];
  if (!source) return undefined;
  const blob = await downloadPrivatePetPhoto(
    client,
    pet.owner_id,
    pet.id,
    source,
  );
  return uploadPetPhoto(client, {
    userId: pet.owner_id,
    petId: alertId,
    file: blob,
  });
}
export async function publishLost(client: FurrixClient, args: PublishLostArgs) {
  const { data, error } = await client.rpc("publish_lost_alert", args);
  if (error) throw toDataError(error);
  return data;
}
export async function listLost(
  client: FurrixClient,
  city = "",
  after?: string,
  id?: string,
) {
  const { data, error } = await client.rpc("list_lost_alerts", {
    ...(city.trim() ? { p_city: city.trim() } : {}),
    ...(after ? { p_after: after } : {}),
    ...(id ? { p_id: id } : {}),
    p_limit: 30,
  });
  if (error) throw toDataError(error);
  return data ?? [];
}
export async function updateLost(
  client: FurrixClient,
  id: string,
  description: string,
  instructions: string,
  status: "lost" | "found" | "closed",
) {
  const { error } = await client.rpc("update_lost_alert", {
    p_id: id,
    p_description: description,
    p_instructions: instructions,
    p_status: status,
  });
  if (error) throw toDataError(error);
}
export async function addSighting(
  client: FurrixClient,
  id: string,
  alert: string,
  seen: string,
  city: string,
  message: string,
) {
  const date = new Date(seen);
  if (
    !city.trim() ||
    city.trim().length > 80 ||
    !message.trim() ||
    message.trim().length > 1000 ||
    !Number.isFinite(date.getTime()) ||
    date.getTime() > Date.now() + 300_000
  )
    throw new AppError("validation", "Vérifie la date, le lieu et le message.");
  const { error } = await client.rpc("add_lost_sighting", {
    p_id: id,
    p_alert: alert,
    p_seen: date.toISOString(),
    p_city: city.trim(),
    p_message: message.trim(),
  });
  if (error) throw toDataError(error);
}
export async function listSightings(client: FurrixClient, id: string) {
  const { data, error } = await client
    .from("lost_sightings")
    .select("id,alert_id,observer_id,seen_at,city,message,created_at")
    .eq("alert_id", id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw toDataError(error);
  return data ?? [];
}
export async function listNotifications(
  client: FurrixClient,
  owner: string,
  unread = false,
) {
  let query = client
    .from("local_notifications")
    .select("id,user_id,alert_id,kind,title,read_at,created_at")
    .eq("user_id", owner);
  if (unread) query = query.is("read_at", null);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw toDataError(error);
  return data ?? [];
}
export async function readNotification(client: FurrixClient, id: string) {
  const { error } = await client.rpc("read_local_notification", { p_id: id });
  if (error) throw toDataError(error);
}
export async function getSector(client: FurrixClient, owner: string) {
  const { data, error } = await client
    .from("lost_alert_subscriptions")
    .select("user_id,latitude,longitude,radius_km,created_at")
    .eq("user_id", owner)
    .maybeSingle();
  if (error) throw toDataError(error);
  return data;
}
export async function setSector(
  client: FurrixClient,
  enabled: boolean,
  lat?: number,
  lng?: number,
  radius = 25,
) {
  const { error } = await client.rpc("set_lost_alert_sector", {
    p_enabled: enabled,
    ...(enabled ? { p_lat: lat, p_lng: lng, p_radius: radius } : {}),
  });
  if (error) throw toDataError(error);
}
export async function reportLost(
  client: FurrixClient,
  id: string,
  reason: string,
) {
  const { error } = await client.rpc("report_lost_alert", {
    p_id: id,
    p_reason: reason.trim(),
  });
  if (error) throw toDataError(error);
}

/** Filtre propriétaire côté serveur avant pagination, y compris les annonces retrouvées ou clôturées. */
export async function listOwnLost(
  client: FurrixClient,
  owner: string,
  page = 0,
): Promise<import("./types").LostAlert[]> {
  if (!Number.isInteger(page) || page < 0)
    throw new AppError("validation", "Page invalide.");
  const { data, error } = await client
    .from("lost_pets")
    .select(
      "id,reporter_id,pet_id,display_name,species,city,lat,lng,last_seen_at,description,instructions,photo_path,radius_km,status,created_at",
    )
    .eq("reporter_id", owner)
    .not("last_seen_at", "is", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(page * 30, page * 30 + 29);
  if (error) throw toDataError(error);
  return (data ?? []).map(({ lat, lng, created_at: _created, ...row }) => ({
    ...row,
    latitude: Number(lat),
    longitude: Number(lng),
    is_mine: true,
  }));
}
