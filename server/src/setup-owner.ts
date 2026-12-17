import { createOwnerAccount, ownerExists, validateOwnerPassword } from "./auth.js";
import { databasePathFromEnv, openDatabase } from "./db.js";

function argumentValue(name: string): string | undefined {
  const equalsPrefix = `${name}=`;
  const equals = process.argv.find((argument) => argument.startsWith(equalsPrefix));
  if (equals) return equals.slice(equalsPrefix.length);
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

async function main(): Promise<void> {
  if (process.argv.some((argument) => argument === "--password" || argument.startsWith("--password="))) {
    throw new Error("Never pass the password as a command-line argument. Use OWNER_PASSWORD or standard input.");
  }

  const email = argumentValue("--email");
  const name = argumentValue("--name");
  const ensureOwner = process.argv.includes("--ensure-owner");
  if (!email || !name) {
    throw new Error("Usage: pnpm --filter server setup:owner --email <email> --name \"<name>\" [--ensure-owner]");
  }

  const db = openDatabase(databasePathFromEnv());
  try {
    if (ensureOwner && ownerExists(db)) {
      console.log("An owner already exists; nothing to do.");
      return;
    }

    let password = process.env.OWNER_PASSWORD ?? "";
    if (!password && !process.stdin.isTTY) {
      password = await readStdin();
    }
    if (!password) {
      throw new Error("Provide the password in OWNER_PASSWORD or pipe it on standard input.");
    }
    const passwordError = validateOwnerPassword(password);
    if (passwordError) throw new Error(passwordError);

    const account = createOwnerAccount(db, { email, name, password });
    console.log(`Owner created for ${account.email} as actor ${account.actor.id}.`);
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
