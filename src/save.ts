import { promises as fs } from "node:fs";
import path from "node:path";
import { exportPersonaMemory } from "./personaState";

const SAVE_DIR = "Users/denizyuksel/Desktop/dc/room/saves"

export async function saveConversation(id: string, history: string[]) {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, "");
  await fs.mkdir(SAVE_DIR, { recursive: true });

  const file = path.join(SAVE_DIR, `${safe}.json`);

  const payload = {
    version: 1,
    savedAt: new Date().toISOString(),
    history, // ✅ save exactly as-is, no trim/filter/slice
  };

  await fs.writeFile(file, JSON.stringify(payload, null, 2), "utf8");

}


