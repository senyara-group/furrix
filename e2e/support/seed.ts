/**
 * Comptes fictifs pour les parcours Playwright, créés sur une base Supabase LOCALE uniquement.
 * La clé service_role vient de `supabase status` (machine locale) : jamais d'une base hébergée.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type Account = { id: string; email: string; password: string; name: string; client: SupabaseClient };

export function localEnv() {
  const url = process.env.E2E_SUPABASE_URL ?? "";
  const service = process.env.E2E_SERVICE_ROLE_KEY ?? "";
  const anon = process.env.E2E_ANON_KEY ?? "";
  const host = url ? new URL(url).hostname : "";
  if (!["127.0.0.1", "localhost"].includes(host) || !service || !anon)
    throw new Error("Parcours E2E : E2E_SUPABASE_URL doit pointer vers une base Supabase locale (scripts/e2e-supabase.mjs).");
  return { url, service, anon };
}

export function admin() {
  const { url, service } = localEnv();
  return createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Compte bêta actif, profil nommé, notice bêta acceptée. */
export async function createAccount(label: string, name: string): Promise<Account> {
  const { url, anon } = localEnv();
  const email = `e2e-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = randomBytes(18).toString("base64url");
  const root = admin();
  const created = await root.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error("Compte non créé");
  const id = created.data.user.id;
  const beta = await root.rpc("grant_private_beta_access", { p_user: id });
  if (beta.error) throw beta.error;
  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const login = await client.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  const notice = await client.rpc("accept_private_beta_notice", { p_adult: true, p_read_notice: true });
  if (notice.error) throw notice.error;
  const profile = await client.from("profiles").update({ name, city: "Lille" }).eq("id", id);
  if (profile.error) throw profile.error;
  return { id, email, password, name, client };
}

export async function createPet(owner: Account, name: string) {
  const { data, error } = await owner.client.from("pets")
    .insert({ owner_id: owner.id, name, species: "chien", breed: "Beagle", age: "3 ans", city: "Lille" })
    .select("id").single();
  if (error) throw error;
  return data.id as string;
}

export async function createProfessional(pro: Account, name: string) {
  const { error } = await pro.client.rpc("save_professional_profile", {
    p_name: name, p_category: "veterinaire", p_city: "Lille", p_lat: 50.63, p_lng: 3.06,
    p_bio: "Cabinet fictif pour les parcours de test.", p_species: ["chien", "chat"], p_hours: "9h-18h",
    p_accessibility: "", p_phone: "", p_website: "",
    p_services: [{ name: "Consultation", unit: "la séance", price_cents: 4500 }], p_active: true,
  });
  if (error) throw error;
}

/** Créneau publié à `day` jours d'ici, à l'heure locale `hour` (Europe/Paris côté navigateur de test). */
export function slotTimes(day: number, hour: number, minutes = 30) {
  const start = new Date();
  start.setDate(start.getDate() + day);
  start.setHours(hour, 0, 0, 0);
  return { starts: start.toISOString(), ends: new Date(start.getTime() + minutes * 60_000).toISOString() };
}

export async function publishSlot(pro: Account, day: number, hour: number) {
  const id = randomUUID();
  const { starts, ends } = slotTimes(day, hour);
  const { error } = await pro.client.rpc("publish_professional_slot", { p_id: id, p_starts: starts, p_ends: ends });
  if (error) throw error;
  return { id, starts, ends };
}

export async function requestAppointment(owner: Account, slot: string, pet: string, share: boolean) {
  const { data, error } = await owner.client.rpc("request_professional_appointment", {
    p_slot: slot, p_pet: pet, p_service: "Consultation", p_message: "Bonjour, c'est un test.", p_share: share, p_request: randomUUID(),
  });
  if (error) throw error;
  return data as string;
}

/** Animal visible dans Rencontres : zone de rencontre arrondie à Lille. */
export async function createMeetingPet(owner: Account, name: string, at = { lat: 50.63, lng: 3.06 }) {
  const id = await createPet(owner, name);
  const goals = await owner.client.from("pets").update({ meeting_goals: ["balade"], size: "moyen" }).eq("id", id);
  if (goals.error) throw goals.error;
  const { error } = await owner.client.rpc("set_pet_meeting_location", { p_pet: id, p_lat: at.lat, p_lng: at.lng });
  if (error) throw error;
  return id;
}

/** Gardien actif à Lille, tous les jours, chiens jusqu'à 30 kg, garde chez lui à 25 € la nuit. */
export async function createSitter(sitter: Account) {
  const { error } = await sitter.client.rpc("save_sitter_offer", {
    p_kind: "particulier", p_bio: "Gardien fictif pour les parcours de test.", p_city: "Lille", p_lat: 50.63, p_lng: 3.06,
    p_species: ["chien"], p_max_weight: 30, p_outdoor: "jardin_clos", p_services: [{ service: "chez_gardien", price_cents: 2500 }],
    p_active: true, p_weekdays: [1, 2, 3, 4, 5, 6, 7], p_capacity: 2, p_periods: [],
  });
  if (error) throw error;
}

/** Demande de garde (sans paiement) de `days` nuits à partir de `inDays` jours, 10 h. */
export async function requestSitting(owner: Account, sitter: string, pet: string, inDays: number, days = 2) {
  const starts = new Date();
  starts.setDate(starts.getDate() + inDays);
  starts.setHours(10, 0, 0, 0);
  const ends = new Date(starts.getTime() + days * 86400_000);
  const { data, error } = await owner.client.rpc("create_sitting_request", {
    p_sitter: sitter, p_pet: pet, p_service: "chez_gardien", p_starts: starts.toISOString(), p_ends: ends.toISOString(),
    p_message: "Demande créée pour un parcours de test.", p_request: randomUUID(),
  });
  if (error) throw error;
  return (data as { id: string }).id;
}
