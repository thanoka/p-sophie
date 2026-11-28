import { getVerifiedServerContext } from "../../../../lib/supabase-server";
import { blockedPurchaseLifecycleResponse } from "../../../../features/operations/purchasing/purchase-lifecycle";
export const dynamic = "force-dynamic";
/** Fail closed until an approved transactional repository and manager authorization are verified. */
function blockedResponse() {
  return blockedPurchaseLifecycleResponse(async () => (await getVerifiedServerContext()).identity.status);
}
export const GET = blockedResponse;
export const POST = blockedResponse;
