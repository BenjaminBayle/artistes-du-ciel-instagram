// Draws a day's pictures and video from its plan and the live market (prices read today).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { chemin, config, prixLisible, espacesFines, UA, journal, numeroDuJour, NB } from "../commun.mjs";

const PLANCHE = chemin("src", "rendu", "gabarits.html");

function navigateurChrome() {
  const essais = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser"];
  return essais.find((p) => p && fs.existsSync(p));
}

export async function ouvrirNavigateur() {
  const navigateur = await chromium.launch({ executablePath: navigateurChrome(), args: ["--allow-file-access-from-files"] });
  const page = await navigateur.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => journal("Erreur dans le gabarit :", e.message));
  await page.addInitScript(`window.LOGO_SVG = ${JSON.stringify(fs.readFileSync(chemin("assets", "logo.svg"), "utf8"))};
window.LOGO_CREAM = ${JSON.stringify(fs.readFileSync(chemin("assets", "logo-creme.svg"), "utf8"))};`);
  await page.goto("file://" + PLANCHE + (process.env.ZONES ? "?zones=1" : ""));
  return { navigateur, page };
}

// ---------- photos ----------

/** The creation's photo, downloaded once, upright, as a JPEG on the site's ivory: { fichier, largeur }. */
export async function photoLocale(url, id) {
  const dossier = chemin("cache", "photos");
  fs.mkdirSync(dossier, { recursive: true });
  const fichier = path.join(dossier, `${id}.jpg`);
  if (!fs.existsSync(fichier)) {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error(`Photo introuvable (${r.status}) : ${url}`);
    const original = Buffer.from(await r.arrayBuffer());
    const meta = await sharp(original).metadata();
    fs.writeFileSync(fichier + ".largeur", String(Math.min(meta.width || 0, meta.height || 0)));
    await sharp(original).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#F7F4EE" }).jpeg({ quality: 90 }).toFile(fichier);
  }
  const largeur = Number(fs.readFileSync(fichier + ".largeur", "utf8")) || 0;
  return { fichier: "file://" + fichier, largeur };
}

// ---------- what the day shows, read live ----------

const listeFr = (t) => (t.length < 2 ? t.join("") : `${t.slice(0, -1).join(", ")} et ${t.at(-1)}`);

/** The plan's creations as they are on the site today (offline ones replaced by the spares). */
export async function creationsDuJour(plan, catalogue) {
  const vues = new Set();
  const liste = [];
  for (const entree of [...plan.creations, ...(plan.reserves || []).map((id) => ({ id, pastille: "", alt: "" }))]) {
    if (liste.length >= 6) break;
    const c = catalogue.parId.get(entree.id);
    if (!c || vues.has(c.id)) continue;
    if (plan.theme === "atelier" && plan.atelier && c.atelier.slug !== plan.atelier) continue;
    if (plan.budgetMax && (!c.prix || c.prix > plan.budgetMax)) continue;
    vues.add(c.id);
    const p = await photoLocale(c.photo, c.id);
    liste.push({ ...c, photoLocale: p.fichier, largeurPhoto: p.largeur, pastille: entree.pastille || "", alt: entree.alt || "" });
  }
  if (liste.length < 4) throw new Error(`Seulement ${liste.length} créations encore en ligne pour le ${plan.date} : publication annulée.`);
  // The cover: the first large photo of an atelier allowed there.
  const cfg = config();
  const i = liste.findIndex((c) => c.largeurPhoto >= 1000 && !cfg.ateliersJamaisEnCouverture.includes(c.atelier.slug));
  if (i > 0) liste.unshift(...liste.splice(i, 1));
  return liste;
}

/** The caption: Claude's words, the creators' accounts, the hashtags. */
export function legendeComplete(plan, creations) {
  const pseudos = [...new Set(creations.map((c) => c.atelier.instagram).filter(Boolean))].slice(0, 15);
  const mentions = plan.theme === "atelier" ? (pseudos[0] ? `Atelier${NB}: @${pseudos[0]}` : "") : pseudos.length ? `Créations de ${listeFr(pseudos.map((p) => "@" + p))}` : "";
  const verset = plan.verset && !plan.legende.includes(plan.verset.ref) ? `«${NB}${plan.verset.texte}${NB}» (${plan.verset.ref})` : "";
  return [verset, espacesFines(plan.legende), mentions, (plan.hashtags || []).slice(0, 5).join(" ")].filter(Boolean).join("\n\n");
}

const donneesCreation = (c) => ({ photo: c.photoLocale, atelier: c.atelier.nom, nom: c.nom, prix: prixLisible(c.prix), pastille: c.pastille });

// ---------- drawing ----------

async function cliche(page, spec, fichier) {
  const sz = await page.evaluate((s) => window.dessiner(s), spec);
  await page.setViewportSize({ width: sz.w, height: sz.h });
  await page.evaluate(() => window.pret());
  await page.waitForTimeout(60);
  await page.locator("#s").screenshot({ path: fichier, type: "jpeg", quality: 92 });
}

async function video(page, spec, dossier) {
  await page.setViewportSize({ width: 1080, height: 1920 });
  const duree = await page.evaluate((s) => window.reel.preparer(s), spec);
  await page.evaluate(() => window.pret());
  const images = path.join(dossier, ".images");
  fs.rmSync(images, { recursive: true, force: true });
  fs.mkdirSync(images, { recursive: true });
  const n = Math.round(duree * 30);
  for (let k = 0; k < n; k++) {
    await page.evaluate((t) => window.reel.instant(t), k / 30);
    await page.locator("#s").screenshot({ path: path.join(images, `${String(k).padStart(5, "0")}.jpg`), type: "jpeg", quality: 92 });
  }
  // The cover: the opening, once its words are in place.
  await page.evaluate(() => window.reel.instant(2.2));
  await page.locator("#s").screenshot({ path: path.join(dossier, "couverture.jpg"), type: "jpeg", quality: 92 });

  const sortie = path.join(dossier, "reel.mp4");
  const args = ["-y", "-loglevel", "error", "-framerate", "30", "-i", path.join(images, "%05d.jpg")];
  const musiques = config().musiqueDesReels ? fs.readdirSync(chemin("assets", "musique")).filter((f) => f.endsWith(".mp3")).sort() : [];
  if (musiques.length) {
    const piste = chemin("assets", "musique", musiques[numeroDuJour(spec.date) % musiques.length]);
    const d = (n / 30).toFixed(2);
    args.push("-i", piste, "-filter_complex", `[1:a]atrim=0:${d},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.8,afade=t=out:st=${(n / 30 - 1.8).toFixed(2)}:d=1.8,volume=0.85[a]`, "-map", "0:v", "-map", "[a]", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2");
  }
  args.push("-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-profile:v", "high", "-r", "30", "-g", "60", "-sc_threshold", "0", "-shortest", "-movflags", "+faststart", sortie);
  execFileSync("ffmpeg", args, { stdio: "inherit" });
  fs.rmSync(images, { recursive: true, force: true });
  return { duree };
}

/**
 * Draws what the day publishes in that slot into `dossier`, and returns the manifest the
 * publisher reads (files, caption, alt texts, collaborators).
 * @param {"matin"|"soir"} creneau
 */
export async function rendreJour(plan, creneau, catalogue, dossier, { page } = {}) {
  fs.mkdirSync(dossier, { recursive: true });
  const cfg = config();
  let ouvert = null;
  if (!page) { ouvert = await ouvrirNavigateur(); page = ouvert.page; }
  const manifeste = { date: plan.date, creneau, couleur: plan.couleur, fichiers: [] };
  try {
    if (creneau === "matin") {
      const c = plan.matin && catalogue.parId.get(plan.matin.id);
      if (c) {
        const p = await photoLocale(c.photo, c.id);
        await cliche(page, {
          type: "matin", couleur: plan.couleur, numero: plan.avent,
          surtitre: plan.avent ? "Le calendrier de l’Avent des créateurs" : "La création du jour",
          photo: p.fichier, atelier: c.atelier.nom, nom: c.nom, prix: prixLisible(c.prix),
        }, path.join(dossier, "matin.jpg"));
        manifeste.matin = { fichier: "matin.jpg", creation: c.id, nom: c.nom, atelier: c.atelier.nom, lien: c.lien };
        manifeste.fichiers.push("matin.jpg");
      }
      return manifeste;
    }

    const creations = await creationsDuJour(plan, catalogue);
    const base = { couleur: plan.couleur, surtitre: plan.surtitre, titre: plan.titre, titreItalique: plan.titreItalique };
    const pub = {
      format: plan.format,
      theme: plan.theme,
      titre: `${plan.titre} ${plan.titreItalique}`.trim(),
      atelier: plan.theme === "atelier" ? creations[0].atelier.slug : "",
      legende: legendeComplete(plan, creations),
      collaborateurs: plan.theme === "atelier" && creations[0].atelier.instagram ? [creations[0].atelier.instagram] : [],
      creations: creations.map((c) => c.id),
      ateliers: [...new Set(creations.map((c) => c.atelier.slug))],
      details: creations.map((c) => ({ id: c.id, nom: c.nom, atelier: c.atelier.nom, prix: prixLisible(c.prix), lien: c.lien })),
    };
    if (plan.format === "reel") {
      const r = await video(page, { ...base, date: plan.date, creations: creations.map(donneesCreation), fin: plan.fin }, dossier);
      Object.assign(pub, { video: "reel.mp4", couverture: "couverture.jpg", duree: r.duree });
      manifeste.fichiers.push("reel.mp4", "couverture.jpg");
    } else {
      const images = [];
      const alts = [];
      const premier = plan.theme === "verset" && plan.verset
        ? { type: "verset", ...base, verset: plan.verset }
        : { type: "couverture", ...base, photo: creations[0].photoLocale };
      images.push(premier);
      alts.push(plan.theme === "verset" && plan.verset ? `${plan.verset.ref} : « ${plan.verset.texte} »` : `${plan.surtitre}. ${plan.titre} ${plan.titreItalique}. Photo : ${creations[0].nom}, par ${creations[0].atelier.nom}.`);
      for (const c of creations) {
        images.push({ type: "creation", couleur: plan.couleur, ...donneesCreation(c) });
        alts.push(`${c.alt ? c.alt + " " : ""}${c.nom}, par ${c.atelier.nom}, ${prixLisible(c.prix)}.`);
      }
      images.push({ type: "fin", couleur: plan.couleur, ...plan.fin });
      alts.push(`${plan.fin.titre} ${plan.fin.titreItalique}. ${plan.fin.texte} Lien en bio : artistesduciel.fr.`);
      pub.images = [];
      for (const [k, spec] of images.entries()) {
        const nom = `${String(k + 1).padStart(2, "0")}.jpg`;
        await cliche(page, spec, path.join(dossier, nom));
        pub.images.push(nom);
        manifeste.fichiers.push(nom);
      }
      pub.alts = alts.map((a) => a.slice(0, 1000));
    }
    manifeste.publication = pub;
    if (cfg.storyApresPublication) {
      await cliche(page, {
        type: "annonce", couleur: plan.couleur,
        surtitre: plan.format === "reel" ? "Nouvelle vidéo" : "Nouveau post",
        titre: plan.story?.titre || plan.titre, titreItalique: plan.story?.titreItalique || plan.titreItalique,
        texte: plan.story?.texte || "", photos: creations.map((c) => c.photoLocale),
      }, path.join(dossier, "story.jpg"));
      manifeste.story = { fichier: "story.jpg" };
      manifeste.fichiers.push("story.jpg");
    }
    return manifeste;
  } finally {
    if (ouvert) await ouvert.navigateur.close();
  }
}

/** A contact sheet of the week (each day's first picture), for the preview e-mail. */
export async function planche(plans, catalogue, fichier) {
  const { navigateur, page } = await ouvrirNavigateur();
  const vignettes = [];
  try {
    for (const plan of plans) {
      try {
        const creations = await creationsDuJour(plan, catalogue);
        const base = { couleur: plan.couleur, surtitre: plan.surtitre, titre: plan.titre, titreItalique: plan.titreItalique };
        const spec = plan.theme === "verset" && plan.verset ? { type: "verset", ...base, verset: plan.verset } : { type: "couverture", ...base, photo: creations[0].photoLocale };
        const tmp = path.join(path.dirname(fichier), `.v-${plan.date}.jpg`);
        await cliche(page, spec, tmp);
        vignettes.push({ plan, image: await sharp(tmp).resize(400, 500).toBuffer() });
        fs.rmSync(tmp);
      } catch (e) {
        journal(`Aperçu du ${plan.date} impossible :`, e.message);
      }
    }
  } finally {
    await navigateur.close();
  }
  const parRang = 4, L = 400, H = 500, marge = 24, legende = 56;
  const rangs = Math.ceil(vignettes.length / parRang);
  const largeur = parRang * L + (parRang + 1) * marge, hauteur = rangs * (H + legende) + (rangs + 1) * marge;
  const calques = [];
  vignettes.forEach((v, k) => {
    const x = marge + (k % parRang) * (L + marge), y = marge + Math.floor(k / parRang) * (H + legende + marge);
    calques.push({ input: v.image, left: x, top: y });
    const lib = `${v.plan.jour} ${Number(v.plan.date.slice(8))} · ${v.plan.format === "reel" ? "Reel" : "carrousel"}`;
    calques.push({ input: Buffer.from(`<svg width="${L}" height="${legende}" xmlns="http://www.w3.org/2000/svg"><text x="0" y="36" font-family="Helvetica, Arial, sans-serif" font-size="26" fill="#23251c">${lib}</text></svg>`), left: x, top: y + H });
  });
  await sharp({ create: { width: largeur, height: hauteur, channels: 3, background: "#F7F4EE" } }).composite(calques).jpeg({ quality: 85 }).toFile(fichier);
  return fichier;
}
