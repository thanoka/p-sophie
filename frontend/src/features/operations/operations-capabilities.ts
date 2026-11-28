export type OperationsCapabilities = { verified: boolean; canWrite: boolean; role: string | null; reason: string; canDeleteSupplier: false };
export const blockedOperations: OperationsCapabilities = {verified:false,canWrite:false,role:null,reason:"Authenticated Operations capability verification is required.",canDeleteSupplier:false};
/** The database checks the Operations role again whenever a command is saved. */
export function operationsCapabilitiesForRole(role: unknown): OperationsCapabilities {
  const verified = role === "viewer" || role === "operator" || role === "pos";
  return {
    verified,
    canWrite: role === "operator",
    role: verified ? role : null,
    reason: role === "operator" ? "Operations operator permission verified." : "Operations operator permission is required.",
    canDeleteSupplier: false,
  };
}
