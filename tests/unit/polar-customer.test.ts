import type { Polar } from "@polar-sh/sdk";
import { cancelPolarBilling, linkPolarCustomer, PolarCancellationError } from "../../lib/auth/polar-customer";
import { eq, ok, run } from "./_state-harness";

type Client = Pick<Polar, "customers">;
const deleting = (error?: unknown) => {
  const calls: unknown[] = [];
  const client = {
    customers: { deleteExternal: async (r: unknown) => { calls.push(r); if (error) throw error; } },
  } as unknown as Client;
  return { calls, get: () => client };
};
const rejects = async (p: Promise<unknown>): Promise<unknown> => p.then(() => null, (e: unknown) => e);
const live = { subscriptionId: "s1", status: "active" };
const down = Object.assign(new Error("polar down"), { statusCode: 503 });

const linking = (items: unknown[]) => {
  const updates: unknown[] = [];
  const client = {
    customers: { list: async () => ({ result: { items } }), update: async (r: unknown) => { updates.push(r); } },
  } as unknown as Client;
  return { updates, client };
};
const user = { id: "u1", email: "user@example.com" };

run("polar customer lifecycle", [
  ["never subscribed → customer record is erased, a failure never blocks", async () => {
    const d = deleting(down);
    await cancelPolarBilling("u1", { subscriptionId: null, status: null }, d.get);
    await cancelPolarBilling("u1", null, d.get);
    eq(d.calls.length, 2, "calls");
  }],
  ["live subscription is cancelled", async () => {
    const d = deleting();
    await cancelPolarBilling("u1", live, d.get);
    eq(d.calls.length, 1, "calls");
  }],
  ["live subscription + Polar failure → fails closed", async () => {
    for (const status of ["active", "trialing", "past_due", "unpaid", null]) {
      const e = await rejects(cancelPolarBilling("u1", { subscriptionId: "s1", status }, deleting(down).get));
      ok(e instanceof PolarCancellationError, `status ${status}`);
    }
  }],
  ["customer not found counts as cancelled", async () => {
    const gone = Object.assign(new Error("nope"), { statusCode: 404 });
    eq(await rejects(cancelPolarBilling("u1", live, deleting(gone).get)), null, "404");
  }],
  ["ended subscription never blocks deletion", async () => {
    eq(await rejects(cancelPolarBilling("u1", { subscriptionId: "s1", status: "revoked" }, deleting(down).get)), null, "revoked");
  }],
  ["checkout links only an unlinked customer", async () => {
    const none = linking([]);
    await linkPolarCustomer(user, none.client);
    eq(none.updates.length, 0, "no customer");
    const mine = linking([{ id: "c1", externalId: "u1" }]);
    await linkPolarCustomer(user, mine.client);
    eq(mine.updates.length, 0, "already linked");
    const free = linking([{ id: "c1", externalId: null }]);
    await linkPolarCustomer(user, free.client);
    eq(free.updates.length, 1, "linked");
    const other = linking([{ id: "c1", externalId: "u2" }]);
    await linkPolarCustomer(user, other.client);
    eq(other.updates.length, 0, "belongs to someone else");
  }],
]);
