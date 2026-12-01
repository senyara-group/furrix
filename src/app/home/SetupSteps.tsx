import { Card, Stack, StatusBadge, Text } from "../../design-system";
import "./home.css";

export type SetupStep = { label: string; text: string; done?: boolean };

/** Les étapes jusqu'à la publication, en haut d'un formulaire de création (gardien, activité). */
export function SetupSteps({ title, steps, after }: { title: string; steps: SetupStep[]; after?: string }) {
  return (
    <Card calm className="app-setup-steps">
      <Stack gap={3}>
        <Text variant="kicker" as="h2">
          {title}
        </Text>
        <ol>
          {steps.map((step, i) => (
            <li key={step.label}>
              <StatusBadge status={step.done ? "ok" : "draft"}>{step.done ? "Fait" : `Étape ${i + 1}`}</StatusBadge>
              <div>
                <strong>{step.label}</strong>
                <Text variant="body-sm">{step.text}</Text>
              </div>
            </li>
          ))}
        </ol>
        {after && <Text variant="body-sm">{after}</Text>}
      </Stack>
    </Card>
  );
}
