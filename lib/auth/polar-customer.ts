/**
 * Polar customer lifecycle that must not depend on the Better Auth plugin:
 * linking at checkout, and cancelling billing before an account is deleted.
 */
import type { Polar } from "@polar-sh/sdk";
import { createLogger } from "@/lib/logger";

const logger = createLogger("polar-customer");
const TIMEOUT_MS = 10_000;

/** Statuses after which Polar can no longer charge the customer. */
const ENDED_STATUSES = new Set(["revoked", "canceled", "incomplete_expired"]);

export interface BillingState {
  subscriptionId: string | null;
  status: string | null;
}

/** Billing could not be stopped, so the account must not be deleted. */
export class PolarCancellationError extends Error {
  constructor(cause: unknown) {
    super("Polar cancellation failed", { cause });
    this.name = "PolarCancellationError";
  }
}

export const POLAR_CANCELLATION_MESSAGE =
  "לא הצלחנו לבטל את המנוי ולכן החשבון לא נמחק. נסו שוב בעוד כמה דקות.";

/**
 * Cancel billing and erase the Polar customer before the user's rows go away.
 * Users who never subscribed may still have a customer record there (name and
 * email, from signup or an abandoned checkout), so it is erased for them too.
 * Throws PolarCancellationError only when a subscription that can still charge
 * could not be cancelled.
 */
export async function cancelPolarBilling(
  userId: string,
  billing: BillingState | null,
  getClient: () => Pick<Polar, "customers">
): Promise<void> {
  try {
    await getClient().customers.deleteExternal(
      { externalId: userId, anonymize: true },
      { timeoutMs: TIMEOUT_MS }
    );
  } catch (error) {
    if ((error as { statusCode?: number } | null)?.statusCode === 404) return; // already gone
    logger.error("Failed to delete Polar customer", error, { userId, status: billing?.status ?? null });
    if (billing?.subscriptionId && !ENDED_STATUSES.has(billing.status ?? "")) throw new PolarCancellationError(error);
  }
}

/**
 * Attach an existing, unlinked Polar customer with this email to the user, so
 * webhooks carry our user id. Without one, checkout creates a linked customer
 * from `externalCustomerId`. Polar never allows changing a set external id.
 */
export async function linkPolarCustomer(
  user: { id: string; email: string },
  client: Pick<Polar, "customers">
): Promise<void> {
  const { result } = await client.customers.list({ email: user.email }, { timeoutMs: TIMEOUT_MS });
  const existing = result.items[0];
  if (!existing || existing.externalId === user.id) return;
  if (existing.externalId) {
    logger.error("Polar customer email is linked to another user id", undefined, { userId: user.id });
    return;
  }
  await client.customers.update(
    { id: existing.id, customerUpdate: { externalId: user.id } },
    { timeoutMs: TIMEOUT_MS }
  );
}
