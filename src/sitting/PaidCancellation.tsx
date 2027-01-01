import { Alert, Button, ButtonRow, Card, DetailLayout, Note, PageHeader, Recap, RecapRow, Separator, Stack, StatusBadge, Steps, Text, Who } from '../design-system';
import { gardeHref } from './links';
import { money, period, units } from './format';
import type { MySitting } from './types';
import type { FurrixClient } from '../services/supabaseClient';
import { PaidCancellationSandboxView } from './PaidCancellationSandboxView';
import { paidSandboxUiEnabled } from './paidCancellationSandbox';

const go = (href: string) => { window.location.hash = href; };

/**
 * Annulation d'une garde déjà payée : parcours préparé, **non ouvert**.
 * Le serveur refuse aujourd'hui toute modification d'une garde ayant un paiement (garde-fou volontaire) ;
 * cet écran l'explique au lieu de proposer une action qui échouerait. Aucun remboursement n'est lancé.
 * Les règles (qui demande, qui valide, montant, frais, commission) restent à décider : voir docs/Paiements_Annulation_Remboursement.md.
 */
export function PaidCancellationView({ s, client }: { s: MySitting; client?: FurrixClient }) {
  if(client && paidSandboxUiEnabled())return <PaidCancellationSandboxView key={s.id+':'+s.role} client={client} s={s}/>;
  const owner = s.role === 'owner';
  const name = s.other_name?.trim() || (owner ? 'Le gardien' : 'Le propriétaire');
  const paid = s.units * s.unit_price_cents;
  const follow = gardeHref({ vue: 'suivi', demande: s.id });
  return <section aria-label="Annuler une garde payée">
    <PageHeader back={{ label: 'Réservation', onClick: () => go(follow) }} title="Annuler une garde payée" status={<StatusBadge status="ok">Réservée et payée</StatusBadge>} showTitleOnPhone />
    <DetailLayout
      aside={<Card calm><Stack gap={3}><Who initials={name.charAt(0).toUpperCase()} name={name} subtitle={`${units(s.service, s.units)} · ${s.pet_name}`} /><Separator />
        <p className="gd-ln"><b className="fx-num">{period(s.starts_at, s.ends_at)}</b></p><Separator />
        <Recap>
          <RecapRow label="Payé" value={money(paid)} />
          <RecapRow label="Remboursable" value="selon conditions, non fixées" open />
          <RecapRow label="Commission Furrix" value="à décider" open />
          <RecapRow label="Frais Stripe" value="à décider" open />
        </Recap></Stack></Card>}
      actions={<ButtonRow>
        <Button as="a" href={follow} variant="out">Garder la réservation</Button>
        <Button as="a" href={gardeHref({ vue: 'probleme', demande: s.id, motif: 'paiement' })} variant="ink">Contacter l’équipe Furrix</Button>
      </ButtonRow>}>
      <Alert tone="info" title="L’annulation d’une garde payée n’est pas encore ouverte">
        Pendant la phase de test, Furrix ne lance aucun remboursement depuis l’application. Ta réservation reste valable. Si tu ne peux pas assurer ou utiliser cette garde, préviens {name} dans la conversation et contacte l’équipe Furrix.
      </Alert>
      <Card><Stack gap={4}>
        <Text variant="h2">Comment cela fonctionnera</Text>
        <Steps label="Étapes d’une annulation après paiement" steps={[
          { label: owner ? 'Tu demandes l’annulation' : 'Tu demandes l’annulation (gardien)' },
          { label: 'Le montant remboursable s’affiche, chiffré' },
          { label: 'Tu confirmes' },
          { label: 'Validation selon les règles Furrix' },
          { label: 'Remboursement par Stripe, puis garde annulée' },
        ]} />
        <Note>Le montant remboursé, les frais et la part de commission seront affichés avant toute confirmation. Rien n’est remboursé tant que Stripe ne l’a pas confirmé.</Note>
        <Button variant="danger" disabled>Demander l’annulation (bientôt)</Button>
      </Stack></Card>
    </DetailLayout>
  </section>;
}
