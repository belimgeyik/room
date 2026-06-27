// src/discord.ts
import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { Client, GatewayIntentBits, Message } from "discord.js";

import {
  initAssignments,
  getAllAssignments,
  exportAssignments,
  importAssignments,
  shuffleAssignments,
  setPersonaMode,
  getPersonaMode,
  setAssignment,
} from "./modelRouter";

import { PERSONAS } from "./personas/personas";
import type { PersonaName } from "./personas/personas";

import { sendViaWebhook } from "./webhooks";
import { respondAs } from "./modelRouter";

import { saveSnapshot, loadSnapshot } from "./snapshot";
import { dumpAllPersonaMemory, exportPersonaMemory, importPersonaMemory } from "./personaState";
console.log(">>> discord.ts reached top <<<", new Date().toISOString());
// ---- Known model keys (for command validation + /models UX only) ----
console.log("TOP", Date.now());

const KNOWN_MODELS = {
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
  oss120 : "openai/gpt-oss-120b",
  opus: "anthropic/claude-opus-4.6"



} as const;

let DEBUG_PROMPTS = false;

// ---- Simple in-memory conversation history ----
const HISTORY: string[] = [];
const MAX_HISTORY = 40;
const USER_NAME = "Dennis";

function pushHistory(line: string) {
  HISTORY.push(line);
  if (HISTORY.length > MAX_HISTORY) HISTORY.shift();
}

function buildPrompt(extra?: string) {
  const base = HISTORY.join("\n");
  return extra ? `${base}\n${extra}` : base;
}

// "#zerian" -> "Zerian"
function normalizePersonaTag(rawTag: string): PersonaName {
  return (
    rawTag.slice(1).charAt(0).toUpperCase() + rawTag.slice(2).toLowerCase()
  ) as PersonaName;
}

const PERSONA_LIST = Object.keys(PERSONAS) as PersonaName[];
let lastSpeaker: PersonaName | null = null;

let lockedPersona: PersonaName | null = null;

function fmtLock() {
  return lockedPersona ? `🔒 Locked to **${lockedPersona}**` : "🔓 Not locked";
}

console.log("[discord.ts] loaded", new Date().toISOString());
process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", e));
process.on("uncaughtException", (e) => console.error("[uncaughtException]", e));
function pickRandomPersona(exclude?: PersonaName | null): PersonaName {

  if (PERSONA_LIST.length === 0) throw new Error("No personas configured.");
  if (PERSONA_LIST.length === 1) return PERSONA_LIST[0];

  const candidates = exclude
    ? PERSONA_LIST.filter((p) => p !== exclude)
    : [...PERSONA_LIST];

  const pool = candidates.length ? candidates : PERSONA_LIST;
  return pool[Math.floor(Math.random() * pool.length)];
}

// ---- prompt debug helpers ----
function clip(s: string, max = 2400) {
  if (!s) return "";
  return s.length > max ? s.slice(0, max) + `\n… [clipped ${s.length - max} chars]` : s;
}

function logPrompt(turnId: string, persona: string, model: string, system: string, user: string) {
  console.log(`\n===== TURN ${turnId} | ${persona} | ${model} =====`);
  console.log(`--- SYSTEM (${system.length} chars) ---\n${clip(system)}`);
  console.log(`--- USER (${user.length} chars) ---\n${clip(user)}`);
  console.log("===== END TURN =====\n");
}
// ---- Discord client ----
console.log("[boot] before client");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    // GatewayIntentBits.DirectMessages, // enable only if you really need DMs
  ],
});

console.log("[boot] after client");

// Node-level safety nets (ONLY ONCE)
process.on("unhandledRejection", (e) => console.error("[node] unhandledRejection", e));
process.on("uncaughtException", (e) => console.error("[node] uncaughtException", e));

// Discord-level safety nets (ONLY ONCE)
client.on("error", (e) => console.error("[discord] client error", e));
client.on("shardError", (e) => console.error("[discord] shard error", e));
client.on("shardReady", (id) => console.log("[discord shardReady]", id));
client.on("shardDisconnect", (event, id) =>
  console.log("[discord shardDisconnect]", id, event?.reason)
);
client.on("shardReconnecting", (id) => console.log("[discord shardReconnecting]", id));

// Optional: keep OFF unless actively debugging (can include sensitive info)
const DEBUG_DISCORD = false;
if (DEBUG_DISCORD) {
  client.on("debug", (m) => console.log("[discord debug]", m));
  client.on("warn", (m) => console.warn("[discord warn]", m));
}

const readyAlarm = setTimeout(
  () => console.error("[boot] still no ready after 15s"),
  15000
);

function onClientReady() {
  clearTimeout(readyAlarm);

  console.log("🤖 Logged in as", client.user?.tag);
  console.log(`Mode: ${getPersonaMode()}`);
  console.log("Personas:", PERSONA_LIST.join(", "));
  console.log("=== Persona → Model mapping ===");
  for (const { persona, modelKey, modelId } of getAllAssignments()) {
    console.log(`${persona.padEnd(10)}  ${String(modelKey).padEnd(14)}  ${modelId}`);
  }
  console.log("==============================");
}

// discord.js v14
client.once("ready", () => {
  try {
    onClientReady();
  } catch (e) {
    console.error("[ready handler crashed]", e);
  }
});

// forward-compat for discord.js v15 (harmless in v14)
(client as any).once?.("clientReady", () => {
  try {
    onClientReady();
  } catch (e) {
    console.error("[clientReady handler crashed]", e);
  }
});

async function main() {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    console.error("[boot] DISCORD_BOT_TOKEN missing (check .env + var name).");
    process.exit(1);
  }

  console.log("[boot] calling login…");
  await client.login(token);
}

main().catch((e) => {
  console.error("[boot] fatal", e);
  process.exit(1);
});


// --- dedupe guard (prevents accidental double-processing) ---
const seenMsgIds = new Set<string>();

client.on("messageCreate", async (message: Message) => {
  // ignore bots + webhooks (prevents echo loops)
  if (message.author.bot) return;
  if (message.webhookId) return;

  // idempotency guard (some clients can deliver duplicates)
  if (seenMsgIds.has(message.id)) return;
  seenMsgIds.add(message.id);
  setTimeout(() => seenMsgIds.delete(message.id), 60_000);

  const content = (message.content || "").trim();
  if (!content) return;

  const isDot = content === ".";
  const isCommand = content.startsWith("/");

  // ---- Commands (never stored, never passed to personas) ----
  if (content === "/who") {
    await message.reply(`Last speaker: ${lastSpeaker ?? "(none)"}`);
    return;
  }

  if (content === "/shuffle") {
    shuffleAssignments();
    await message.react("🔀").catch(() => {});
    return;
  }

  if (content.startsWith("/toggle")) {
  const parts = content.trim().split(/\s+/);
  const arg = (parts[1] || "").trim();

  if (!arg) {
    await message.reply(`Usage: /toggle <persona> | /toggle off\n${fmtLock()}`);
    return;
  }

  if (arg.toLowerCase() === "off") {
    lockedPersona = null;
    await message.reply(`🔓 Lock disabled.`);
    return;
  }

  const persona =
    (arg.charAt(0).toUpperCase() + arg.slice(1).toLowerCase()) as PersonaName;

  if (!PERSONA_LIST.includes(persona)) {
    await message.reply(
      `Unknown persona "${arg}". Available: ${PERSONA_LIST.join(", ")}`
    );
    return;
  }

  lockedPersona = persona;
  await message.reply(`🔒 Locked to **${lockedPersona}**.`);
  return;
}
  if (content === "/models") {
    const lines = Object.entries(KNOWN_MODELS).map(([k, v]) => `• \`${k}\` → ${v}`);
    await message.reply(`**Available models**\n\n${lines.join("\n")}`);
    return;
  }

  if (content === "/assignments") {
    const rows = getAllAssignments();
    const lines = rows.map(({ persona, modelKey, modelId }) =>
      `• **${persona}** → \`${String(modelKey)}\`\n  ${modelId}`
    );
    await message.reply(`**Current persona → model assignments**\n\n${lines.join("\n")}`);
    return;
  }

  if (content === "/debug on") {
    DEBUG_PROMPTS = true;
    await message.reply("Debug prompts: ON (printed to terminal)");
    return;
  }

  if (content === "/debug off") {
    DEBUG_PROMPTS = false;
    await message.reply("Debug prompts: OFF");
    return;
  }

  // /mode manual | emergent
  if (content.startsWith("/mode")) {
    const parts = content.split(/\s+/);
    const mode = (parts[1] || "").toLowerCase();
    if (mode === "manual" || mode === "emergent") {
      setPersonaMode(mode as any);
      await message.reply(`Persona mode set to: ${getPersonaMode()}`);
    } else {
      await message.reply("Usage: /mode manual | /mode emergent");
    }
    return;
  }

  // Alias commands
  if (content === "/manual") {
    setPersonaMode("manual");
    await message.reply(`Persona mode set to: ${getPersonaMode()}`);
    return;
  }

  if (content === "/emergent") {
    setPersonaMode("emergent");
    await message.reply(`Persona mode set to: ${getPersonaMode()}`);
    return;
  }

  // reset history (like restarting the program)
  if (content === "/reset") {
    HISTORY.length = 0;
    lastSpeaker = null;
    await message.reply("Room state reset (history cleared).");
    return;
  }

  if (content === "/prompts") {
    await message.react("📜").catch(() => {});
    console.log(dumpAllPersonaMemory(PERSONA_LIST));
    return;
  }

  if (content.startsWith("/save ")) {
    const id = content.slice("/save ".length).trim();
    if (!id) {
      await message.react("❓").catch(() => {});
      return;
    }
    try {
      await saveSnapshot({
        id,
        savedAt: new Date().toISOString(),
        history: HISTORY,
        assignments: exportAssignments(),
        lastSpeaker,
        personaMemory: exportPersonaMemory(),
      });
      await message.react("💾").catch(() => {});
    } catch (e) {
      console.error("Save error:", e);
      await message.react("⚠️").catch(() => {});
    }
    return;
  }

  if (content.startsWith("/load ")) {
    const id = content.slice("/load ".length).trim();
    if (!id) {
      await message.react("❓").catch(() => {});
      return;
    }
    try {
      const snap = await loadSnapshot(id);

      HISTORY.length = 0;
      HISTORY.push(...snap.history);

      importAssignments(snap.assignments);
      importPersonaMemory(snap.personaMemory);

      lastSpeaker = snap.lastSpeaker ?? null;

      await message.react("📥").catch(() => {});
    } catch (e) {
      console.error("Load error:", e);
      await message.react("⚠️").catch(() => {});
    }
    return;
  }

  // /append <persona|all> <modelKey>
  if (content.startsWith("/append ")) {
    const parts = content.trim().split(/\s+/);
    const target = parts[1];   // persona OR "all"
    const modelKey = parts[2]; // model key

    if (!target || !modelKey) {
      await message.reply(
        "Usage:\n" +
          "• /append <persona> <modelKey>\n" +
          "• /append all <modelKey>\n\n" +
          "Examples:\n" +
          "• /append boris haiku3\n" +
          "• /append all mistralMedium"
      );
      return;
    }

    if (!(modelKey in KNOWN_MODELS)) {
      await message.reply(
        `Unknown modelKey "${modelKey}". Available: ${Object.keys(KNOWN_MODELS).join(", ")}`
      );
      return;
    }

    if (target.toLowerCase() === "all") {
      for (const p of PERSONA_LIST) {
        setAssignment(p, modelKey as any);
      }
      await message.reply(`Assigned **all personas** → \`${modelKey}\``);
      return;
    }

    const persona =
      (target.charAt(0).toUpperCase() + target.slice(1).toLowerCase()) as PersonaName;

    if (!PERSONA_LIST.includes(persona)) {
      await message.reply(
        `Unknown persona "${target}". Available: ${PERSONA_LIST.join(", ")}`
      );
      return;
    }

    setAssignment(persona, modelKey as any);
    await message.reply(`Assigned **${persona}** → \`${modelKey}\``);
    return;
  }

  if (isCommand) return; // ignore any other /something

  // ---- reply context (not stored in history) ----
  let replyContext = "";
  if (message.reference?.messageId) {
    try {
      const ref = await message.channel.messages.fetch(message.reference.messageId);
      const refText = (ref.content || "").trim().slice(0, 1200);
      if (refText) {
        replyContext = `\n\n[You are replying to this message]\n${refText}\n[/end]`;
      }
    } catch {
      // ignore
    }
  }

  // ---- Detect explicit persona call ----
  let forcedPersona: PersonaName | null = null;
  let cleanedUserText: string | null = null;
  let isBareNameCall = false;

  if (content.startsWith("#")) {
    const [rawTag, ...rest] = content.split(" ");
    const personaName = normalizePersonaTag(rawTag);

    if (PERSONA_LIST.includes(personaName)) {
      forcedPersona = personaName;
      const prompt = rest.join(" ").trim();
      if (!prompt) {
        isBareNameCall = true; // "#velric"
        cleanedUserText = null;
      } else {
        cleanedUserText = prompt; // "#velric hi" -> "hi"
      }
    } else {
      cleanedUserText = content; // unknown tag treated as normal text
    }
  } else if (!isDot) {
    cleanedUserText = content;
  }

  // ---- History rules ----
  // - do NOT store: ".", any "/...", and bare "#name"
  if (!isDot && !isBareNameCall && cleanedUserText) {
    pushHistory(`${USER_NAME}: ${cleanedUserText}`);
  }

  // ---- Choose persona ----
  const chosen =
  forcedPersona ??
  lockedPersona ??
  pickRandomPersona(lastSpeaker);
  // ---- Build model input ----
  let stageInput = buildPrompt(replyContext);

  // cleanedUserText already in HISTORY

  const turnId = `${Date.now().toString(36)}-${message.id.slice(-4)}`;

  try {
    const reply = await (respondAs as any)(
      chosen,
      stageInput,
      DEBUG_PROMPTS
        ? {
            debug: ({ persona, model, system, input }: any) =>
              logPrompt(turnId, persona, model, system, input),
          }
        : undefined
    );

    pushHistory(`${chosen}: ${reply}`);
    lastSpeaker = chosen;

    await sendViaWebhook(chosen, reply);
  } catch (err) {
    console.error("Router/webhook error:", err);
    await message.react("⚠️").catch(() => {});
  }
});

if (!process.env.DISCORD_BOT_TOKEN) {
  console.error("[boot] DISCORD_BOT_TOKEN missing (check .env + var name).");
  process.exit(1);
}


