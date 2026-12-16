import { createApp } from "./app.js";
import { databasePathFromEnv } from "./db.js";

const port = Number(process.env.PORT || 4000);
const databasePath = databasePathFromEnv();
const { app, db } = createApp({ databasePath });

const server = app.listen(port, () => {
  console.log(`VerityGate tasks server listening on http://127.0.0.1:${port}`);
});

function shutdown(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
