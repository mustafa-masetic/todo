import { cpSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../src/migrations", import.meta.url));
const target = fileURLToPath(new URL("../dist/migrations", import.meta.url));

if (!existsSync(source)) {
  throw new Error(`Missing migrations directory: ${source}`);
}
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
