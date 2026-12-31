import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  EmptyState,
  FurrixScope,
  Loading,
  Note,
  Page,
  PageHeader,
  Stack,
  StatusBadge,
} from "../design-system";
import type { FurrixClient } from "../services/supabaseClient";
import { AndroidPushSettings } from "../push/PushProvider";
import {
  getPreferences,
  listNotifications,
  readNotification,
  setPreference,
} from "./service";
import {
  categories,
  notificationHref,
  type Notification,
  type Preference,
} from "./types";
import { appendPage, groupByDay, mergeFirstPage } from "./grouping";
import "./notifications.css";
type State = {
  items: Notification[];
  unread: number;
  error: boolean;
  loading: boolean;
  more: boolean;
  refresh: () => void;
  next: () => Promise<void>;
  markRead: (id?: string) => Promise<void>;
};
const Context = createContext<State | null>(null);
export const useNotifications = () => useContext(Context);
/** Une seule interrogation partagée par la cloche et le centre, arrêtée à la déconnexion. */
export function NotificationsProvider({
  client,
  owner,
  children,
}: {
  client: FurrixClient;
  owner: string;
  children: ReactNode;
}) {
  const [items, setItems] = useState<Notification[]>([]),
    [unread, setUnread] = useState(0),
    [error, setError] = useState(false),
    [loading, setLoading] = useState(true),
    [more, setMore] = useState(false);
  const current = useRef(true),
    running = useRef(false),
    pending = useRef(false),
    pendingPage = useRef(false),
    reading = useRef(false),
    readRevision = useRef(0),
    ref = useRef(items);
  const load = useCallback(
    async (next = false) => {
      if (!current.current) return;
      if (running.current || reading.current) {
        if (next) pendingPage.current = true;
        else pending.current = true;
        return;
      }
      running.current = true;
      const revision = readRevision.current;
      setLoading(true);
      try {
        const rows = await listNotifications(
          client,
          next && ref.current.length
            ? { before: ref.current[ref.current.length - 1] }
            : {},
        );
        if (current.current && revision === readRevision.current) {
          // L'actualisation périodique ne doit pas faire perdre les pages plus anciennes déjà chargées.
          const deeper = !next && ref.current.length > rows.length;
          const merged = next ? appendPage(ref.current, rows) : mergeFirstPage(ref.current, rows);
          ref.current = merged;
          setItems(merged);
          if (!next || rows.length)
            setUnread(Number(rows[0]?.unread_total ?? 0));
          if (!deeper) setMore(rows.length === 50);
          setError(false);
        }
      } catch {
        if (current.current && revision === readRevision.current) setError(true);
      } finally {
        running.current = false;
        if (current.current) {
          // Une page ancienne invalidée doit être relue avec le curseur courant après la première page.
          if (next && revision !== readRevision.current) pendingPage.current = true;
          setLoading(false);
          if (!reading.current) {
            if (pending.current) {
              pending.current = false;
              void load();
            } else if (pendingPage.current) {
              pendingPage.current = false;
              void load(true);
            }
          }
        }
      }
    },
    [client, owner],
  );
  /** Gèle les lectures du centre pendant le RPC. Une réponse antérieure au RPC ne fait plus foi. */
  const markRead = async (id?: string) => {
    if (!current.current || reading.current) throw Error("Lecture indisponible");
    reading.current = true;
    readRevision.current++;
    try {
      await readNotification(client, id);
      if (current.current) {
        const readAt = new Date().toISOString();
        // La liste est restée figée depuis le début du RPC : aucune notification arrivée depuis
        // ne peut être marquée localement par « tout lire ». Le compteur reste celui du serveur.
        const confirmed = ref.current.map((item) =>
          !item.read_at && (!id || item.id === id) ? { ...item, read_at: readAt } : item,
        );
        ref.current = confirmed;
        setItems(confirmed);
      }
    } finally {
      reading.current = false;
      if (current.current) {
        // Même en cas d'échec réseau, relire la réalité serveur ; aucun succès local n'est supposé.
        if (running.current) pending.current = true;
        else {
          pending.current = false;
          void load();
        }
      }
    }
  };
  useEffect(() => {
    current.current = true;
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(refresh, 30000);
    for (const event of [
      "focus",
      "furrix:notifications-read",
      "furrix:notifications-updated",
    ])
      window.addEventListener(event, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      current.current = false;
      window.clearInterval(timer);
      for (const event of [
        "focus",
        "furrix:notifications-read",
        "furrix:notifications-updated",
      ])
        window.removeEventListener(event, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
  return (
    <Context.Provider
      value={{
        items,
        unread,
        error,
        loading,
        more,
        refresh: () => void load(),
        next: () => load(true),
        markRead,
      }}
    >
      {children}
    </Context.Provider>
  );
}
/** Préférences du compte : ne remplacent pas la permission propre à chaque appareil. */
export function NotificationSettings({ client }: { client: FurrixClient }) {
  const [prefs, setPrefs] = useState<Preference[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  const alive = useRef(true),
    lock = useRef(false);
  useEffect(() => {
    alive.current = true;
    let active = true;
    setError(false);
    void getPreferences(client)
      .then((data) => {
        if (active) setPrefs(data);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
      alive.current = false;
    };
  }, [client, attempt]);
  const save = async (pref: Preference) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    try {
      await setPreference(client, pref.category, !pref.push_enabled);
      if (alive.current)
        setPrefs((rows) =>
          rows?.map((p) =>
            p.category === pref.category
              ? { ...p, push_enabled: !pref.push_enabled }
              : p,
          ),
        );
    } catch {
      if (alive.current) setError(true);
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return (
    <Card>
      <Stack gap={3}>
        <h2>Mes alertes mobiles</h2>
        <p>
          Choisis les catégories envoyées sur tes appareils Android activés. Le
          centre conserve les notifications même si tu coupes leur alerte
          mobile.
        </p>
        {error && (
          <Alert
            tone="err"
            title="Préférences non confirmées"
            actions={
              <Button
                variant="out"
                disabled={busy}
                onClick={() => setAttempt((a) => a + 1)}
              >
                Actualiser les préférences
              </Button>
            }
          >
            Vérifie le réglage enregistré avant de réessayer.
          </Alert>
        )}
        {prefs
          ? prefs.map((pref) => (
              <Checkbox
                key={pref.category}
                checked={pref.push_enabled}
                disabled={busy}
                onChange={() => void save(pref)}
              >
                {categories[pref.category]}
              </Checkbox>
            ))
          : !error && <Loading label="Chargement des préférences…" />}
        <Note>
          Seuls les prochains événements sont envoyés après activation. Le
          secteur des animaux perdus reste un réglage distinct. Sur iPhone et
          navigateur, le centre fonctionne ; les alertes hors application ne
          sont pas encore raccordées.
        </Note>
      </Stack>
    </Card>
  );
}
/** Centre commun : aucune lecture implicite à l’affichage, liens vérifiés au moment de l’ouverture. */
export default function Notifications({ client }: { client: FurrixClient }) {
  const state = useNotifications(),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const lock = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const act = async (item?: Notification, open = false) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailure("");
    try {
      if (item && open) {
        const [latest] = await listNotifications(client, {
          id: item.id,
          limit: 1,
        });
        const href = latest && notificationHref(latest);
        if (!href) throw Error("Cette notification n’est plus accessible.");
        if (!alive.current || !state) return;
        await state.markRead(item.id);
        if (alive.current) window.location.hash = href;
      } else {
        if (!state) return;
        await state.markRead(item?.id);
      }
    } catch {
      if (alive.current)
        setFailure(
          "Action non confirmée. Actualise les notifications avant de réessayer.",
        );
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return (
    <FurrixScope>
      <Page>
        <PageHeader
          title="Notifications"
          subtitle="Les nouvelles de tes animaux et de tes échanges."
          showTitleOnPhone
        />
        <Stack gap={4}>
          <div className="app-notification-actions">
            <Button
              variant="out"
              onClick={state?.refresh}
              disabled={state?.loading}
            >
              Actualiser
            </Button>
            <Button
              variant="quiet"
              loading={busy}
              disabled={!state?.unread}
              onClick={() => void act()}
            >
              Tout marquer comme lu
            </Button>
          </div>
          {failure && <Alert tone="err" title={failure} />}
          {state?.error && (
            <Alert tone="err" title="Notifications non actualisées">
              Les éléments affichés peuvent ne plus être à jour. Réessaie le
              chargement.
            </Alert>
          )}
          {state?.loading && !state.items.length && (
            <Loading label="Chargement des notifications…" />
          )}
          {!state?.loading && !state?.error && !state?.items.length && (
            <EmptyState icon="bell" title="Tu es à jour">
              Tes prochaines notifications apparaîtront ici.
            </EmptyState>
          )}
          {state?.items.length ? (
            groupByDay(state.items).map((group) => (
              <section key={group.key} className="app-notification-day" aria-labelledby={`notif-${group.key}`}>
                <h2 id={`notif-${group.key}`} className="app-notification-day__title">
                  {group.label}
                  {group.items.some((n) => !n.read_at) && (
                    <span className="app-notification-day__unread">
                      {" "}· {group.items.filter((n) => !n.read_at).length} non lue{group.items.filter((n) => !n.read_at).length > 1 ? "s" : ""}
                    </span>
                  )}
                </h2>
                <Stack gap={3}>
                  {group.items.map((item) => (
                    <Card key={item.id}>
                      <Stack gap={3}>
                        <StatusBadge status={item.read_at ? "ok" : "wait"}>
                          {item.read_at ? "Lue" : "Non lue"} ·{" "}
                          {categories[item.category]}
                        </StatusBadge>
                        <h3>{item.title}</h3>
                        <p>
                          {new Intl.DateTimeFormat("fr-FR", { timeStyle: "short" }).format(new Date(item.created_at))}
                        </p>
                        <div className="app-notification-actions">
                          <Button
                            variant="out"
                            loading={busy}
                            onClick={() => void act(item, true)}
                          >
                            Consulter
                          </Button>
                          {!item.read_at && (
                            <Button
                              variant="quiet"
                              loading={busy}
                              onClick={() => void act(item)}
                            >
                              Marquer comme lu
                            </Button>
                          )}
                        </div>
                      </Stack>
                    </Card>
                  ))}
                </Stack>
              </section>
            ))
          ) : null}
          {state?.more && (
            <Button
              variant="out"
              loading={state.loading}
              onClick={() => void state.next()}
            >
              Voir les notifications précédentes
            </Button>
          )}
          <NotificationSettings client={client} />
          <AndroidPushSettings />
        </Stack>
      </Page>
    </FurrixScope>
  );
}
