import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActionBar, Alert, Button, Card, CheckList, Icon, DetailLayout, Field, Log, LogItem, Note, OptionGroup, PageHeader,
  Recap, RecapRow, Row, Separator, Stack, StatusBadge, Steps, Text, Textarea, Who, type StepState,
} from '../design-system';
import type { FurrixClient } from '../services/supabaseClient';
import { addSittingUpdate, blockSittingContact, listMySittings, listSittingUpdates, reportSitting, updateSittingRequest } from './service';
import { cancellationMessages, SittingCancellationError, type CancellationProblem } from './cancellations';
import { checkoutTestUiEnabled } from './checkout';
import { CheckoutPanel } from './CheckoutPanel';
import { money, nameOf, period, phaseOf, price, serviceLabel, speciesLabel, stamp, statusOf, stepsOf, units, when, type Phase } from './format';
import { SummaryCard } from './Sitter';
import { chatHref, gardeHref } from './links';
import type { MySitting, SittingReportCategory, SittingUpdate } from './types';
import { CalendarButton, DirectionsLink } from '../app/tools/DeviceActions';
import { furrixLink } from '../platform/deviceActions';

const categories: Array<{ value: SittingReportCategory; label: string }> = [
  { value: 'sante', label: 'Santé ou blessure' }, { value: 'non_conforme', label: 'Garde non conforme' },
  { value: 'comportement', label: 'Comportement' }, { value: 'paiement', label: 'Paiement' },
];
const go = (href: string) => { window.location.hash = href; };
const other = (s: MySitting) => nameOf(s.other_name, s.role === 'owner' ? 'Le gardien' : 'Le propriétaire');
const petLine = (s: MySitting) => [speciesLabel[s.pet_species] ?? s.pet_species, s.pet_breed, s.pet_age, s.pet_weight ? `${s.pet_weight.replace(/\s*kg$/i, '')} kg` : null].filter(Boolean).join(' · ');

function Side({ client, s }: { client: FurrixClient; s: MySitting }) {
  const name = other(s);
  const subtitle = s.role === 'owner' ? [s.sitter_kind === 'professionnel' ? 'Professionnel' : 'Particulier', s.sitter_city].filter(Boolean).join(' · ') : `Propriétaire de ${s.pet_name}`;
  const paid = s.status === 'confirmed' || s.status === 'cancelled';
  return <SummaryCard client={client} photo={s.role === 'owner' ? s.sitter_photo : null} name={name} subtitle={subtitle} service={s.service} starts={s.starts_at} ends={s.ends_at} petName={s.pet_name} unitPrice={s.unit_price_cents} count={s.units} paid={paid} />;
}

/** Garde réservée : l'ajouter à son agenda et, chez le gardien, ouvrir l'itinéraire vers sa commune. */
function GardeTools({ s }: { s: MySitting }) {
  const name = other(s), owner = s.role === 'owner';
  const place = owner && s.service === 'chez_gardien' ? s.sitter_city : null;
  return <div className="app-tools">
    <CalendarButton filename="furrix-garde" event={{
      uid: 'garde-' + s.id,
      title: `Garde de ${s.pet_name} · ${serviceLabel[s.service]} · ${name}`,
      starts: s.starts_at, ends: s.ends_at, location: place,
      description: 'Garde réservée dans Furrix. Le lieu et l’heure de la remise se conviennent dans la conversation.',
      url: furrixLink(gardeHref({ vue: 'suivi', demande: s.id })),
    }} />
    {place ? <DirectionsLink city={place} detail={`l’adresse de la remise se convient avec ${name}, dans la conversation.`} /> : null}
  </div>;
}

function StepsCard({ phase, title = 'Où en est la garde' }: { phase: Phase; title?: string }) {
  return <Card calm><Stack gap={3}><Text variant="kicker">{title}</Text><Steps steps={stepsOf(phase)} /></Stack></Card>;
}

/** Ce que reçoit le gardien : son tarif, moins une commission encore à définir. */
function Payout({ s }: { s: MySitting }) {
  return <Card calm><Stack gap={3}><Text variant="kicker">Ce que tu recevras</Text><Recap>
    <RecapRow label={`${units(s.service, s.units)} × ${price(s.unit_price_cents)} (ton tarif)`} value={money(s.units * s.unit_price_cents)} />
    <RecapRow label="Commission Furrix" value="à définir" open />
    <RecapRow label="Frais de paiement Stripe" value="à définir" open />
    <RecapRow label="Versement prévu après frais" value="à définir" total />
  </Recap></Stack></Card>;
}

/** Nouvelles de l'animal : le journal du gardien, et sa saisie pendant la garde. */
function News({ client, s, canWrite }: { client: FurrixClient; s: MySitting; canWrite: boolean }) {
  const [items, setItems] = useState<SittingUpdate[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [uncertain, setUncertain] = useState<{ text: string; knownIds: number[] } | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const reading = useRef(true), sending = useRef(false), version = useRef(0);
  useEffect(() => {
    const mine = ++version.current;
    reading.current = true; setLoading(true); setLoadError(false);
    void listSittingUpdates(client, s.id).then((data) => {
      if (mine !== version.current) return;
      setItems(data);
      setNeedsRefresh(false);
    }).catch(() => {
      if (mine === version.current) setLoadError(true);
    }).finally(() => {
      if (mine === version.current) { reading.current = false; setLoading(false); }
    });
    return () => { version.current++; };
  }, [client, s.id, attempt]);
  const refresh = () => {
    if (reading.current || sending.current) return;
    reading.current = true; setLoading(true); setAttempt((a) => a + 1);
  };
  const duplicate = !needsRefresh && !!uncertain && text.trim() === uncertain.text &&
    !!items?.some((item) => item.author_id === s.sitter_id && item.text === uncertain.text && !uncertain.knownIds.includes(item.id));
  const send = async () => {
    if (!canWrite || sending.current || reading.current || loadError || needsRefresh || duplicate || !text.trim()) return;
    const mine = version.current;
    const sent = { text: text.trim(), knownIds: (items ?? []).map((item) => item.id) };
    sending.current = true; setBusy(true); setUncertain(null);
    try {
      const saved = await addSittingUpdate(client, s.id, text);
      if (mine === version.current) {
        setItems((v) => [saved, ...(v ?? []).filter((item) => item.id !== saved.id)]);
        setText('');
      }
    } catch {
      // Une réponse perdue ne prouve pas l'absence de publication : vérifier le journal d'abord.
      if (mine === version.current) { setUncertain(sent); setNeedsRefresh(true); }
    } finally {
      sending.current = false;
      if (mine === version.current) setBusy(false);
    }
  };
  return <Card><Stack gap={4}>
    <Row gap={3} className="gd-news__head"><Text variant="h2">Nouvelles de {s.pet_name}</Text>
      <Button variant="out" size="sm" icon="retry" loading={loading} disabled={busy || loading} onClick={refresh}>Actualiser les nouvelles</Button>
    </Row>
    {loadError && <Alert tone="err" title="Les nouvelles n’ont pas pu être chargées.">Les nouvelles affichées peuvent ne plus être à jour. Actualise le journal.</Alert>}
    {items === null ? (loading ? <p className="fx-t-body-sm" role="status">Chargement des nouvelles…</p> : null)
      : items.length ? <Log>{items.map((u) => <LogItem key={u.id} time={<span className="fx-num">{stamp(u.created_at)}</span>}>{u.text}</LogItem>)}</Log>
      : !loadError && <Text variant="body">{s.role === 'sitter' ? `Pas encore de nouvelles. Une balade, un repas : publie-les ici pour rassurer ${other(s)}.` : `Pas encore de nouvelles. ${other(s)} pourra en publier ici pendant la garde.`}</Text>}
    {canWrite ? <><Separator />
      <Field label={`Donner des nouvelles de ${s.pet_name}`} hint="Une balade, un repas, un moment : le propriétaire les lit ici.">
        <Textarea value={text} disabled={busy} maxLength={1000} rows={3} placeholder="Balade d’une heure, elle a bien mangé…" onChange={(e) => { if (!sending.current) setText(e.target.value); }} />
      </Field>
      {uncertain && <Alert tone="warn" title="Envoi non confirmé" actions={duplicate ? <Button variant="out" size="sm" onClick={() => { setText(''); setUncertain(null); }}>Effacer le brouillon</Button> : undefined}>
        {needsRefresh ? 'La réponse a pu se perdre. Actualise le journal pour vérifier si ta nouvelle a été publiée avant de réessayer.' : duplicate ? 'Une nouvelle identique figure maintenant dans le journal. Pour éviter un doublon, efface le brouillon ou modifie-le avant de publier.' : 'Le journal est actualisé. Vérifie que ta nouvelle n’y figure pas déjà avant de réessayer.'}</Alert>}
      <Row><Button variant="ink" size="sm" icon="send" loading={busy} disabled={busy || loading || loadError || needsRefresh || duplicate || !text.trim()} onClick={() => { void send(); }}>Publier</Button></Row>
    </> : <Text variant="body-sm">Journal rédigé par le gardien. La fréquence des nouvelles se convient entre vous.</Text>}
  </Stack></Card>;
}

/** Une demande, côté propriétaire ou gardien, selon son statut (planches « En attente » à « Garde terminée »). */
export function SittingView({ client, s, onChange }: { client: FurrixClient; s: MySitting; onChange: (s: MySitting) => void }) {
  const name = other(s);
  const phase = phaseOf(s);
  const owner = s.role === 'owner';
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState<'withdraw' | 'decline' | null>(null);
  const [cancellation, setCancellation] = useState<{action:'withdraw'|'decline';problem:CancellationProblem}|null>(null);
  const storedCancellation = (s.cancellation_status==='pending'||s.cancellation_status==='review') ? {
    action:s.cancellation_action??(owner?'withdraw':'decline'),problem:s.cancellation_status==='review'?'review' as const:'busy' as const,
  } : null;
  const shownCancellation = storedCancellation??cancellation;
  const operation = useRef(false), alive = useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[s.id]);
  const run = async (action: 'withdraw' | 'accept' | 'decline') => {
    if(operation.current)return;
    operation.current=true;
    setBusy(action); setError('');
    try { const saved = await updateSittingRequest(client, s.id, action); if(alive.current){setCancellation(null);setConfirming(null);onChange({ ...s, ...saved });} }
    catch(e) { if(alive.current){
      if(e instanceof SittingCancellationError && action!=='accept'){setConfirming(null);setCancellation({action,problem:e.problem});}
      else setError(action === 'accept' ? 'L’accord n’a pas été enregistré : tu n’as peut-être plus de place sur ces dates (voir ta capacité d’accueil), ou la demande a changé.' : 'L’action n’a pas été confirmée. Réessaie.');
    } }
    finally { operation.current=false;if(alive.current)setBusy(null); }
  };
  const refreshCancellation = async()=>{
    if(operation.current)return;operation.current=true;setBusy('refresh');setError('');
    try {
      const current=(await listMySittings(client,s.id)).find(item=>item.id===s.id);
      if(!current)throw Error('missing');
      if(alive.current){if(current.status!==s.status){setCancellation(null);setConfirming(null);}onChange(current);}
    }catch{if(alive.current)setError('Le suivi n’a pas pu être actualisé. Vérifie ta connexion puis réessaie.');}
    finally{operation.current=false;if(alive.current)setBusy(null);}
  };
  /** Retirer ou refuser : une confirmation, pour éviter une erreur de doigt sur téléphone. */
  const afterAccept = s.status === 'accepted';
  const confirmText: Record<'withdraw' | 'decline', { ask: string; detail: string; yes: string }> = {
    withdraw: { ask: afterAccept ? 'Ne pas donner suite ?' : 'Retirer ta demande ?', detail: afterAccept ? 'Nous vérifions la situation de la demande avant de la clore et de prévenir le gardien.' : `Nous prévenons ${name} et la demande est close. Tu pourras en envoyer une autre.`, yes: afterAccept ? 'Oui, ne pas donner suite' : 'Oui, retirer' },
    decline: afterAccept
      ? { ask: 'Revenir sur ton accord ?', detail: `Nous vérifions la situation de la demande avant de prévenir ${name} que tu ne peux plus garder ${s.pet_name}.`, yes: 'Oui, annuler mon accord' }
      : { ask: 'Refuser cette demande ?', detail: `Nous prévenons ${name}. Tu n’as pas à te justifier.`, yes: 'Oui, refuser' },
  };
  const ask = (action: 'withdraw' | 'decline', label: string, variant: 'danger' | 'quiet' = 'danger') =>
    <Button variant={variant} disabled={!!busy} aria-expanded={confirming === action} onClick={() => setConfirming(action)}>{label}</Button>;
  /** La confirmation remplace les boutons, là où se trouve le doigt (en bas sur téléphone). */
  const confirmBar = confirming ? <ActionBar className="gd-confirm" role="group" aria-label={confirmText[confirming].ask}>
    <p className="gd-confirm__text" aria-live="polite"><b>{confirmText[confirming].ask}</b> {confirmText[confirming].detail}</p>
    <Button variant="danger" loading={busy === confirming} onClick={() => { void run(confirming); }}>{confirmText[confirming].yes}</Button>
    <Button variant="out" disabled={!!busy} onClick={() => setConfirming(null)}>Garder la demande</Button>
  </ActionBar> : null;
  const badge = statusOf(phase, s.role, name, s.cancelled_by === (owner ? s.owner_id : s.sitter_id));
  const write = <Button as="a" href={chatHref(s.owner_id, s.sitter_id)} variant="out" icon="message">Écrire à {name}</Button>;
  const search = (label = 'Chercher un autre gardien') => <Button as="a" href={gardeHref()} icon="search">{label}</Button>;
  const problem = <Button as="a" href={gardeHref({ vue: 'probleme', demande: s.id })} variant="danger" icon="flag">Signaler un problème</Button>;
  const report = s.report_id ? <Alert tone={s.report_status === 'closed' ? 'info' : 'warn'} title={`${reportStateLabel(s.report_status)} (dossier n° ${s.report_id})`} actions={<Button as="a" href={gardeHref({ vue: 'probleme', demande: s.id })} variant="out" size="sm">Voir le signalement</Button>}>
    {s.report_at ? `Enregistré le ${stamp(s.report_at)}. ` : ''}Le statut du signalement ne modifie pas celui de la réservation ou du paiement.</Alert> : null;
  let title: string, body: ReactNode, actions: ReactNode;

  if (owner && phase === 'pending') {
    title = 'Demande envoyée';
    body = <><StepsCard phase={phase} /><Card><Stack><Text variant="h2">{name} a reçu ta demande</Text>
      <Text variant="body">Sa réponse s’affichera ici. Tant que {name} n’a pas accepté, rien n’est réservé ni payé.</Text></Stack></Card></>;
    actions = <ActionBar>{write}{ask('withdraw', 'Retirer ma demande')}</ActionBar>;
  } else if (!owner && phase === 'pending') {
    title = 'Demande de garde reçue';
    body = <>
      <Card><Stack gap={4}><Who initials={s.pet_name.charAt(0).toUpperCase()} name={`${s.pet_name} et ${name}`} subtitle={petLine(s)} />
        <Separator /><p className="gd-ln"><b className="fx-num">{period(s.starts_at, s.ends_at)}</b></p>
        <p className="fx-t-body-sm">{units(s.service, s.units)} · {serviceLabel[s.service].toLowerCase()} · {s.pet_name}</p>
        {s.message ? <><Separator /><Text variant="body">« {s.message} »</Text></> : null}</Stack></Card>
      <Payout s={s} />
      <Note>Si tu acceptes, {name} devra payer pour confirmer. Tant que ce n’est pas payé, la garde n’est pas réservée. Refuser est toujours possible, sans justification.</Note>
    </>;
    actions = <ActionBar>
      <Button icon="check" loading={busy === 'accept'} disabled={!!busy} onClick={() => { void run('accept'); }}>Accepter</Button>
      {write}
      {ask('decline', 'Refuser')}
    </ActionBar>;
  } else if (phase === 'withdrawn') {
    title = 'Demande retirée';
    body = <><StepsCard phase={phase} /><Alert tone="info" title={owner ? 'Ta demande est retirée' : `${name} a retiré sa demande`}>{owner ? `Nous avons prévenu ${name}. La demande est close.` : 'La demande est close.'}</Alert></>;
    actions = <ActionBar>{owner ? search() : <Button as="a" href={gardeHref({ vue: 'mes-gardes' })} variant="out">Mes gardes</Button>}</ActionBar>;
  } else if (phase === 'declined') {
    title = owner ? `${name} ne peut pas garder ${s.pet_name}` : 'Demande refusée';
    body = <><StepsCard phase={phase} /><Card><Stack><Text variant="h2">{owner ? `${name} n’est pas disponible pour cette garde` : 'Tu as refusé cette demande'}</Text>
      <Text variant="body">{owner ? 'Ce sont des choses qui arrivent : un gardien n’a pas à justifier un refus. La demande est close.' : `Nous avons prévenu ${name}. La demande est close.`}</Text></Stack></Card></>;
    actions = <ActionBar>{owner ? search('Voir tous les gardiens') : <Button as="a" href={gardeHref({ vue: 'mes-gardes' })} variant="out">Mes gardes</Button>}</ActionBar>;
  } else if (phase === 'expired' || phase === 'lapsed') {
    title = 'Demande expirée';
    const why = phase === 'lapsed' ? (owner ? 'Le paiement n’a pas été fait avant le début de la garde' : `${name} n’a pas payé avant le début de la garde`)
      : owner ? `${name} n’a pas répondu avant le début de la garde` : 'Tu n’as pas répondu avant le début de la garde';
    body = <><StepsCard phase={phase} /><Alert tone="warn" title={why}>La demande n’est plus active. Rien n’a été réservé ni payé.</Alert></>;
    actions = <ActionBar>{owner ? <>{search()}<Button as="a" href={gardeHref({ vue: 'demander', gardien: s.sitter_id })} variant="out">Renvoyer une demande à {name}</Button></> : null}</ActionBar>;
  } else if (phase === 'accepted' && owner) {
    title = `${name} a accepté ta demande`;
    body = <><StepsCard phase={phase} />
      <Alert tone="ok" title="Ce n’est pas encore une réservation">{name} est d’accord pour garder {s.pet_name}. La réservation sera confirmée après ton paiement ; d’ici là, ces dates ne sont pas bloquées pour toi.</Alert>
      <PaymentPanel client={client} s={s} onChange={onChange} /></>;
    actions = <ActionBar>
      {write}
      {ask('withdraw', 'Ne pas donner suite', 'quiet')}
    </ActionBar>;
  } else if (phase === 'accepted') {
    title = 'Demande acceptée';
    body = <><StepsCard phase={phase} title="Où en est la demande" /><Alert tone="ok" title="Tu as accepté">Il reste à {name} de payer pour confirmer la réservation. Tant que ce n’est pas payé, la garde n’est pas confirmée. D’ici là, une place est gardée pour {s.pet_name} dans ta capacité d’accueil.</Alert><Payout s={s} /></>;
    actions = <ActionBar>{write}{ask('decline', 'Je ne peux plus garder', 'quiet')}</ActionBar>;
  } else if (phase === 'booked') {
    title = 'Réservation confirmée';
    body = <>
      <Alert tone="ok" title={owner ? `C’est réservé : ${name} garde ${s.pet_name}` : `C’est réservé : tu gardes ${s.pet_name}`}>{s.paid_at ? `Paiement reçu le ${stamp(s.paid_at)}. ` : ''}Rendez-vous {when(s.starts_at).toLowerCase()}.</Alert>
      <StepsCard phase={phase} />
      <Card><Stack gap={3}><Text variant="h2">Avant le départ</Text>
        <CheckList items={owner ? ['Convenez du lieu et de l’heure de la remise dans la conversation.', 'Pense à la laisse, à la nourriture et au carnet de santé.']
          : [`Convenez du lieu et de l’heure de la remise avec ${name}.`, `Pendant la garde, tu pourras donner des nouvelles de ${s.pet_name} ici.`]} /></Stack></Card>
      <GardeTools s={s} />
    </>;
    actions = <ActionBar>{write}<Button as="a" href={gardeHref({ vue: 'annuler', demande: s.id })} variant="danger">Annuler la réservation</Button></ActionBar>;
  } else if (phase === 'ongoing') {
    title = 'Garde en cours';
    body = <><StepsCard phase={phase} /><GardeTools s={s} /><News client={client} s={s} canWrite={!owner} /></>;
    actions = <ActionBar>{write}{problem}</ActionBar>;
  } else if (phase === 'done') {
    title = 'Garde terminée';
    body = <><StepsCard phase={phase} /><Alert tone="ok" title={owner ? `${s.pet_name} est de retour` : 'Garde terminée'}>Garde terminée le {when(s.ends_at).toLowerCase()}.</Alert>
      <Note>Le moment du versement au gardien et les avis sont encore à définir.</Note><News client={client} s={s} canWrite={!owner && Date.now() < new Date(s.ends_at).getTime() + 86400_000} /></>;
    actions = <ActionBar>{owner ? <Button as="a" href={gardeHref()} icon="homeDoor">Refaire garder {s.pet_name}</Button> : null}{problem}</ActionBar>;
  } else {
    const byMe = s.cancelled_by === (owner ? s.owner_id : s.sitter_id);
    title = 'Réservation annulée';
    body = <><StepsCard phase={phase} /><Alert tone="info" title={byMe ? 'Ta réservation est annulée' : `${name} a annulé la réservation`}>
      {byMe ? `Nous avons prévenu ${name}.` : s.cancel_note ? `« ${s.cancel_note} »` : ''} Aucun remboursement n’est déduit de l’annulation de la réservation.</Alert></>;
    actions = <ActionBar>{owner ? search() : <Button as="a" href={gardeHref({ vue: 'mes-gardes' })} variant="out">Mes gardes</Button>}</ActionBar>;
  }
  return <section aria-label={shownCancellation?'Suivi de la demande':title}>
    <PageHeader back={{ label: 'Mes gardes', onClick: () => go(gardeHref({ vue: 'mes-gardes' })) }} title={shownCancellation?'Suivi de la demande':title} status={<StatusBadge status={shownCancellation?'wait':badge.status}>{shownCancellation?(shownCancellation.problem==='review'?'Paiement à vérifier':'Action non confirmée'):badge.label}</StatusBadge>} showTitleOnPhone />
    <DetailLayout aside={<Side client={client} s={s} />} actions={shownCancellation ? <ActionBar>
      <Button variant="main" icon="retry" loading={busy==='refresh'} disabled={!!busy&&busy!=='refresh'} onClick={()=>{void refreshCancellation();}}>Actualiser le suivi</Button>
      {((owner&&shownCancellation.action==='withdraw')||(!owner&&shownCancellation.action==='decline'))&&['network','unavailable','busy','retry_required','unconfirmed'].includes(shownCancellation.problem) && <Button variant="out" loading={busy===shownCancellation.action} disabled={!!busy&&busy!==shownCancellation.action} onClick={()=>{void run(shownCancellation.action);}}>{shownCancellation.action==='withdraw'?'Réessayer le retrait':'Réessayer le refus'}</Button>}
      {write}
    </ActionBar> : confirmBar ?? actions}>
      {error ? <Alert tone="err" title={error} /> : null}
      {shownCancellation ? <Alert tone="warn" title={cancellationMessages[shownCancellation.problem].title}>{cancellationMessages[shownCancellation.problem].detail}</Alert> : null}
      {!shownCancellation && body}
      {report ?? ((shownCancellation || (phase !== 'ongoing' && phase !== 'done')) ? <Row><Button as="a" href={gardeHref({ vue: 'probleme', demande: s.id, ...(shownCancellation ? { motif: 'paiement' as const } : {}) })} variant="quiet" icon="flag">Signaler un problème</Button></Row> : null)}
    </DetailLayout>
  </section>;
}

/** Préparation du paiement hébergé : aucun appel Stripe ni saisie de carte dans l'application. */
function PaymentPanel({ client, s, onChange }: { client: FurrixClient; s: MySitting; onChange: (s: MySitting) => void }) {
  const total = money(s.units * s.unit_price_cents);
  if(checkoutTestUiEnabled(import.meta.env.VITE_SITTING_TEST_CHECKOUT,import.meta.env.VITE_SUPABASE_URL))return <CheckoutPanel client={client} s={s} onChange={onChange}/>;
  return <Card className="gd-pay"><Stack gap={5}>
    <div className="gd-pay__head"><Text variant="h2">Paiement</Text><span className="gd-pay__lock"><Icon name="info" size={16} />Bientôt disponible</span></div>
    <Recap>
      <RecapRow label={`${serviceLabel[s.service]} · ${units(s.service, s.units)} × ${price(s.unit_price_cents)}`} value={total} />
      <RecapRow label="Montant de la garde" value={total} total />
    </Recap>
    <Text variant="body">Le paiement sera effectué sur une page sécurisée Stripe. Carte bancaire, Apple Pay ou Google Pay seront proposés selon ton appareil et leur disponibilité.</Text>
    <Button variant="ink" icon="card" block disabled aria-describedby="gd-pay-soon">Paiement bientôt disponible</Button>
    <p id="gd-pay-soon" className="gd-pay__soon">Rien ne peut être payé ni prélevé pour l’instant. La garde n’est pas encore réservée. Furrix ne te demandera pas de saisir ton numéro de carte dans l’application.</p>
    <Note>Les conditions d’annulation, avec le montant remboursable selon la date, seront affichées ici avant le paiement.</Note>
  </Stack></Card>;
}

/** Écran Paiement (lien direct) : le même formulaire que sur la demande acceptée. */
export function PaymentView({ client, s, onChange }: { client: FurrixClient; s: MySitting; onChange: (s: MySitting) => void }) {
  const name = other(s);
  return <section aria-label="Paiement">
    <PageHeader back={{ label: 'Demande acceptée', onClick: () => go(gardeHref({ vue: 'suivi', demande: s.id })) }} title="Payer pour confirmer" status={<StatusBadge status="todo">Acceptée · paiement à faire</StatusBadge>} showTitleOnPhone />
    <DetailLayout aside={<Side client={client} s={s} />}
      actions={<ActionBar><Button as="a" href={chatHref(s.owner_id, s.sitter_id)} variant="out" icon="message">Écrire à {name}</Button></ActionBar>}>
      <StepsCard phase="accepted" />
      <PaymentPanel client={client} s={s} onChange={onChange} />
    </DetailLayout>
  </section>;
}

/** Annuler une réservation payée (planches « Annuler » et « Réservation annulée »). */
export function CancelView({ client, s, onChange }: { client: FurrixClient; s: MySitting; onChange: (s: MySitting) => void }) {
  const name = other(s);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true); setError('');
    try { const saved = await updateSittingRequest(client, s.id, 'cancel', note); onChange({ ...s, ...saved }); go(gardeHref({ vue: 'suivi', demande: s.id })); }
    catch { setError('L’annulation n’a pas été confirmée. Réessaie.'); } finally { setBusy(false); }
  };
  return <section aria-label="Annuler : confirmation">
    <PageHeader back={{ label: 'Réservation', onClick: () => go(gardeHref({ vue: 'suivi', demande: s.id })) }} title="Annuler la réservation ?" status={<StatusBadge status="ok">Réservée</StatusBadge>} showTitleOnPhone />
    <DetailLayout
      aside={<Card calm><Stack gap={3}><Who initials={name.charAt(0).toUpperCase()} name={name} subtitle={`${units(s.service, s.units)} · ${s.pet_name}`} /><Separator />
        <p className="gd-ln"><b className="fx-num">{period(s.starts_at, s.ends_at)}</b></p><Separator />
        <Recap><RecapRow label="Payé" value={money(s.units * s.unit_price_cents)} /><RecapRow label="Remboursé" value="selon conditions" open /></Recap></Stack></Card>}
      actions={<ActionBar><Button as="a" href={gardeHref({ vue: 'suivi', demande: s.id })} variant="out">Garder la réservation</Button>
        <Button variant="danger" loading={busy} onClick={() => { void confirm(); }}>Confirmer l’annulation</Button></ActionBar>}>
      {error ? <Alert tone="err" title={error} /> : null}
      <Card><Stack gap={4}><Text variant="h2">Tu es sur le point d’annuler</Text>
        <Text variant="body">La garde {period(s.starts_at, s.ends_at).toLowerCase()} sera libérée et nous préviendrons {name}.</Text>
        <Note>Les conditions d’annulation et de remboursement ne sont pas encore décidées. Le montant remboursé sera affiché, chiffré, avant toute confirmation.</Note>
        <Field label="Raison" optional><Textarea value={note} maxLength={300} rows={3} placeholder={`Pour aider ${name} à comprendre`} onChange={(e) => setNote(e.target.value)} /></Field>
      </Stack></Card>
    </DetailLayout>
  </section>;
}

const reportStateLabel = (status: MySitting['report_status']) => status === 'closed' ? 'Signalement clos' : status === 'reviewing' ? 'Signalement en cours d’examen' : 'Signalement enregistré';
const disputeSteps = (status: MySitting['report_status']): Array<{ label: string; state: StepState }> => status === 'closed'
  ? [{ label: 'Signalé', state: 'done' }, { label: 'Clôture', state: 'done' }]
  : [{ label: 'Signalé', state: 'done' }, { label: 'Examen par Furrix', state: status === 'reviewing' ? 'now' : 'todo' }, { label: 'Clôture', state: 'todo' }];

/** Le statut du signalement n'est jamais celui d'une réservation, d'un paiement ou d'un remboursement. */
export function ProblemView({ client, s, initialCategory, onChange }: { client: FurrixClient; s: MySitting; initialCategory?: SittingReportCategory; onChange: (s: MySitting) => void }) {
  const name = other(s);
  const [category, setCategory] = useState<SittingReportCategory | null>(initialCategory ?? null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState<'report' | 'block' | 'refresh' | null>(null);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [newReport, setNewReport] = useState(false);
  const [needsCheck, setNeedsCheck] = useState(false);
  const [existingReport, setExistingReport] = useState(false);
  const lock = useRef(false), alive = useRef(true);
  const latestS = useRef(s); latestS.current = s;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const follow = gardeHref({ vue: 'suivi', demande: s.id });
  const back = { label: 'Retour à la garde', onClick: () => go(follow) };
  const begin = (action: NonNullable<typeof busy>) => {
    if (lock.current) return false;
    lock.current = true; setBusy(action); setError(''); return true;
  };
  const end = () => { lock.current = false; if (alive.current) setBusy(null); };
  const refresh = async () => {
    if (!begin('refresh')) return;
    try {
      const current = (await listMySittings(client, s.id)).find(item => item.id === s.id);
      if (!current) throw Error('missing');
      if (alive.current) {
        setNeedsCheck(false);
        if (current.report_id !== s.report_id || current.report_status !== 'closed') setNewReport(false);
        onChange(current);
      }
    } catch { if (alive.current) setError('Le signalement n’a pas pu être actualisé. Vérifie ta connexion.'); }
    finally { end(); }
  };
  const send = async () => {
    if (lock.current || needsCheck) return;
    if (!category) { setError('Choisis de quoi il s’agit.'); return; }
    if (details.trim().length < 10) { setError('Décris ce qui s’est passé en quelques mots (10 caractères au moins).'); return; }
    if (!begin('report')) return;
    try {
      const saved = await reportSitting(client, s.id, category, details);
      if (saved.sitting_id !== s.id || saved.reporter_id !== (s.role === 'owner' ? s.owner_id : s.sitter_id)) throw Error('invalid_report');
      if (alive.current && latestS.current.id === s.id && latestS.current.role === s.role) {
        setExistingReport(saved.category !== category || saved.details !== details.trim());
        setNewReport(false); setDetails(''); setNeedsCheck(false);
        onChange({ ...latestS.current, report_id: saved.id, report_status: saved.status, report_at: saved.created_at });
      }
    } catch { if (alive.current) setNeedsCheck(true); }
    finally { end(); }
  };
  const block = async () => {
    if (!begin('block')) return;
    try { await blockSittingContact(client, s.role === 'owner' ? s.sitter_id : s.owner_id); if (alive.current) setBlocked(true); }
    catch { if (alive.current) setError('Le blocage n’a pas été confirmé. Réessaie.'); } finally { end(); }
  };
  const closed = s.report_status === 'closed';
  if (s.report_id && (!closed || !newReport)) {
    const title = closed ? 'Litige clos' : 'Litige ouvert';
    return <section aria-label={title}>
      <PageHeader back={back} title={title} status={<StatusBadge status={closed ? 'stop' : 'alert'}>{reportStateLabel(s.report_status)}</StatusBadge>} showTitleOnPhone />
      <DetailLayout aside={<Side client={client} s={s} />} actions={<ActionBar>
        <Button as="a" href={follow} variant="out">Retour à la garde</Button>
        {closed && <Button variant="ink" disabled={!!busy} onClick={() => { setNewReport(true); setCategory(initialCategory ?? null); setDetails(''); setExistingReport(false); }}>Nouveau signalement</Button>}
      </ActionBar>}>
        {error && <Alert tone="err" title={error} />}
        {existingReport && <Alert tone="info" title="Un signalement existe déjà">Le serveur a retourné le dossier existant. Aucun nouveau contenu n’est confirmé.</Alert>}
        <Card calm><Stack gap={3}><Text variant="kicker">Traitement du litige</Text><Steps label="Étapes du litige" steps={disputeSteps(s.report_status)} /></Stack></Card>
        <Card><Stack gap={3}><Text variant="h2">{closed ? 'Ton dossier est clos' : s.report_status === 'reviewing' ? 'Ton signalement est en cours d’examen' : 'Ton signalement est enregistré'}</Text>
          <Text variant="body">Dossier n° {s.report_id}{s.report_at ? ` enregistré le ${stamp(s.report_at)}` : ''}. {closed ? 'La clôture ne confirme aucune décision financière.' : 'Il est disponible pour l’équipe Furrix.'}</Text>
          <Note>Le signalement ne confirme ni annulation, ni remboursement, ni suspension du versement. Vérifie le suivi de la garde pour son état actuel.</Note>
          <Button variant="out" size="sm" icon="retry" loading={busy === 'refresh'} disabled={!!busy} onClick={() => { void refresh(); }}>Actualiser le signalement</Button>
        </Stack></Card>
      </DetailLayout>
    </section>;
  }
  return <section aria-label="Signaler un problème">
    <PageHeader back={back} title="Signaler un problème" showTitleOnPhone />
    <DetailLayout aside={<Side client={client} s={s} />}
      actions={<ActionBar><Button variant="ink" icon="send" loading={busy === 'report'} disabled={!!busy || needsCheck} onClick={() => { void send(); }}>Envoyer le signalement</Button>
        {closed && newReport ? <Button variant="out" disabled={!!busy} onClick={() => setNewReport(false)}>Retour au dossier clos</Button> : <Button as="a" href={follow} variant="out">Annuler</Button>}</ActionBar>}>
      <Alert tone="warn" title={`Urgence pour ${s.pet_name} ?`}>Contacte d’abord un vétérinaire ou les secours. Ce formulaire ne remplace pas une aide immédiate.</Alert>
      {category === 'paiement' && <Alert tone="info" title="Signalement de paiement">Ce signalement ne déclenche ni annulation ni remboursement. Il permet de signaler la situation à l’équipe Furrix.</Alert>}
      {needsCheck && <Alert tone="warn" title="Envoi du signalement non confirmé" actions={<Button variant="out" size="sm" icon="retry" loading={busy === 'refresh'} disabled={!!busy} onClick={() => { void refresh(); }}>Actualiser le signalement</Button>}>La réponse a pu se perdre. Vérifie le dossier avant de renvoyer du contenu.</Alert>}
      {error ? <Alert tone="err" title={error} /> : null}
      <Card calm><Stack gap={4}>
        <Stack gap={2}><Text variant="label" as="p">De quoi s’agit-il ?</Text><OptionGroup aria-label="Catégorie" value={category} onChange={(v) => { if (!lock.current) setCategory(v); }} options={categories.map(c => ({ ...c, disabled: !!busy }))} /></Stack>
        <Field label="Décris ce qui s’est passé"><Textarea value={details} disabled={!!busy} maxLength={2000} rows={4} placeholder={`Dates, faits, échanges avec ${name}…`} onChange={(e) => { if (!lock.current) setDetails(e.target.value); }} /></Field>
      </Stack></Card>
      <Card calm><Stack gap={3}><Text variant="h3">Bloquer {name}</Text>
        <Text variant="body">Bloquer coupe la conversation, mais la demande, la réservation et le signalement restent consultables.</Text>
        {blocked ? <Alert tone="ok" title="Blocage effectué">{name} et toi ne pouvez plus vous écrire.</Alert>
          : <Row><Button variant="quiet" icon="block" loading={busy === 'block'} disabled={!!busy} onClick={() => { void block(); }}>Bloquer {name}</Button></Row>}
      </Stack></Card>
    </DetailLayout>
  </section>;
}
