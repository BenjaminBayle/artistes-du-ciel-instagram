// Shared helpers: paths, settings, dates in Paris, French typography, small file utilities.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const chemin = (...p) => path.join(RACINE, ...p);

export const lireJSON = (fichier, defaut = null) => {
  try {
    return JSON.parse(fs.readFileSync(fichier, "utf8"));
  } catch {
    return defaut;
  }
};
export const ecrireJSON = (fichier, valeur) => {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  fs.writeFileSync(fichier, JSON.stringify(valeur, null, 2) + "\n");
};

export const config = () => lireJSON(chemin("config.json"));

export const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** The site's own fetch identity: some hosts refuse requests without a browser User-Agent. */
export const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// ---------- dates (always in Paris) ----------

/** 2026-12-08 for a Date, as seen in Paris. */
export const jourParis = (d = new Date()) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** The hour (0–23) in Paris now. */
export const heureParis = (d = new Date()) =>
  Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(d));

/** « lundi » for 2026-12-07. */
export const nomDuJour = (iso) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "UTC" }).format(new Date(iso + "T12:00:00Z"));

/** « mardi 8 décembre » */
export const dateLisible = (iso) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(iso + "T12:00:00Z"));

export const ajouterJours = (iso, n) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Days since 1970-01-01: their parity alternates the posts' colour, never the same twice in a row. */
export const numeroDuJour = (iso) => Math.round(new Date(iso + "T12:00:00Z").getTime() / 86400000);

/** The Monday after `iso` (or `iso` itself if `iso` is a Monday and `inclus`). */
export const lundiSuivant = (iso, inclus = false) => {
  let d = inclus ? iso : ajouterJours(iso, 1);
  while (nomDuJour(d) !== "lundi") d = ajouterJours(d, 1);
  return d;
};

/** Easter Sunday (Gregorian computus). */
export function paques(annee) {
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  return `${annee}-${String(mois).padStart(2, "0")}-${String(jour).padStart(2, "0")}`;
}

/** Dated moments that matter to Christian gift-giving in France, for the weeks ahead. */
export function momentsAVenir(depuis, jours = 45) {
  const fin = ajouterJours(depuis, jours);
  const out = [];
  for (const an of [Number(depuis.slice(0, 4)), Number(depuis.slice(0, 4)) + 1]) {
    const p = paques(an);
    const dernierDimanche = (mois) => { // last Sunday of a month
      let d = `${an}-${mois}-${new Date(Date.UTC(an, Number(mois), 0)).getUTCDate()}`;
      while (nomDuJour(d) !== "dimanche") d = ajouterJours(d, -1);
      return d;
    };
    const troisiemeDimanche = (mois) => {
      let d = `${an}-${mois}-01`, n = 0;
      for (;;) { if (nomDuJour(d) === "dimanche" && ++n === 3) return d; d = ajouterJours(d, 1); }
    };
    let feteDesMeres = dernierDimanche("05");
    if (feteDesMeres === ajouterJours(p, 49)) feteDesMeres = ajouterJours(feteDesMeres, 7); // moved when it is Pentecost
    let premierAvent = `${an}-12-25`;
    while (nomDuJour(premierAvent) !== "dimanche") premierAvent = ajouterJours(premierAvent, -1);
    premierAvent = ajouterJours(premierAvent, -21);
    out.push(
      [`${an}-01-06`, "Épiphanie"],
      [`${an}-02-14`, "Saint-Valentin (couples, mariage)"],
      [ajouterJours(p, -46), "Mercredi des Cendres, début du Carême"],
      [ajouterJours(p, -7), "Rameaux"],
      [ajouterJours(p, -2), "Vendredi saint"],
      [p, "Pâques"],
      [ajouterJours(p, 39), "Ascension"],
      [ajouterJours(p, 49), "Pentecôte"],
      [feteDesMeres, "Fête des mères"],
      [troisiemeDimanche("06"), "Fête des pères"],
      [`${an}-09-01`, "Rentrée scolaire (enfants, carnets, papeterie)"],
      [premierAvent, "Premier dimanche de l'Avent"],
      [`${an}-12-24`, "Veille de Noël"],
      [`${an}-12-25`, "Noël"],
      [`${an}-12-31`, "Nouvel an, bonnes résolutions de prière"],
    );
  }
  return out.filter(([d]) => d >= depuis && d <= fin).sort();
}

// ---------- French typography (the site's own rules, src/lib/site.ts) ----------

export const NB = " ";

/** "Choisis la vie" → « Choisis la vie », l'amour → l’amour (as on the site). */
export const typoFrancaise = (texte = "") =>
  texte
    .replace(/(^|[\s([«—–-])["“]\s*([^"“”]+?)\s*["”](?=$|[\s.,;:!?)\]»—–-])/g, "$1« $2 »")
    .replace(/«[ \t  ]*(?=\S)/g, "« ")
    .replace(/(\S)[ \t  ]*»/g, "$1 »")
    .replace(/(\p{L})'(?=\p{L})/gu, "$1’");

/** No « ! ? : ; » starting a line on its own. */
export const espacesFines = (texte = "") =>
  texte.replace(/[ \t]+([!?:;»])/g, " $1").replace(/«[ \t]+/g, "« ");

export const prixLisible = (prix) =>
  !prix ? "Prix sur demande" : `${Number(prix).toFixed(2).replace(/\.00$/, "").replace(".", ",")}${NB}€`;

export const slugify = (v = "") =>
  v.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe").replace(/æ/g, "ae")
    .replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** The site's readable address of a creation: /creation/carte-choisis-la-vie-<id>. */
export function lienCreation(site, id, nom) {
  let mots = slugify(nom ?? "");
  if (mots.length > 60) mots = mots.slice(0, 60).replace(/-[^-]*$/, "");
  return `${site}/creation/${mots ? `${mots}-${id}` : id}`;
}

export const echapperHTML = (s = "") =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const journal = (...m) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...m);
