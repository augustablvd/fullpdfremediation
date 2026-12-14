#!/usr/bin/env node
/** Production entry point:  node src/server.js  (configure with LIFTLAB_* environment variables). */
import { pathToFileURL } from "node:url";
import { settings, VERSION } from "./config.js";
import { close, connect } from "./db.js";
import { createApp, initAdmin } from "./app.js";

export async function start({ port = settings.port, host = settings.host, quiet = false } = {}) {
  await connect();
  await initAdmin();
  const app = createApp();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      if (!quiet) console.log(`[liftlab] v${VERSION} listening on http://${host}:${server.address().port} (public URL ${settings.publicUrl})`);
      resolve(server);
    });
    server.on("error", reject);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start();
  const shutdown = () => server.close(async () => {
    await close();
    process.exit(0);
  });
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
