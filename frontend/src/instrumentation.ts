export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { trustWindowsCertificates } = await import("./lib/windows-certificates");
    trustWindowsCertificates();
  }
}
