// The Instagram token lasts 60 days and must be renewed before then. The renewed token is kept
// in etat/jeton.chiffre, encrypted (AES-256-GCM) with the CLE_CHIFFREMENT secret: the repository
// is public, the token never appears in it readable.
//
//   node src/jeton.mjs --renouveler     renews it (weekly, by .github/workflows/jeton.yml)
//   node src/jeton.mjs --verifier       says whose token it is and when it ends
import fs from "node:fs";
import crypto from "node:crypto";
import { chemin, journal } from "./commun.mjs";

const FICHIER = chemin("etat", "jeton.chiffre");

const empreinte = (texte) => crypto.createHash("sha256").update(texte).digest("hex").slice(0, 16);

function cle() {
  const k = (process.env.CLE_CHIFFREMENT || "").trim();
  return /^[0-9a-f]{64}$/i.test(k) ? Buffer.from(k, "hex") : null;
}

function lireFichier() {
  const k = cle();
  if (!k || !fs.existsSync(FICHIER)) return null;
  try {
    const brut = Buffer.from(fs.readFileSync(FICHIER, "utf8").trim(), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", k, brut.subarray(0, 12));
    d.setAuthTag(brut.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(brut.subarray(28)), d.final()]).toString("utf8"));
  } catch {
    journal("etat/jeton.chiffre illisible avec CLE_CHIFFREMENT : le secret INSTAGRAM_TOKEN est utilisé.");
    return null;
  }
}

function ecrireFichier(valeur) {
  const k = cle();
  if (!k) return false;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const donnees = Buffer.concat([c.update(JSON.stringify(valeur), "utf8"), c.final()]);
  fs.mkdirSync(chemin("etat"), { recursive: true });
  fs.writeFileSync(FICHIER, Buffer.concat([iv, c.getAuthTag(), donnees]).toString("base64") + "\n");
  return true;
}

/** Whether the automation is connected to Instagram yet (the INSTAGRAM_TOKEN secret is set). */
export const jetonPresent = () => Boolean((process.env.INSTAGRAM_TOKEN || "").trim());

/**
 * The token to use: the renewed one, unless the INSTAGRAM_TOKEN secret was replaced since
 * (a new token pasted by hand always wins).
 */
export function lireJeton() {
  const secret = (process.env.INSTAGRAM_TOKEN || "").trim();
  const garde = lireFichier();
  if (garde && (!secret || garde.source === empreinte(secret))) return garde.jeton;
  if (!secret) throw new Error("Aucun jeton Instagram : ajoute le secret INSTAGRAM_TOKEN (voir le LISEZ-MOI).");
  return secret;
}

/** Renews the token for 60 more days (Instagram accepts it once the token is a day old). */
export async function renouveler() {
  const secret = (process.env.INSTAGRAM_TOKEN || "").trim();
  const actuel = lireJeton();
  const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(actuel)}`);
  const json = await r.json();
  if (!r.ok || !json.access_token) throw new Error(`Renouvellement du jeton refusé : ${json.error?.message || r.status}`);
  const expire = new Date(Date.now() + (json.expires_in || 0) * 1000).toISOString().slice(0, 10);
  const garde = ecrireFichier({ jeton: json.access_token, source: empreinte(secret), expire });
  journal(`Jeton renouvelé jusqu’au ${expire}${garde ? " (gardé chiffré dans etat/jeton.chiffre)" : " — CLE_CHIFFREMENT manque : le jeton renouvelé n’est pas gardé"}.`);
  return { expire, garde };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!jetonPresent()) {
    journal("Pas encore de jeton Instagram (secret INSTAGRAM_TOKEN) : rien à renouveler.");
    process.exit(0);
  }
  if (process.argv.includes("--renouveler")) {
    try {
      await renouveler();
    } catch (e) {
      // A token less than a day old can't be renewed yet: only a weekly run that fails is worth an e-mail.
      journal(`Renouvellement impossible pour l’instant : ${e.message}`);
      if (process.env.GITHUB_EVENT_NAME === "schedule") {
        const { envoyer, paragraphe } = await import("./courriel.mjs");
        await envoyer({ sujet: "Instagram : le jeton n’a pas pu être renouvelé", html: paragraphe(`${e.message}\n\nS’il expire, plus rien ne sera publié : générez un nouveau jeton (LISEZ-MOI, étape 1) et remplacez le secret INSTAGRAM_TOKEN.`) });
      }
    }
  }
  if (process.argv.includes("--verifier")) {
    const { compte } = await import("./instagram.mjs");
    const moi = await compte();
    const garde = lireFichier();
    console.log(`Jeton valable pour @${moi.username} (${moi.id})${garde?.expire ? `, jusqu’au ${garde.expire}` : ""}.`);
  }
}
