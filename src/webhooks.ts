import type { PersonaName } from "./personas/personas";
import { PERSONA_WEBHOOKS } from "./personaWebhooks";

// whatever you already have here (WEBHOOKS map, etc.)

const DISCORD_LIMIT = 2000;
// keep a little headroom for safety (json escaping, etc.)
const SAFE_LIMIT = 1950;

function splitIntoChunks(text: string, maxLen = SAFE_LIMIT): string[] {
  if (text.length <= maxLen) return [text];

  const chunks: string[] = [];
  let i = 0;

  while (i < text.length) {
    let end = Math.min(i + maxLen, text.length);

    // Prefer splitting on a newline boundary
    const window = text.slice(i, end);
    const lastNl = window.lastIndexOf("\n");
    if (lastNl > 200) end = i + lastNl; // avoid tiny chunks

    // If no newline, try splitting on a space
    if (end === i + window.length) {
      const window2 = text.slice(i, end);
      const lastSpace = window2.lastIndexOf(" ");
      if (lastSpace > 200) end = i + lastSpace;
    }

    // Hard fallback to maxLen
    if (end <= i) end = Math.min(i + maxLen, text.length);

    chunks.push(text.slice(i, end).trimEnd());
    i = end;

    // skip leading whitespace/newlines for next chunk
    while (i < text.length && (text[i] === "\n" || text[i] === " ")) i++;
  }

  return chunks.filter(Boolean);
}

async function postWebhook(webhookUrl: string, content: string) {
  const r = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });

  if (!r.ok) {
    const body = await r.text().catch(() => "");
    throw new Error(`Webhook failed (${r.status}): ${body}`);
  }
}

export async function sendViaWebhook(persona: PersonaName, content: string) {
  const webhookUrl = PERSONA_WEBHOOKS[persona];
  if (!webhookUrl) throw new Error(`No webhook configured for ${persona}`);

  const chunks = splitIntoChunks(content, SAFE_LIMIT);

  // If we need multiple posts, add lightweight part markers
  const multi = chunks.length > 1;

  for (let idx = 0; idx < chunks.length; idx++) {
    const prefix = multi ? `[${idx + 1}/${chunks.length}] ` : "";
    const msg = prefix + chunks[idx];

    // absolute safety: Discord will reject anything > 2000
    const finalMsg = msg.length > DISCORD_LIMIT ? msg.slice(0, DISCORD_LIMIT) : msg;

    await postWebhook(webhookUrl, finalMsg);

    // tiny delay avoids rate-limit spikes if someone drops a 20k essay
    if (idx < chunks.length - 1) {
      await new Promise((res) => setTimeout(res, 250));
    }
  }
}

