import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

// A stand-in for Resend's `POST /emails` that keeps what it is sent on disk.

export type CapturedEmail = {
  id: string;
  receivedAt: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
};

/** Listens on loopback only. Each run starts with an empty capture folder. */
export async function startCaptureServer({ dir, port }: { dir: string; port: number }) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let count = 0;

  const server = createServer((request, response) => {
    const reply = (status: number, payload: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      if (request.method !== "POST" || request.url !== "/emails") {
        return reply(404, { message: "Not found" });
      }

      let body: Record<string, unknown>;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return reply(422, { message: "The body is not JSON" });
      }

      const id = randomUUID();
      const record: CapturedEmail = { id, receivedAt: new Date().toISOString(), headers: request.headers, body };
      const file = path.join(dir, `${String((count += 1)).padStart(6, "0")}-${id}.json`);
      // Renamed into place so a spec never reads half a file.
      writeFileSync(`${file}.tmp`, JSON.stringify(record, null, 2));
      renameSync(`${file}.tmp`, file);
      reply(200, { id });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  const address = server.address() as AddressInfo;
  return {
    address: address.address,
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** The recordings, oldest first. */
export function readCaptures(dir: string): CapturedEmail[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), "utf8")) as CapturedEmail);
}
