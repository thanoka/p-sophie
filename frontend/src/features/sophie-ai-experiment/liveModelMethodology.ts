import policy from "./liveModelPolicy.json";
export const approvedLivePolicy = policy;
/** Method approval is distinct from source verification and release approval. */
export function validateApprovedLiveMethodology(metadata: Record<string, unknown>): void {
  const s = metadata.validationSchedule as Record<string, unknown> | undefined;
  if (metadata.approvalReference !== policy.approvalReference || !s ||
      s.folds !== 3 || s.validationWeeksPerFold !== 8 || s.holdoutFraction !== 0.2 ||
      s.holdoutUntouchedDuringSelection !== true || !Number.isInteger(s.calendarWeeks) ||
      Number(s.calendarWeeks) < 1 || s.holdoutWeeks !== Number(s.calendarWeeks) - Math.floor(Number(s.calendarWeeks) * 0.8) ||
      s.initialTrainingCalendarWeeks !== Math.floor(Number(s.calendarWeeks) * 0.8) - 24 ||
      Number(s.initialTrainingCalendarWeeks) < 52) throw Error("APPROVED_LIVE_METHODOLOGY_REQUIRED");
}
