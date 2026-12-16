export function ownerCredentials(): { email: string; password: string } {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) {
    throw new Error("E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD are required for Playwright tests.");
  }
  return { email, password };
}

export function uniqueProjectKey(prefix = "T"): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const suffix = Array.from({ length: 3 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `${prefix}${suffix}`.slice(0, 5).toUpperCase();
}
