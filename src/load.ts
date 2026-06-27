import { promises as fs } from "node:fs";
import path from "node:path";

const SAVE_DIR = path.join(process.cwd(), "saved");

export async function loadConversation(id: string): Promise<string[]> {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, "");
  const file = path.join(SAVE_DIR, `${safe}.json`);

  const raw = await fs.readFile(file, "utf8");
  const parsed: any = JSON.parse(raw);

  // Canonical format
  if (Array.isArray(parsed?.history) && parsed.history.every((x: any) => typeof x === "string")) {
    return parsed.history;
  }

  // Backward-compat: accept direct string[]
  if (Array.isArray(parsed) && parsed.every((x: any) => typeof x === "string")) {
    return parsed;
  }

  throw new Error("Unrecognized save format (expected {history: string[]}).");
}


