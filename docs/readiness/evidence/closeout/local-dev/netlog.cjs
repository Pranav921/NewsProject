/* eslint-disable @typescript-eslint/no-require-imports -- a CommonJS preload for node --require */
// Preloaded into `npm run dev` (NODE_OPTIONS=--require) to record every host the server
// processes connect to. Records host and port only, never a URL path, header or body.
const fs = require("node:fs");
const net = require("node:net");

const LOG = process.env.KICKER_NETLOG;
const seen = new Set();
function record(host, port) {
  const entry = `${host}:${port}`;
  if (!LOG || seen.has(entry)) return;
  seen.add(entry);
  try {
    fs.appendFileSync(LOG, `${process.pid} ${entry}\n`);
  } catch {}
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  try {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (first && typeof first === "object") {
      if (first.path) record("unix", first.path);
      else record(first.host ?? "localhost", first.port);
    } else if (typeof first === "number" || /^\d+$/.test(String(first))) {
      record(typeof args[1] === "string" ? args[1] : "localhost", first);
    }
  } catch {}
  return connect.apply(this, args);
};
