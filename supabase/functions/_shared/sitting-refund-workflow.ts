import { type SandboxRefundCommand, type SandboxRefundOutcome, sandboxRefundExecutor } from "./sitting-refund-sandbox.ts";

export type RefundWorkflowState = "unavailable" | "review_required" | "zero_refund_no_command" | "stripe_observed" | "retry_required" | "stale";
type RefundRepository = {
  /** Ces méthodes doivent utiliser le service role, une session Auth vérifiée et la politique serveur. */
  claim(request: string): Promise<unknown>;
  revalidate(request: string, claim: string): Promise<boolean>;
  finish(request: string, claim: string, outcome: SandboxRefundOutcome): Promise<unknown>;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Orchestration préparée, SANS endpoint. L'appelant ne reçoit ni secret ni identifiant Stripe. */
export function sandboxRefundWorkflow(
  config: Omit<Parameters<typeof sandboxRefundExecutor>[0], "authorize">,
  repository: RefundRepository,
) {
  const { enabled, project, secret } = config;
  const execute = sandboxRefundExecutor({
    ...config,
    authorize: (c) => repository.revalidate(c.request_id, c.claim),
  });
  return async (request: string): Promise<RefundWorkflowState> => {
    // Ne jamais prendre de bail si l'environnement n'est pas explicitement activé en test.
    if (!enabled || project !== "https://jemikzqgbpaivlujnfgl.supabase.co" ||
      !/^sk_test_[A-Za-z0-9]+$/.test(secret) || !uuid.test(request)) return "unavailable";
    let c: SandboxRefundCommand;
    try {
      const row = await repository.claim(request);
      if (!row || typeof row !== "object" || Array.isArray(row)) return "unavailable";
      const r = row as Record<string, unknown>;
      if (r.state === "review_required" || r.state === "stripe_observed" || r.state === "zero_refund_no_command") return r.state;
      if (r.state !== "sandbox_command" || r.request_id !== request || typeof r.claim !== "string" || !uuid.test(r.claim)) return "unavailable";
      // Seuls les champs de la commande de la base sont transmis à l'adaptateur.
      c = { ...r } as unknown as SandboxRefundCommand;
    } catch { return "unavailable"; }
    let outcome: SandboxRefundOutcome;
    try { outcome = await execute(c); }
    catch { outcome = { outcome: "review_required" }; }
    try {
      const result = await repository.finish(c.request_id, c.claim, outcome);
      // Seule la base confirme qu'une observation a été journalisée.
      if (result === "stripe_observed" || result === "retry_required" || result === "review_required" || result === "stale") return result;
      return "unavailable";
    } catch {
      // Ne pas relancer l'adaptateur ici : réponse potentiellement perdue après le POST.
      return "unavailable";
    }
  };
}
