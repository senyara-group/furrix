export type VerifiedIdentity = { id: string; session: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Extraction uniquement APRÈS getUser(token) : décoder un JWT ne vérifie pas sa signature. */
export function verifiedIdentity(
  token: string,
  verifiedUser: string,
): VerifiedIdentity | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const value = JSON.parse(
      atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")),
    );
    if (
      value.sub !== verifiedUser || value.role !== "authenticated" ||
      typeof value.session_id !== "string" || !UUID.test(value.session_id) ||
      !UUID.test(verifiedUser)
    ) return null;
    return { id: verifiedUser, session: value.session_id };
  } catch {
    return null;
  }
}
