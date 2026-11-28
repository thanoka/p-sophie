export interface AuthError { code?: string; status?: number }
export interface VerifiedIdentity { id: string }
export interface AuthPort {
  getSession(): Promise<{ data: { session: unknown | null }; error: AuthError | null }>;
  getUser(): Promise<{ data: { user: VerifiedIdentity | null }; error: AuthError | null }>;
  signInWithPassword(credentials: { email: string; password: string }): Promise<{ error: AuthError | null }>;
  signOut(options: { scope: "local" }): Promise<{ error: AuthError | null }>;
}
export type AuthResult = { status: "authenticated"; user: VerifiedIdentity } | { status: "unauthenticated" | "error"; reason: string };
export function validateLogin(email: string, password: string): string | null {
  if (!email.trim() || !password) return "MISSING_CREDENTIALS";
  if (email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "INVALID_EMAIL";
  if (password.length > 4096) return "INVALID_CREDENTIALS";
  return null;
}
/** Trust the Auth server's getUser result, never the user object from getSession. */
export async function verifyAuthenticatedUser(auth: Pick<AuthPort, "getUser">): Promise<AuthResult> {
  try {
    const result = await auth.getUser();
    if (result.error) {
      const status = result.error.status;
      return status === 0 || status === 429 || (status !== undefined && status >= 500)
        ? { status: "error", reason: "AUTH_UNAVAILABLE" }
        : { status: "unauthenticated", reason: "AUTHENTICATION_REQUIRED" };
    }
    if (!result.data.user?.id) return { status: "unauthenticated", reason: "AUTHENTICATION_REQUIRED" };
    return { status: "authenticated", user: { id: result.data.user.id } };
  } catch { return { status: "error", reason: "AUTH_UNAVAILABLE" }; }
}
export async function restoreAuthentication(auth: Pick<AuthPort, "getSession" | "getUser">): Promise<AuthResult> {
  try {
    const session = await auth.getSession();
    if (session.error) return { status: "error", reason: "SESSION_RESTORE_FAILED" };
    if (!session.data.session) return { status: "unauthenticated", reason: "NO_SESSION" };
    return verifyAuthenticatedUser(auth);
  } catch { return { status: "error", reason: "AUTH_UNAVAILABLE" }; }
}
export async function loginWithPassword(auth: AuthPort, email: string, password: string): Promise<AuthResult> {
  const invalid = validateLogin(email, password);
  if (invalid) return { status: "error", reason: invalid };
  try {
    const result = await auth.signInWithPassword({ email: email.trim(), password });
    if (result.error) return { status: "error", reason: result.error.code === "invalid_credentials" ? "INVALID_CREDENTIALS" : "SIGN_IN_FAILED" };
    return restoreAuthentication(auth);
  } catch { return { status: "error", reason: "AUTH_UNAVAILABLE" }; }
}
export async function logoutCurrentSession(auth: AuthPort): Promise<{ success: boolean }> {
  try {
    const result = await auth.signOut({ scope: "local" });
    if (result.error) return { success: false };
    const session = await auth.getSession();
    return { success: !session.error && !session.data.session };
  } catch { return { success: false }; }
}
export function isPublicAuthPath(pathname: string) {
  const route = pathname.replace(/\/+$/, "");
  return route === "/login" || route === "/pos/scan";
}

export function getPostLoginPath(next: string | null): string {
  if (!next?.startsWith("/") || next.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(next)) return "/";

  const { pathname, search, hash } = new URL(next, "https://stocksophie.invalid");
  if (pathname.startsWith("//") || /^\/(?:api|_next)(?:\/|$)/.test(pathname) || isPublicAuthPath(pathname)) return "/";
  return pathname + search + hash;
}

export function getLoginPath(next: string): string {
  const destination = getPostLoginPath(next);
  return destination === "/" ? "/login/" : "/login/?next=" + encodeURIComponent(destination);
}
