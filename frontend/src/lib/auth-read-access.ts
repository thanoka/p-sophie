import type { ProbeClient } from "../features/sophie-ai-experiment/supabaseLiveAccess";
import { probeLiveReadAccess } from "../features/sophie-ai-experiment/supabaseLiveAccess";
import { verifyAuthenticatedUser, type AuthPort } from "./auth";

/** Diagnostic reference only. Never used to allow/deny login; RLS decides data access. */
const readPolicyReference = "81ffc394-f8e5-4f1d-923d-d253414429f1";
export async function verifyAuthenticatedReads(client: ProbeClient & { auth: Pick<AuthPort, "getUser"> }) {
  const identity = await verifyAuthenticatedUser(client.auth);
  if (identity.status !== "authenticated") return { authenticated: false as const, userMatchesPolicyReference: null, reports: [] };
  return { authenticated: true as const, userMatchesPolicyReference: identity.user.id === readPolicyReference, reports: await probeLiveReadAccess(client) };
}
