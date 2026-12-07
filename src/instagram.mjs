// Instagram's official API (Instagram API with Instagram Login, graph.instagram.com):
// publishing carousels, Reels and stories, reading and answering comments.
import { config, pause, journal } from "./commun.mjs";
import { lireJeton } from "./jeton.mjs";

const hote = () => `https://graph.instagram.com/${config().versionApi}`;

export class ErreurInstagram extends Error {
  constructor(message, detail) {
    super(message);
    this.detail = detail;
  }
}

async function appel(methode, chemin, params = {}, { retenter = true } = {}) {
  const jeton = lireJeton();
  const url = new URL(hote() + chemin);
  const corps = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    (methode === "GET" ? url.searchParams : corps).set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  url.searchParams.set("access_token", jeton);
  for (let essai = 1; ; essai++) {
    const r = await fetch(url, { method: methode, body: methode === "GET" ? undefined : corps });
    const json = await r.json().catch(() => ({}));
    if (r.ok && !json.error) return json;
    const e = json.error || {};
    // Temporary errors (code 2, 4, 17, 32, 613 or a 5xx) are retried a little later.
    const passager = r.status >= 500 || [1, 2, 4, 17, 32, 613].includes(e.code) || e.is_transient;
    if (passager && retenter && essai < 4) {
      journal(`Instagram occupé (${e.message || r.status}), nouvel essai dans ${essai * 20} s…`);
      await pause(essai * 20000);
      continue;
    }
    throw new ErreurInstagram(`Instagram : ${e.error_user_msg || e.message || r.statusText} (code ${e.code ?? r.status}${e.error_subcode ? `/${e.error_subcode}` : ""})`, e);
  }
}

let moi;
/** The account the token belongs to: { id, username }. */
export async function compte() {
  moi ??= await appel("GET", "/me", { fields: "user_id,username" }).then((r) => ({ id: r.user_id, username: r.username }));
  return moi;
}

/** Waits until Instagram has fetched and processed a container (videos take a while). */
async function attendre(id, { minutes = 8 } = {}) {
  const fin = Date.now() + minutes * 60000;
  for (;;) {
    const r = await appel("GET", `/${id}`, { fields: "status_code,status" });
    if (r.status_code === "FINISHED") return;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new ErreurInstagram(`Instagram n’a pas pu traiter le média : ${r.status || r.status_code}`);
    if (Date.now() > fin) throw new ErreurInstagram("Instagram met trop de temps à traiter le média.");
    await pause(10000);
  }
}

async function conteneur(params) {
  const { id } = await compte();
  const r = await appel("POST", `/${id}/media`, params);
  return r.id;
}

async function mettreEnLigne(idConteneur) {
  const { id } = await compte();
  await attendre(idConteneur);
  // Never retried by itself: a publication that went through despite an error would come out twice.
  const r = await appel("POST", `/${id}/media_publish`, { creation_id: idConteneur }, { retenter: false });
  const media = await appel("GET", `/${r.id}`, { fields: "id,permalink" }).catch(() => ({ id: r.id }));
  return { id: r.id, permalink: media.permalink || "" };
}

/** Tries with the collaborators invited, and without them if Instagram refuses one of them. */
async function avecCollaborateurs(params, collaborateurs, creer) {
  if (!collaborateurs?.length) return creer(params);
  try {
    return await creer({ ...params, collaborators: collaborateurs });
  } catch (e) {
    journal(`Invitation de ${collaborateurs.join(", ")} refusée par Instagram (${e.message}) : publié sans.`);
    return creer(params);
  }
}

/** A carousel of 2 to 10 JPEG pictures given by public URLs. */
export async function publierCarrousel({ images, alts = [], legende, collaborateurs }) {
  const enfants = [];
  for (const [k, url] of images.entries()) {
    enfants.push(await conteneur({ image_url: url, is_carousel_item: "true", alt_text: alts[k] }));
  }
  for (const e of enfants) await attendre(e);
  const id = await avecCollaborateurs({ media_type: "CAROUSEL", children: enfants.join(","), caption: legende }, collaborateurs, conteneur);
  return mettreEnLigne(id);
}

/** A Reel from a public MP4, shown in the feed too, with its cover. */
export async function publierReel({ video, couverture, legende, collaborateurs }) {
  const id = await avecCollaborateurs(
    { media_type: "REELS", video_url: video, cover_url: couverture, caption: legende, share_to_feed: "true" },
    collaborateurs,
    conteneur,
  );
  return mettreEnLigne(id);
}

/** A story from a public JPEG (Instagram's API places no stickers: no link, no poll). */
export async function publierStory({ image }) {
  return mettreEnLigne(await conteneur({ media_type: "STORIES", image_url: image }));
}

// ---------- comments ----------

export async function mediasRecents(limite = 15) {
  const { id } = await compte();
  const r = await appel("GET", `/${id}/media`, { fields: "id,caption,timestamp,permalink,media_product_type,comments_count", limit: String(limite) });
  return r.data || [];
}

export async function commentaires(idMedia) {
  const r = await appel("GET", `/${idMedia}/comments`, { fields: "id,text,timestamp,username,hidden,replies{id,username,text,timestamp}", limit: "50" });
  return r.data || [];
}

export const repondre = (idCommentaire, message) => appel("POST", `/${idCommentaire}/replies`, { message });

export const masquer = (idCommentaire) => appel("POST", `/${idCommentaire}`, { hide: "true" });

/**
 * The last posts with what they did (reach, interactions…), best first: the week's planning
 * learns from them. Needs the token's « statistiques » permission (instagram_business_manage_insights).
 */
export async function chiffresRecents(limite = 15) {
  const { id } = await compte();
  const { data = [] } = await appel("GET", `/${id}/media`, { fields: "id,caption,timestamp,media_type,media_product_type,like_count,comments_count", limit: String(limite) });
  const lus = [];
  for (const m of data) {
    let chiffres = {};
    for (const metric of ["reach,likes,comments,shares,saved,total_interactions,views", "reach,likes,comments,shares,saved,total_interactions"]) {
      try {
        const r = await appel("GET", `/${m.id}/insights`, { metric }, { retenter: false });
        for (const x of r.data || []) chiffres[x.name] = x.total_value?.value ?? x.values?.[0]?.value;
        break;
      } catch {
        chiffres = {};
      }
    }
    const interactions = chiffres.total_interactions ?? (m.like_count || 0) + (m.comments_count || 0) + (chiffres.shares || 0) + (chiffres.saved || 0);
    lus.push({
      date: m.timestamp.slice(0, 10),
      format: m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "carrousel" : "photo",
      accroche: (m.caption || "").split("\n").map((l) => l.trim()).find(Boolean)?.slice(0, 120) || "",
      portee: chiffres.reach ?? null,
      vues: chiffres.views ?? null,
      enregistrements: chiffres.saved ?? null,
      partages: chiffres.shares ?? null,
      engagement: chiffres.reach ? interactions / chiffres.reach : null,
    });
  }
  return lus.sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1));
}

/** How many API posts are left for the last 24 hours (Instagram allows 100). */
export async function quota() {
  const { id } = await compte();
  const r = await appel("GET", `/${id}/content_publishing_limit`, { fields: "quota_usage,config" });
  return r.data?.[0] || null;
}
