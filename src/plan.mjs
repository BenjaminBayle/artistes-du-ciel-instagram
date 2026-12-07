// The week's plan: Claude chooses each day's idea, creations and words from the live market,
// looks at the photos, and the code checks everything before writing plans/<date>.json.
//
//   node src/plan.mjs                       the next 7 days that have no plan yet
//   node src/plan.mjs --jours 2026-12-08     only those days (comma-separated)
//   node src/plan.mjs --remplacer            redo days already planned (never those published)
//   node src/plan.mjs --sans-ia              without Claude (simple texts, chosen by rules)
//   node src/plan.mjs --courriel             then e-mail the preview of the week
import fs from "node:fs";
import {
  chemin, config, lireJSON, ecrireJSON, jourParis, ajouterJours, nomDuJour, dateLisible, numeroDuJour,
  momentsAVenir, prixLisible, journal, UA, NB,
} from "./commun.mjs";
import { lireCatalogue, creationsPermises, photoReduite } from "./catalogue.mjs";
import { demanderJSON, claudeDisponible, regles, objet, texte, liste } from "./claude.mjs";

const PAR_PUBLICATION = 6;
const MINIMUM = 4;

export const THEMES = {
  atelier: "Un seul atelier à la une : ses plus belles créations, toutes de cet atelier (qui en a au moins 5), pour faire connaître le créateur.",
  selection: "Une sélection variée de belles créations, d'ateliers différents, autour d'une idée simple et concrète (un usage, une matière, une couleur, un public, une pièce de la maison).",
  cadeaux: "Idées cadeaux sous un budget rond (budgetMax : 15, 20, 25, 30, 40 ou 50 €) : créations à prix affiché, d'ateliers différents.",
  saison: "Le moment de l'année : la fête chrétienne ou l'événement qui approche (voir « moments à venir »), sinon une catégorie du marché ; créations qui s'y prêtent, d'ateliers différents.",
  nouveautes: "Les créations arrivées sur le site ces 14 derniers jours, d'ateliers différents.",
  verset: "Parole du dimanche : un verset de la liste en couverture, choisi pour le moment de l'année, puis des créations qui portent ce verset ou son message.",
};

export const versets = () => lireJSON(chemin("src", "versets.json")).versets;
export const historique = () => lireJSON(chemin("etat", "historique.json"), []);
export const fichierPlan = (date) => chemin("plans", `${date}.json`);
export const lirePlan = (date) => lireJSON(fichierPlan(date));

/** Olive and bordeaux alternate from one day to the next, never the same twice in a row. */
export const couleurDuJour = (date) => (numeroDuJour(date) % 2 === 0 ? "olive" : "bordeaux");

/** The morning story: the creators' Advent calendar until Christmas Eve, then « la création du jour ». */
export const avent = (date) => (date.slice(5, 7) === "12" && Number(date.slice(8)) <= 24 ? Number(date.slice(8)) : null);

/** Creations and ateliers shown lately, which the next posts avoid. */
function dejaMontre(date, ignores = new Set()) {
  const cfg = config();
  const depuis = ajouterJours(date, -cfg.joursSansRepeter);
  const depuisAtelier = ajouterJours(date, -60);
  const creations = new Set(), aLaUne = new Set(), recents = [];
  for (const h of historique()) {
    if (h.date >= depuis) { (h.creations || []).forEach((id) => creations.add(id)); recents.push(h); }
    if (h.date >= depuisAtelier && h.theme === "atelier" && h.atelier) aLaUne.add(h.atelier);
  }
  // Plans not published yet count too (a week planned in advance).
  for (const f of fs.existsSync(chemin("plans")) ? fs.readdirSync(chemin("plans")) : []) {
    const p = lireJSON(chemin("plans", f));
    if (!p || p.annule || p.date < depuis || ignores.has(p.date)) continue;
    p.creations?.forEach((c) => creations.add(c.id));
    if (p.matin?.id) creations.add(p.matin.id);
    if (p.theme === "atelier" && p.atelier) aLaUne.add(p.atelier);
  }
  return { creations, aLaUne, recents };
}

// ---------- choosing with Claude ----------

const SCHEMA_PLAN = objet({
  jours: liste(
    objet({
      date: texte("AAAA-MM-JJ : un des jours demandés"),
      idee: texte("L'idée de la publication en une phrase, pour l'équipe"),
      surtitre: texte("2 à 4 mots en italique au-dessus du titre (ex. « Atelier à la une », « Idées cadeaux », « Parole du dimanche »)"),
      titre: texte("Début du titre, 2 à 4 mots"),
      titreItalique: texte("Fin du titre, en italique doré, 2 à 4 mots ; les deux se lisent comme une phrase"),
      atelier: texte("Slug de l'atelier pour le thème « atelier », sinon chaîne vide"),
      budgetMax: { type: "integer", description: "Budget en euros pour le thème « cadeaux », sinon 0" },
      verset: texte("Référence exacte d'un verset de la liste pour le thème « verset », sinon chaîne vide"),
      creations: liste(
        objet({
          code: texte("Code de la création (c…)"),
          pastille: texte("Petit repère posé sur la photo (un âge comme « Dès 5 ans », « Nouveau »), 3 mots au plus, sinon chaîne vide"),
          alt: texte("Texte alternatif : ce que montre la photo, en une phrase simple, pour les personnes malvoyantes"),
        }),
        "Exactement 6 créations, dans l'ordre d'affichage ; la première fait la couverture",
      ),
      reserves: liste(texte("Code c…"), "4 créations de secours qui vont avec l'idée"),
      fin: objet({ titre: texte("2 à 4 mots"), titreItalique: texte("2 à 4 mots, en italique doré"), texte: texte("Une phrase courte") }),
      legende: texte("2 à 4 phrases courtes, sans hashtag ni @ ni prix, qui finissent par l'invitation (« Lien en bio »)"),
      hashtags: liste(texte("#motcle en minuscules sans accent"), "3 à 5 hashtags, dont #artistesduciel"),
      story: objet({ titre: texte("2 à 4 mots"), titreItalique: texte("2 à 4 mots"), texte: texte("Une phrase courte") }),
      matin: objet({ code: texte("Code d'une création pour la story du matin, pas une de celles du jour"), texte: texte("Une phrase courte qui la présente") }),
    }),
  ),
});

const SCHEMA_PHOTOS = objet({
  refus: liste(objet({ code: texte("Code c…"), raison: texte("Pourquoi, en quelques mots") })),
});

async function vignette(url) {
  try {
    const r = await fetch(photoReduite(url, 320), { headers: { "User-Agent": UA } });
    if (!r.ok) return null;
    const type = (r.headers.get("content-type") || "image/jpeg").split(";")[0];
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    return { type, data: Buffer.from(await r.arrayBuffer()).toString("base64") };
  } catch {
    return null;
  }
}

async function choisirAvecClaude(demandes, permises, deja) {
  const cfg = config();
  const codes = new Map(permises.map((c, i) => [`c${i + 1}`, c]));
  const codeDe = new Map([...codes].map(([k, c]) => [c.id, k]));
  const parAtelier = new Map();
  for (const c of permises) parAtelier.set(c.atelier.slug, [...(parAtelier.get(c.atelier.slug) || []), c]);

  const aujourdhui = jourParis();
  const lignesJours = demandes.map((d) => {
    const matin = avent(d.date) ? `calendrier de l'Avent des créateurs, jour ${avent(d.date)}` : "la création du jour";
    return `- ${d.date} (${dateLisible(d.date)}) : ${d.format === "reel" ? "Reel (vidéo)" : "carrousel"}, thème « ${d.theme} » ; story du matin : ${matin}`;
  });
  const lignesAteliers = [...parAtelier].map(([slug, cs]) => {
    const a = cs[0].atelier;
    const notes = [cfg.ateliersJamaisALaUne.includes(slug) && "jamais à la une", deja.aLaUne.has(slug) && "déjà à la une récemment", cfg.ateliersJamaisEnCouverture.includes(slug) && "photos petites : jamais en couverture"].filter(Boolean);
    return `${slug} | ${a.nom} | ${a.lieu || "lieu non précisé"} | ${cs.length} créations | ${a.devise.slice(0, 110)}${notes.length ? ` | ${notes.join(", ")}` : ""}`;
  });
  const lignesCreations = permises.map((c) => {
    const cats = [c.categorie, ...c.autresCategories].join("+");
    const vu = deja.creations.has(c.id) ? " | DÉJÀ MONTRÉE RÉCEMMENT" : "";
    return `${codeDe.get(c.id)} | ${c.nom} | ${c.atelier.nom} [${c.atelier.slug}] | ${cats} | ${c.prix ? prixLisible(c.prix) : "prix sur demande"} | ${c.creeLe.slice(0, 10)} | ${c.description.slice(0, 120)}${vu}`;
  });
  const lignesRecentes = deja.recents.map((h) => `- ${h.date} : ${h.type} « ${h.titre || ""} » (${h.theme || ""})`);
  const moments = momentsAVenir(aujourdhui).map(([d, m]) => `- ${dateLisible(d)} ${d.slice(0, 4)} : ${m}`);
  const chiffres = await performances();

  const consignes = `Nous sommes le ${dateLisible(aujourdhui)} ${aujourdhui.slice(0, 4)}. Prépare les publications Instagram de ces jours :
${lignesJours.join("\n")}

Thèmes :
${Object.entries(THEMES).map(([k, v]) => `- ${k} : ${v}`).join("\n")}

Moments à venir :
${moments.join("\n") || "- (rien de particulier)"}

Publié ces dernières semaines (varie les idées et les ateliers) :
${lignesRecentes.join("\n") || "- (rien encore)"}
${chiffres ? `\nCe qu'ont donné les dernières publications du compte (la meilleure d'abord) : inspire-toi des formats, sujets et accroches qui ont le plus touché, évite ce qui n'a pas pris.\n${chiffres}\n` : ""}
Consignes :
- creations : exactement 6, dans l'ordre d'affichage. La première fait la couverture : prends une des plus belles, jamais d'un atelier « jamais en couverture ».
- N'utilise pas une création marquée DÉJÀ MONTRÉE RÉCEMMENT, ni deux fois la même dans la semaine (story du matin comprise).
- Thème « atelier » : les 6 créations viennent de l'atelier choisi (au moins 5 créations, ni « jamais à la une » ni « déjà à la une récemment »). Le titre peut être son nom.
- Autres thèmes : au plus 2 créations du même atelier, au moins 4 ateliers différents. Varie les ateliers d'un jour à l'autre.
- Thème « cadeaux » : uniquement des créations à prix affiché, au plus budgetMax.
- Thème « verset » : verset = une référence de la liste ci-dessous, recopiée exactement.
- Pastille seulement si elle aide (l'âge d'un cadeau pour enfant, lu dans la description) ; sinon vide.
- Les textes ne donnent jamais de prix : ils sont ajoutés depuis le site.
- L'ACCROCHE décide de tout : la couverture (surtitre + titre + titreItalique, ou la première seconde du Reel) et la première ligne de la légende doivent donner envie de glisser en moins d'une seconde. Ce qui marche : une promesse concrète et chiffrée (« Six cadeaux à moins de 20 € »), un public précis (« Pour une marraine », « Pour les ados »), une question qui parle au lecteur (« Vous cherchez un cadeau de baptême ? »), une vraie nouveauté (« Arrivé cette semaine »), un contraste honnête (« Fait main, pas en usine »). Jamais de titre vague (« Les créations du moment »), jamais de fausse urgence ni de racolage.
- legende : la première ligne est l'accroche (90 caractères au plus, Instagram coupe après). Puis 1 à 3 phrases courtes, et une question simple qui invite à commenter quand elle est naturelle (« Laquelle offririez-vous ? »). Fin : « Lien en bio » ou « À retrouver sur artistesduciel.fr (lien en bio) ». Sans hashtag ni @.
- story : annonce la publication du soir (« Nouveau post » ou « Nouvelle vidéo » est ajouté tout seul au-dessus).
- matin : une création différente de celles du jour, avec une phrase courte. Pendant l'Avent, une création qui va bien avec Noël.

Versets disponibles (Louis Segond 1910) :
${versets().map((v) => `- ${v.ref} : « ${v.texte} » [${v.themes.join(", ")}]`).join("\n")}

Ateliers (slug | nom | lieu | nombre de créations | devise | remarques) :
${lignesAteliers.join("\n")}

Créations (code | nom | atelier [slug] | catégories | prix | ajoutée le | description) :
${lignesCreations.join("\n")}`;

  journal(`Claude prépare ${demandes.length} jour(s) parmi ${permises.length} créations…`);
  const { jours } = await demanderJSON({ systeme: regles(), contenu: consignes, schema: SCHEMA_PLAN, effort: "high" });

  // Claude looks at every photo it chose (and the spares), and refuses the ones not fit to show.
  const utilises = new Set();
  for (const j of jours) [...j.creations.map((c) => c.code), ...j.reserves, j.matin.code].forEach((k) => codes.has(k) && utilises.add(k));
  const contenu = [{ type: "text", text: "Voici les photos des créations choisies, chacune après son code." }];
  for (const k of utilises) {
    const v = await vignette(codes.get(k).photo);
    if (!v) continue;
    contenu.push({ type: "text", text: `${k} : ${codes.get(k).nom} (${codes.get(k).atelier.nom})` });
    contenu.push({ type: "image", source: { type: "base64", media_type: v.type, data: v.data } });
  }
  contenu.push({
    type: "text",
    text: "Lesquelles ne conviennent pas à une publication soignée ? Refuse : un visuel qui semble fait par IA, un montage au texte déformé ou illisible, une photo floue, sombre, mal cadrée ou en capture d'écran, un enfant ou un bébé reconnaissable, un produit absent ou peu visible. Garde les photos simples mais nettes. Ne liste que les refus.",
  });
  let refus = new Map();
  try {
    const r = await demanderJSON({ systeme: regles(), contenu, schema: SCHEMA_PHOTOS, effort: "medium" });
    refus = new Map(r.refus.map((x) => [x.code, x.raison]));
    if (refus.size) journal("Photos écartées :", [...refus].map(([k, v]) => `${codes.get(k)?.nom} (${v})`).join(" ; "));
  } catch (e) {
    journal("Contrôle des photos impossible, on continue :", e.message);
  }
  return { jours, codes, refus };
}

/** The last posts' figures, as lines for Claude (empty without a token or the statistics permission). */
async function performances() {
  if (!(await import("./jeton.mjs")).jetonPresent()) return "";
  try {
    const { chiffresRecents } = await import("./instagram.mjs");
    const pct = (x) => (x === null ? "?" : `${(x * 100).toFixed(1)} %`);
    return (await chiffresRecents(15))
      .map((p) => `- ${p.date} ${p.format} « ${p.accroche} » : engagement ${pct(p.engagement)}, portée ${p.portee ?? "?"}, vues ${p.vues ?? "?"}, enregistrements ${p.enregistrements ?? "?"}, partages ${p.partages ?? "?"}`)
      .join("\n");
  } catch (e) {
    journal("Chiffres des publications illisibles (autorisation « statistiques » du jeton ?) :", e.message);
    return "";
  }
}

// ---------- checking what was chosen ----------

function verifierJour(choix, demande, { codes, refus, deja, utilisesSemaine }) {
  const cfg = config();
  const notes = [];
  const prendre = (code) => {
    const c = codes.get(String(code).trim());
    if (!c) return null;
    if (refus.has(code) || deja.creations.has(c.id) || utilisesSemaine.has(c.id)) return null;
    return c;
  };
  const atelierUnique = demande.theme === "atelier" ? choix.atelier : null;
  if (atelierUnique && cfg.ateliersJamaisALaUne.includes(atelierUnique)) return { erreur: `atelier ${atelierUnique} jamais à la une` };
  const budget = demande.theme === "cadeaux" ? Number(choix.budgetMax) || 0 : 0;
  const pris = [];
  const parAtelier = new Map();
  const candidats = [
    ...choix.creations.map((x) => ({ code: x.code, pastille: x.pastille, alt: x.alt })),
    ...choix.reserves.map((code) => ({ code, pastille: "", alt: "" })),
  ];
  for (const x of candidats) {
    if (pris.length >= PAR_PUBLICATION) break;
    const c = prendre(x.code);
    if (!c || pris.some((p) => p.c.id === c.id)) continue;
    if (atelierUnique && c.atelier.slug !== atelierUnique) continue;
    if (budget && (!c.prix || c.prix > budget)) continue;
    if (!atelierUnique && (parAtelier.get(c.atelier.slug) || 0) >= 2) continue;
    parAtelier.set(c.atelier.slug, (parAtelier.get(c.atelier.slug) || 0) + 1);
    pris.push({ c, pastille: (x.pastille || "").trim().slice(0, 24), alt: (x.alt || "").trim() });
  }
  if (pris.length < PAR_PUBLICATION) notes.push(`${pris.length} créations retenues sur 6`);
  if (pris.length < MINIMUM) return { erreur: "pas assez de créations valables" };
  // The cover is never a small photo.
  const iCouv = pris.findIndex((p) => !cfg.ateliersJamaisEnCouverture.includes(p.c.atelier.slug));
  if (iCouv > 0) pris.unshift(...pris.splice(iCouv, 1));

  let verset = null;
  if (demande.theme === "verset") {
    verset = versets().find((v) => v.ref === choix.verset.trim()) || versets().find((v) => v.themes.includes("toujours"));
  }
  let hashtags = choix.hashtags.map((h) => "#" + h.replace(/^#+/, "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9_]/g, "")).filter((h) => h.length > 2);
  hashtags = [...new Set(["#artistesduciel", ...hashtags])].slice(0, 5);

  let matin = prendre(choix.matin.code);
  if (!matin || pris.some((p) => p.c.id === matin.id)) {
    matin = choix.reserves.map(prendre).find((c) => c && !pris.some((p) => p.c.id === c.id)) || null;
    if (matin) notes.push("story du matin remplacée");
  }
  return {
    notes,
    jour: {
      surtitre: choix.surtitre.trim(),
      titre: choix.titre.trim(),
      titreItalique: choix.titreItalique.trim(),
      idee: choix.idee.trim(),
      atelier: atelierUnique || "",
      budgetMax: budget,
      verset,
      creations: pris.map((p) => ({ id: p.c.id, nom: p.c.nom, atelier: p.c.atelier.nom, pastille: p.pastille, alt: p.alt })),
      reserves: choix.reserves.map((k) => codes.get(k)?.id).filter(Boolean),
      fin: choix.fin,
      legende: choix.legende.trim().replace(/(^|\s)#\S+/g, "").replace(/@\S+/g, "").trim(),
      hashtags,
      story: choix.story,
      matin: matin ? { id: matin.id, nom: matin.nom, atelier: matin.atelier.nom, texte: choix.matin.texte.trim() } : null,
    },
  };
}

// ---------- without Claude: simple rules, simple words ----------

function hasard(graine) {
  let s = graine >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function choisirSansIA(demande, permises, deja, utilisesSemaine) {
  const cfg = config();
  const alea = hasard(numeroDuJour(demande.date));
  const libres = permises.filter((c) => !deja.creations.has(c.id) && !utilisesSemaine.has(c.id));
  const melanger = (t) => t.map((x) => [alea(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const varies = (liste) => {
    const out = [], parAtelier = new Map();
    for (const c of liste) {
      if ((parAtelier.get(c.atelier.slug) || 0) >= 1) continue;
      parAtelier.set(c.atelier.slug, 1);
      out.push(c);
      if (out.length === PAR_PUBLICATION) break;
    }
    return out;
  };
  let choix, textes;
  const fin = { titre: "Faits avec", titreItalique: "foi et talent", texte: "Vous achetez directement chez le créateur." };
  if (demande.theme === "atelier") {
    const groupes = new Map();
    for (const c of libres) groupes.set(c.atelier.slug, [...(groupes.get(c.atelier.slug) || []), c]);
    const possibles = melanger([...groupes].filter(([slug, cs]) => cs.length >= 6 && !cfg.ateliersJamaisALaUne.includes(slug) && !deja.aLaUne.has(slug)));
    if (!possibles.length) return null;
    choix = possibles[0][1].slice(0, PAR_PUBLICATION);
    const a = choix[0].atelier;
    textes = {
      surtitre: "Atelier à la une", titre: a.nom, titreItalique: a.lieu || "créations chrétiennes",
      legende: `Aujourd’hui, l’atelier ${a.nom}${a.lieu ? `, ${a.lieu}` : ""}. ${a.devise}\nToutes ses créations sont sur artistesduciel.fr, lien en bio.`,
      atelier: a.slug,
    };
  } else if (demande.theme === "cadeaux") {
    choix = varies(melanger(libres.filter((c) => c.prix > 0 && c.prix <= 30)));
    textes = { surtitre: "Idées cadeaux", titre: "À moins de", titreItalique: `30${NB}euros`, budgetMax: 30, legende: "Des idées cadeaux qui parlent de foi, faites par des créateurs chrétiens, toutes à moins de 30 €.\nÀ retrouver sur artistesduciel.fr, lien en bio." };
  } else {
    const recentes = libres.slice(0, 150);
    choix = varies(melanger(recentes));
    textes = { surtitre: "Fait main avec foi", titre: "Six créations", titreItalique: "qui parlent de Lui", legende: "Quelques belles créations du moment, faites par des artistes et artisans chrétiens.\nÀ retrouver sur artistesduciel.fr, lien en bio." };
  }
  if (choix.length < MINIMUM) return null;
  const iCouv = choix.findIndex((c) => !cfg.ateliersJamaisEnCouverture.includes(c.atelier.slug));
  if (iCouv > 0) choix.unshift(...choix.splice(iCouv, 1));
  let verset = null;
  if (demande.theme === "verset") {
    const v = versets().filter((x) => x.themes.includes(avent(demande.date) ? "avent" : "toujours"));
    verset = v[Math.floor(alea() * v.length)];
    textes = { surtitre: "Parole du dimanche", titre: "Une parole", titreItalique: "pour la semaine", legende: `« ${verset.texte} » (${verset.ref})\nBon dimanche à tous ! Des créations qui portent la Parole sont sur artistesduciel.fr, lien en bio.` };
  }
  const matin = melanger(libres.filter((c) => !choix.includes(c)))[0] || null;
  return {
    notes: ["préparé sans Claude"],
    jour: {
      idee: "Préparé automatiquement, sans Claude.",
      surtitre: textes.surtitre, titre: textes.titre, titreItalique: textes.titreItalique,
      atelier: textes.atelier || "", budgetMax: textes.budgetMax || 0, verset,
      creations: choix.map((c) => ({ id: c.id, nom: c.nom, atelier: c.atelier.nom, pastille: "", alt: "" })),
      reserves: [],
      fin,
      legende: textes.legende,
      hashtags: ["#artistesduciel", "#createurschretiens", "#artchretien"],
      story: { titre: textes.titre, titreItalique: textes.titreItalique, texte: "À voir sur notre compte." },
      matin: matin ? { id: matin.id, nom: matin.nom, atelier: matin.atelier.nom, texte: `${matin.nom}, par ${matin.atelier.nom}.` } : null,
    },
  };
}

// ---------- the plan of the days asked ----------

/**
 * Plans the given days and writes plans/<date>.json for each one.
 * @returns {Promise<object[]>} the plans written
 */
export async function planifier(dates, { remplacer = false, sansIA = false, catalogue } = {}) {
  const cfg = config();
  catalogue ??= await lireCatalogue();
  const permises = creationsPermises(catalogue);
  const demandes = [];
  for (const date of dates) {
    const existant = lirePlan(date);
    if (existant && (existant.publie?.post || !remplacer)) continue;
    const reglage = cfg.semaine[nomDuJour(date)];
    if (!reglage) continue;
    demandes.push({ date, ...reglage });
  }
  if (!demandes.length) {
    journal("Rien à planifier : ces jours ont déjà un plan.");
    return [];
  }
  const deja = dejaMontre(demandes[0].date, new Set(demandes.map((d) => d.date)));
  const utilisesSemaine = new Set();
  const ecrits = [];
  let claude = null;
  if (!sansIA && claudeDisponible()) {
    try {
      claude = await choisirAvecClaude(demandes, permises, deja);
    } catch (e) {
      journal("Claude n’a pas pu préparer la semaine, plan simple à la place :", e.message);
    }
  } else if (!sansIA) {
    journal("Pas de clé ANTHROPIC_API_KEY : plan simple, sans Claude.");
  }
  for (const demande of demandes) {
    let res = null;
    const choix = claude?.jours.find((j) => j.date === demande.date);
    if (choix) {
      res = verifierJour(choix, demande, { codes: claude.codes, refus: claude.refus, deja, utilisesSemaine });
      if (res.erreur) {
        journal(`${demande.date} : le choix de Claude ne tient pas (${res.erreur}), plan simple à la place.`);
        res = null;
      }
    }
    res ??= choisirSansIA(demande, permises, deja, utilisesSemaine);
    if (!res) {
      journal(`${demande.date} : impossible de préparer ce jour.`);
      continue;
    }
    res.jour.creations.forEach((c) => utilisesSemaine.add(c.id));
    if (res.jour.matin) utilisesSemaine.add(res.jour.matin.id);
    const plan = {
      date: demande.date,
      jour: nomDuJour(demande.date),
      format: demande.format,
      theme: demande.theme,
      couleur: couleurDuJour(demande.date),
      avent: avent(demande.date),
      prepare: { par: choix && !res.notes.includes("préparé sans Claude") ? "claude" : "regles", le: new Date().toISOString(), notes: res.notes },
      annule: false,
      ...res.jour,
      publie: {},
    };
    ecrireJSON(fichierPlan(demande.date), plan);
    ecrits.push(plan);
    journal(`${demande.date} : ${plan.format} « ${plan.titre} ${plan.titreItalique} » (${plan.creations.length} créations)${res.notes.length ? ` — ${res.notes.join(", ")}` : ""}`);
  }
  return ecrits;
}

// ---------- command line ----------

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  // On GitHub, nothing is planned before the account is connected (the week would go out
  // with the simple texts made without Claude if the Claude key comes after).
  if (process.env.GITHUB_ACTIONS && !(await import("./jeton.mjs")).jetonPresent()) {
    journal("Pas encore de jeton Instagram (secret INSTAGRAM_TOKEN) : la semaine sera préparée une fois le compte branché.");
    process.exit(0);
  }
  const valeur = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : null; };
  const demain = ajouterJours(jourParis(), 1);
  const dates = valeur("--jours")?.split(",").map((s) => s.trim()) ?? Array.from({ length: 7 }, (_, k) => ajouterJours(demain, k));
  const plans = await planifier(dates, { remplacer: args.includes("--remplacer"), sansIA: args.includes("--sans-ia") });
  if (args.includes("--courriel") && plans.length) {
    const { envoyerApercu } = await import("./apercu.mjs");
    await envoyerApercu(plans);
  }
}
