import "server-only";
import type { PreparationEvidence } from "../features/sophie-ai-experiment/authenticatedPreparationContract";

/** No production PK/status/pack/known-on evidence has been supplied by the team.
 * Replace only with reviewed owner-confirmed metadata, never request JSON or a fixture.
 * No credentials belong here. Null deliberately prevents paginated Live data loads. */
export const forecastPreparationEvidence: PreparationEvidence | null = null;
