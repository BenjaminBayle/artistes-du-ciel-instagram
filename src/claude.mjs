// Claude, through the official SDK: one call, one JSON answer that follows the given schema.
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { chemin } from "./commun.mjs";

export const MODELE = "claude-opus-5-5";

export const claudeDisponible = () => Boolean(process.env.ANTHROPIC_API_KEY);

/** The brand's rules (src/regles.md), the start of every system prompt. */
export const regles = () => fs.readFileSync(chemin("src", "regles.md"), "utf8");

let client;

/**
 * Asks Claude and returns the parsed JSON (structured outputs guarantee it follows `schema`).
 * A declined request is retried server-side on Anthropic's recommended model (fallbacks: "default").
 * @param {{systeme: string, contenu: Anthropic.Beta.BetaContentBlockParam[] | string, schema: object, effort?: string}} demande
 */
export async function demanderJSON({ systeme, contenu, schema, effort = "medium" }) {
  client ??= new Anthropic();
  const flux = client.beta.messages.stream({
    model: MODELE,
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort, format: { type: "json_schema", schema } },
    system: systeme,
    messages: [{ role: "user", content: contenu }],
  });
  const message = await flux.finalMessage();
  if (message.stop_reason === "refusal") throw new Error("Claude a décliné la demande.");
  if (message.stop_reason === "max_tokens") throw new Error("La réponse de Claude a été coupée (trop longue).");
  const texte = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(texte);
}

/** A JSON-schema object whose every property is required and nothing else is allowed. */
export const objet = (proprietes) => ({
  type: "object",
  properties: proprietes,
  required: Object.keys(proprietes),
  additionalProperties: false,
});
export const texte = (description) => ({ type: "string", description });
export const liste = (items, description) => ({ type: "array", items, description });
