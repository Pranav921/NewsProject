import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

// Starts and stops a `next dev` server, for the backend tests and `npm run dev:check`.

const START_TIMEOUT_MS = 180_000;

// Never reuse a running server: it may hold real credentials.
function assertPortFree(url: string) {
  const { hostname, port } = new URL(url);
  return new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () => reject(new Error(`Port ${port} is already in use.`)));
    probe.listen(Number(port), hostname, () => probe.close(() => resolve()));
  });
}

export async function startApp(
  url: string,
  env: Record<string, string>,
  {
    stderr = "inherit",
    onSpawn,
  }: {
    stderr?: "inherit" | "ignore";
    /** Lets the caller stop a server that is still starting. */
    onSpawn?: (child: ChildProcess) => void;
  } = {},
) {
  await assertPortFree(url);
  const child = spawn(
    process.execPath,
    [path.resolve("node_modules/next/dist/bin/next"), "dev", "-H", "127.0.0.1", "-p", new URL(url).port],
    { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", stderr], detached: process.platform !== "win32" },
  );
  onSpawn?.(child);

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      if ((await fetch(`${url}/about`)).ok) return child;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stopApp(child);
  throw new Error("The app server did not start.");
}

// `next dev` runs the server in a child process, so the whole tree has to go.
export function stopApp(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    process.kill(-child.pid, "SIGTERM");
  }
}
