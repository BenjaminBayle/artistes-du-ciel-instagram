// The market as the public sees it, read live from the site's database with its public key:
// only published ateliers and their online creations (the database's own rules decide that).
import { config, typoFrancaise, lienCreation, UA } from "./commun.mjs";

const SIGNE = /^(https:\/\/[^/?#]+\/storage\/v1\/object)\/sign\/(creator-photos\/[^?#]+)\?token=[^#]*$/;
const HEBERGE = /^(https:\/\/[^/?#]+)\/storage\/v1\/object\/(?:sign|public)\/creator-photos\/([^?#]+)/;

/** A stored photo at its public address (the site's publicPhoto). */
export const photoPublique = (url) => {
  if (!url) return url;
  const m = SIGNE.exec(url);
  return m ? `${m[1]}/public/${m[2]}` : url;
};

/** The same photo resized by the storage (the site's resizedPhoto), or the photo itself. */
export const photoReduite = (url, largeur) => {
  const m = HEBERGE.exec(url || "");
  return m ? `${m[1]}/storage/v1/render/image/public/creator-photos/${m[2]}?width=${largeur}&quality=75&resize=contain` : url;
};

/** "https://www.instagram.com/matanah.maroquinerie/" or "@matanah" → "matanah.maroquinerie" / "matanah". */
export const pseudoInstagram = (v = "") => {
  const m = String(v).trim().match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9._]+)/i) || String(v).trim().match(/^@?([A-Za-z0-9._]{2,30})$/);
  return m ? m[1].toLowerCase() : "";
};

async function lire(table, requete) {
  const { url, clePublique } = config().catalogue;
  const r = await fetch(`${url}/rest/v1/${table}?${requete}`, {
    headers: { apikey: clePublique, Authorization: `Bearer ${clePublique}`, "User-Agent": UA },
  });
  if (!r.ok) throw new Error(`Lecture du catalogue (${table}) : ${r.status} ${await r.text()}`);
  return r.json();
}

/**
 * Every online creation with its atelier, price and photos.
 * @returns {Promise<{ateliers: Map<string, object>, creations: object[], parId: Map<string, object>}>}
 */
export async function lireCatalogue() {
  const cfg = config();
  const [pages, produits] = await Promise.all([
    lire("creator_pages", "select=user_id,name,slug,location,tagline,instagram,created_at&published=eq.true"),
    lire(
      "creator_products",
      "select=id,name,price,description,image_url,extra_images,category_slug,extra_categories,created_at,user_id&published=eq.true&order=created_at.desc",
    ),
  ]);
  const ateliers = new Map();
  for (const p of pages) {
    ateliers.set(p.user_id, {
      nom: p.name.trim(),
      slug: p.slug,
      lieu: (p.location || "").trim(),
      devise: typoFrancaise((p.tagline || "").trim()),
      instagram: pseudoInstagram(p.instagram),
      creeLe: p.created_at,
      lien: `${cfg.site}/atelier/${p.slug}`,
    });
  }
  const creations = [];
  for (const c of produits) {
    const atelier = ateliers.get(c.user_id);
    if (!atelier || !c.image_url) continue;
    creations.push({
      id: c.id,
      nom: typoFrancaise(c.name.trim()),
      prix: Number(c.price) || 0,
      description: typoFrancaise((c.description || "").replace(/\s+/g, " ").trim()),
      photo: photoPublique(c.image_url),
      autresPhotos: (c.extra_images || []).map(photoPublique),
      categorie: c.category_slug,
      autresCategories: c.extra_categories || [],
      creeLe: c.created_at,
      atelier,
      lien: lienCreation(cfg.site, c.id, c.name),
    });
  }
  return { ateliers, creations, parId: new Map(creations.map((c) => [c.id, c])) };
}

/** What the automation may show: not an excluded atelier or creation. */
export function creationsPermises(catalogue) {
  const cfg = config();
  const exclus = new Set(cfg.ateliersExclus);
  const creationsExclues = new Set(cfg.creationsExclues);
  return catalogue.creations.filter((c) => !exclus.has(c.atelier.slug) && !creationsExclues.has(c.id));
}
