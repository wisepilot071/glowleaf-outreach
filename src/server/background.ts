import { after } from "next/server";

/** Runs work after the response is sent (Vercel keeps the function alive); falls back to fire-and-forget outside a request. */
export function background(task: () => Promise<unknown>): void {
  const run = () => task().catch((e) => console.error("background task failed", e));
  try {
    after(run);
  } catch {
    void run();
  }
}
