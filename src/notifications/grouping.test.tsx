import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test/fakeSupabase";
import Notifications, { NotificationsProvider } from "./Notifications";
import * as service from "./service";
import { appendPage, groupByDay, mergeFirstPage } from "./grouping";
import type { Notification } from "./types";

const client = createFakeSupabase().client;
const n = (i: number, at: string, read = false): Notification => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, category: "messages", kind: "match_message", target_type: "match",
  target_id: "22222222-2222-4222-8222-222222222222", context_id: null, title: `Notification ${i}`, read_at: read ? at : null, created_at: at, legacy: false, unread_total: 3,
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

it("groupes Aujourd’hui, Hier, puis dates, à l’heure locale, dans l’ordre", () => {
  const now = new Date(2026, 11, 15, 9, 0);
  const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).toISOString();
  const groups = groupByDay([n(1, at(15, 8)), n(2, at(15, 0)), n(3, at(14, 23)), n(4, at(12, 10)), n(5, new Date(2025, 11, 31, 12).toISOString())], now);
  expect(groups.map((g) => g.label)).toEqual(["Aujourd’hui", "Hier", "Samedi 12 décembre", "Mercredi 31 décembre 2025"]);
  expect(groups.map((g) => g.items.length)).toEqual([2, 1, 1, 1]);
});

it("pages : aucun doublon, et une actualisation garde les pages anciennes déjà chargées", () => {
  const first = [n(9, "2026-12-15T09:00:00Z"), n(8, "2026-12-15T08:00:00Z")];
  const older = [n(8, "2026-12-15T08:00:00Z"), n(7, "2026-12-14T08:00:00Z"), n(6, "2026-12-13T08:00:00Z")];
  const all = appendPage(first, older);
  expect(all.map((x) => x.title)).toEqual(["Notification 9", "Notification 8", "Notification 7", "Notification 6"]);
  // Une nouvelle notification arrive et la 9 a été lue ailleurs : la première page fait foi, la suite reste.
  const refreshed = mergeFirstPage(all, [n(10, "2026-12-15T10:00:00Z"), n(9, "2026-12-15T09:00:00Z", true)]);
  expect(refreshed.map((x) => x.title)).toEqual(["Notification 10", "Notification 9", "Notification 8", "Notification 7", "Notification 6"]);
  expect(refreshed[1]!.read_at).not.toBeNull();
  expect(new Set(refreshed.map((x) => x.id)).size).toBe(refreshed.length);
});

it("écran : jours affichés, non lues comptées, rien marqué lu ; « voir les précédentes » puis actualisation sans perte ni doublon", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 15, 12, 0));
  const today = (h: number) => new Date(2026, 11, 15, h).toISOString();
  const page1 = Array.from({ length: 50 }, (_, i) => n(100 - i, today(11) .replace(/:00\.000Z$/, `:${String(59 - i).padStart(2, "0")}.000Z`)));
  const page2 = [page1[49]!, n(40, new Date(2026, 11, 14, 18).toISOString()), n(39, new Date(2026, 11, 10, 9).toISOString(), true)];
  const list = vi.spyOn(service, "listNotifications").mockImplementation(async (_c, o = {}) => (o.before ? page2 : page1));
  vi.spyOn(service, "getPreferences").mockResolvedValue([]);
  const read = vi.spyOn(service, "readNotification");
  render(<NotificationsProvider client={client} owner="owner"><Notifications client={client} /></NotificationsProvider>);
  expect(await screen.findByRole("heading", { name: /Aujourd’hui · 50 non lues/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Voir les notifications précédentes" }));
  expect(await screen.findByRole("heading", { name: /^Hier/ })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Jeudi 10 décembre" })).toBeTruthy();
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(52);
  // Actualisation périodique (30 s) : la première page revient, la suite reste affichée.
  await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
  expect(list.mock.calls.filter(([, o]) => !o?.before).length).toBeGreaterThanOrEqual(2);
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(52);
  expect(within(screen.getByRole("region", { name: /^Hier/ })).getByText("Notification 40")).toBeTruthy();
  expect(read).not.toHaveBeenCalled();
});

it("affiche comme lue une notification ancienne après confirmation", async () => {
  const createdAt = "2026-12-15T11:00:00Z";
  const first = Array.from({ length: 50 }, (_, i) => n(100 - i, createdAt, true));
  const older = n(40, "2026-12-14T18:00:00Z");
  let unread = 1;
  vi.spyOn(service, "listNotifications").mockImplementation(async (_client, options) =>
    (options?.before ? [older] : first).map((item) => ({ ...item, unread_total: unread })),
  );
  vi.spyOn(service, "getPreferences").mockResolvedValue([]);
  const read = vi.spyOn(service, "readNotification").mockImplementation(async () => {
    unread = 0;
    window.dispatchEvent(new Event("furrix:notifications-read"));
  });

  render(<NotificationsProvider client={client} owner="owner"><Notifications client={client} /></NotificationsProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Voir les notifications précédentes" }));
  const heading = await screen.findByRole("heading", { name: older.title });
  const group = heading.closest("section")!;
  fireEvent.click(within(group).getByRole("button", { name: "Marquer comme lu" }));

  expect(read).toHaveBeenCalledWith(client, older.id);
  expect(await within(group).findByText(/^Lue ·/)).toBeTruthy();
  expect(within(group).queryByRole("button", { name: "Marquer comme lu" })).toBeNull();
});
