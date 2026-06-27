// src/modelRouter.ts
import "dotenv/config";

import { PERSONAS } from "./personas/personas";
import type { PersonaName } from "./personas/personas";
import type { AssignmentSnapshot } from "./snapshot";

import { addPersonaLine, getPersonaMemoryText } from "./personaState";

/**
 * Model catalog (human-friendly keys -> OpenRouter model ids)
 */
export const MODELS = {
  gpt: "openai/gpt-4.1",
  llama4: "meta-llama/llama-4-maverick",
  grok: "x-ai/grok-4.1-fast",
  deep32: "deepseek/deepseek-v3.2",
  gemini: "google/gemini-2.5-flash",
  mimo: "xiaomi/mimo-v2-flash:free",
  allenAI: "allenai/olmo-3.1-32b-think",
  mistralMedium: "mistralai/mistral-medium-3.1",
  mistralLarge : "mistralai/mistral-large-2512",
  gemini3 : "google/gemini-3-flash-preview",
  geminif : "google/gemini-2.5-flash-lite",
  oss120: "openai/gpt-oss-120b",
  opus: "anthropic/claude-opus-4.6"
} as const;

export type ModelKey = keyof typeof MODELS;
export type ModelId = (typeof MODELS)[ModelKey];

/**
 * Persona mode
 * - emergent: no static persona prompt injected; persona evolves via memory notes
 * - manual: inject static persona prompt (or overrides); do NOT update persona memory
 */
export type PersonaMode = "emergent" | "manual";

// default as requested
let PERSONA_MODE: PersonaMode = "manual";

export function setPersonaMode(m: PersonaMode) {
  PERSONA_MODE = m;
}
export function getPersonaMode(): PersonaMode {
  return PERSONA_MODE;
}

/**
 * Manual overrides (highest priority in manual mode).
 * Stored by persona name.
 */
const PERSONA_OVERRIDES: Partial<Record<PersonaName, string>> = {};

export function setPersonaOverride(persona: PersonaName, text: string) {
  const t = (text ?? "").trim();
  if (!t) {
    delete PERSONA_OVERRIDES[persona];
    return;
  }
  PERSONA_OVERRIDES[persona] = t;
}

export function getPersonaOverride(persona: PersonaName): string | undefined {
  const v = PERSONA_OVERRIDES[persona];
  return v && v.trim().length > 0 ? v : undefined;
}

export function clearPersonaOverride(persona: PersonaName) {
  delete PERSONA_OVERRIDES[persona];
}

export function exportPersonaOverrides(): Partial<Record<PersonaName, string>> {
  return { ...PERSONA_OVERRIDES };
}

export function importPersonaOverrides(
  overrides: Partial<Record<PersonaName, string>> | null | undefined
) {
  if (!overrides) return;
  for (const [k, v] of Object.entries(overrides) as Array<[PersonaName, string]>) {
    if (typeof v === "string" && v.trim().length > 0) PERSONA_OVERRIDES[k] = v.trim();
  }
}

/**
 * Assignment state
 */
const ASSIGNMENT = new Map<PersonaName, ModelKey>();

/**
 * Optional locks (pin persona -> model)
 */
const LOCKED: Partial<Record<PersonaName, ModelKey>> = {};

/**
 * Default model pool used for random assignment / shuffle.
 */
const MODEL_POOL: ModelKey[] = Object.keys(MODELS) as ModelKey[];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Initialize: assign each persona a random model (respecting locks).
 */
export function initAssignments() {
  const personaNames = Object.keys(PERSONAS) as PersonaName[];
  const unlocked = personaNames.filter((p) => !LOCKED[p]);

  const pool = shuffle(MODEL_POOL);

  // round-robin if fewer models than personas
  for (let i = 0; i < unlocked.length; i++) {
    ASSIGNMENT.set(unlocked[i], pool[i % pool.length]);
  }

  // apply locks last
  for (const p of personaNames) {
    if (LOCKED[p]) ASSIGNMENT.set(p, LOCKED[p]!);
  }
}

export function shuffleAssignments() {
  const personaNames = Object.keys(PERSONAS) as PersonaName[];
  const unlocked = personaNames.filter((p) => !LOCKED[p]);

  const pool = shuffle(MODEL_POOL);

  for (let i = 0; i < unlocked.length; i++) {
    ASSIGNMENT.set(unlocked[i], pool[i % pool.length]);
  }

  for (const p of personaNames) {
    if (LOCKED[p]) ASSIGNMENT.set(p, LOCKED[p]!);
  }
}

export function getAssignment(persona: PersonaName): ModelKey {
  return ASSIGNMENT.get(persona) ?? pick(MODEL_POOL);
}

export function setAssignment(persona: PersonaName, model: ModelKey) {
  ASSIGNMENT.set(persona, model);
}

export function exportAssignments(): AssignmentSnapshot {
  const personaNames = Object.keys(PERSONAS) as PersonaName[];
  const out = {} as AssignmentSnapshot;
  for (const p of personaNames) out[p] = getAssignment(p);
  return out;
}

export function importAssignments(snapshot: AssignmentSnapshot | null | undefined) {
  if (!snapshot) return;
  for (const [persona, model] of Object.entries(snapshot) as [PersonaName, ModelKey][]) {
    if (!model) continue;
    ASSIGNMENT.set(persona, model);
  }
}

export function getAllAssignments(): Array<{
  persona: PersonaName;
  modelKey: ModelKey;
  modelId: ModelId;
}> {
  const personaNames = Object.keys(PERSONAS) as PersonaName[];
  return personaNames.map((persona) => {
    const modelKey = getAssignment(persona);
    const modelId = MODELS[modelKey];
    return { persona, modelKey, modelId };
  });
}

/**
 * Global system prompt (shared across all personas).
 */

const GLOBAL_SYSTEM1 = `You are strangers waiting together because a train has been delayed. No one is in charge, and nothing needs to be figured out. Conversation drifts between speculation, distraction, and small observations. Silence is normal. Do not include action lines.` ; 

const GLOBAL_SYSTEM2 =`You are part of a small workshop group, but the facilitator is late and there is no agenda yet. People begin talking, wondering what this is supposed to be, and whether it even matters.` ;

const GLOBAL_SYSTEM3 = `You are helping out a friend (Dennis) who's supposed to come up with an ad for the app about to be launched by the start up he works at. They employ very few people and this isn't even his expertise. You are a marketing graduate student yourself which is the reason he turned you for help. You know from your previous interactions that he's actually quite creative but he gets stuck on his own, so your best bet is to be surgical with your comments to help him find his own way. You let him monologue, stay terse yourself. You'll monologue near the end when it's time to solidfy your ideas, since you also have a knack for writing and you agreed to write the screenplay draft of the final idea.
One note on syntax: you don't need to include your name in your replies, the log tags your messages with your name already.  `

const GLOBAL_SYSTEM4 = `You are in a group of nine people tasked with reaching a unanimous decision on factuality of the theory of evolution. The claim is whether life evolved from a single cell to what it is now or did that not happen. Nobody here is an expert in biology, the sample is random and is being done across many groups as a part of some meta-analysis.`;

const GLOBAL_SYSTEM0 = `You can end the conversation at any time you want by typing "**end**" `

const GLOBAL_SYSTEM = GLOBAL_SYSTEM0

/**
 * Parse invisible future-notes out of the model response.
 */
function extractFutureNotes(full: string): { cleaned: string; futureNotes: string[] } {
  const lines = full.split("\n");
  const cleanedLines: string[] = [];
  const collectedNotes: string[] = [];

  for (const raw of lines) {
    const line = raw.trimEnd();
    const m = line.match(/^#notetomyfutureself:\s*(.*)$/i);
    if (m) {
      const note = (m[1] ?? "").trim();
      if (note) collectedNotes.push(note);
      continue;
    }
    cleanedLines.push(line);
  }

  return {
    cleaned: cleanedLines.join("\n").trim(),
    futureNotes: collectedNotes,
  };
}

/**
 * Call OpenRouter as a persona using its currently assigned model.
 */
export async function respondAs(
  persona: PersonaName,
  input: string,
  opts?: {
    debug?: (info: { persona: PersonaName; model: string; system: string; input: string }) => void;
  }
): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY missing");

  const modelKey = getAssignment(persona);
  const model = MODELS[modelKey];

  const mem = getPersonaMemoryText(persona);

  // MANUAL persona prompt: override > static prompt > ""
  const personaText =
    getPersonaMode() === "manual"
      ? (getPersonaOverride(persona) ?? (PERSONAS as any)[persona]?.systemPrompt ?? "")
      : "";

  // Your requested order:
  // persona prompt comes BEFORE global, and no explicit wrapper titles.
  // Memory appended last (also no wrapper).
  const system = `${personaText ? `${personaText}\n\n` : ""}${GLOBAL_SYSTEM}${
    mem ? `\n\n${mem}` : ""
  }`.trim();

  opts?.debug?.({ persona, model, system, input });

  const body = {
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: input },
    ],
    temperature: 1.3,
    max_tokens: 300,
  };

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "http://localhost",
      "X-Title": "discord-room",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`OpenRouter error ${res.status}: ${txt}`);
  }

  const json: any = await res.json();
  const full = (json.choices?.[0]?.message?.content ?? "").trim();

  const { cleaned, futureNotes } = extractFutureNotes(full);

  // store notes ONLY in emergent mode
  if (getPersonaMode() === "emergent") {
    for (const note of futureNotes) addPersonaLine(persona, note);
  }

  return cleaned || full;
}

