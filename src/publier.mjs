// Publishes the day, in two steps around GitHub Pages (Instagram fetches pictures from a public address):
//
//   node src/publier.mjs --etape rendu [--creneau matin|soir] [--date AAAA-MM-JJ]
//        draws what is due into public/<date>-<creneau>/ (published next by GitHub Pages)
//   node src/publier.mjs --etape envoi
//        MEDIA_BASE = the Pages address: publishes the post, then its story, and notes it all
//
// Morning: the story of the day (the creators' Advent calendar, then « la création du jour »).
// Evening: the carousel or Reel, then a story announcing it.
import fs from "node:fs";
import path from "node:path";
import { chemin, config, lireJSON, ecrireJSON, jourParis, heureParis, journal, pause, dateLisible } from "./commun.mjs";
import { lireCatalogue } from "./catalogue.mjs";
import { lirePlan, fichierPlan, planifier, historique } from "./plan.mjs";
import { rendreJour } from "./rendu/rendu.mjs";
import { envoyer, paragraphe, titre, lien } from "./courriel.mjs";
import { jetonPresent } from "./jeton.mjs";

const args = process.argv.slice(2);
const valeur = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : null; };
const PUBLIC = chemin("public");

/** Passes a value to the next steps of the GitHub workflow. */
function sortie(nom, v) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${nom}=${v}\n`);
  journal(`${nom} = ${v}`);
}

async function rendu() {
  const cfg = config();
  const date = valeur("--date") || jourParis();
  const creneau = valeur("--creneau") || (heureParis() < 13 ? "matin" : "soir");
  const rien = (raison) => { journal(`Rien à publier (${creneau} du ${date}) : ${raison}.`); sortie("a_publier", "0"); };
  if (cfg.pause) return rien("l’automatisation est en pause (config.json)");
  if (!jetonPresent()) return rien("pas encore de jeton Instagram (secret INSTAGRAM_TOKEN, voir le LISEZ-MOI)");
  if (creneau === "matin" && !cfg.storyDuMatin) return rien("pas de story du matin (config.json)");
  let plan = lirePlan(date);
  if (!plan) {
    journal(`Pas de plan pour le ${date} : on le prépare maintenant.`);
    [plan] = await planifier([date]);
    if (!plan) return rien("aucun plan possible");
  }
  if (plan.annule) return rien("ce jour est annulé dans son plan");
  if (creneau === "matin" && plan.publie?.matin) return rien("la story du matin est déjà publiée");
  if (creneau === "soir" && plan.publie?.post && (plan.publie?.story || !cfg.storyApresPublication)) return rien("déjà publié");

  const dossier = `${date}-${creneau}`;
  fs.rmSync(PUBLIC, { recursive: true, force: true });
  const catalogue = await lireCatalogue();
  const manifeste = await rendreJour(plan, creneau, catalogue, path.join(PUBLIC, dossier));
  if (creneau === "matin" && !manifeste.matin) return rien("la création du matin n’est plus en ligne");
  ecrireJSON(path.join(PUBLIC, dossier, "manifeste.json"), manifeste);
  fs.writeFileSync(path.join(PUBLIC, "index.html"), "<!doctype html><title>Artistes du Ciel</title><p>Images publiées sur Instagram par l’automatisation d’Artistes du Ciel.</p>");
  sortie("a_publier", "1");
  sortie("dossier", dossier);
}

/** Instagram fetches the files from Pages: wait until they are really online. */
async function attendreEnLigne(urls) {
  for (let essai = 0; essai < 30; essai++) {
    const etats = await Promise.all(urls.map((u) => fetch(u, { method: "HEAD" }).then((r) => r.ok).catch(() => false)));
    if (etats.every(Boolean)) return;
    await pause(10000);
  }
  throw new Error("Les images ne sont pas en ligne sur GitHub Pages après 5 minutes.");
}

function noter(entree) {
  const h = historique();
  h.push({ ...entree, le: new Date().toISOString() });
  ecrireJSON(chemin("etat", "historique.json"), h.slice(-400));
}

async function envoi() {
  const insta = await import("./instagram.mjs");
  const base = (process.env.MEDIA_BASE || "").replace(/\/?$/, "/");
  const dossier = valeur("--dossier") || process.env.DOSSIER || fs.readdirSync(PUBLIC).find((d) => fs.existsSync(path.join(PUBLIC, d, "manifeste.json")));
  if (!base.startsWith("https://") || !dossier) throw new Error("MEDIA_BASE (adresse GitHub Pages) ou le dossier du jour manque.");
  const m = lireJSON(path.join(PUBLIC, dossier, "manifeste.json"));
  const url = (f) => `${base}${dossier}/${f}`;
  await attendreEnLigne(m.fichiers.map(url));

  const plan = lirePlan(m.date);
  plan.publie ??= {};
  const enregistrer = () => ecrireJSON(fichierPlan(m.date), plan);

  if (m.creneau === "matin") {
    const r = await insta.publierStory({ image: url(m.matin.fichier) });
    plan.publie.matin = { id: r.id, le: new Date().toISOString() };
    enregistrer();
    noter({ date: m.date, creneau: "matin", type: "story", titre: plan.avent ? `Avent, jour ${plan.avent}` : "La création du jour", creations: [m.matin.creation], media_id: r.id });
    journal(`Story du matin publiée : ${m.matin.nom} (${m.matin.atelier}).`);
    return;
  }

  const p = m.publication;
  if (!plan.publie.post) {
    const r = p.format === "reel"
      ? await insta.publierReel({ video: url(p.video), couverture: url(p.couverture), legende: p.legende, collaborateurs: p.collaborateurs })
      : await insta.publierCarrousel({ images: p.images.map(url), alts: p.alts, legende: p.legende, collaborateurs: p.collaborateurs });
    plan.publie.post = { id: r.id, permalink: r.permalink, le: new Date().toISOString() };
    enregistrer();
    noter({ date: m.date, creneau: "soir", type: p.format, theme: p.theme, titre: p.titre, atelier: p.atelier, creations: p.creations, ateliers: p.ateliers, media_id: r.id, permalink: r.permalink });
    journal(`${p.format === "reel" ? "Reel" : "Carrousel"} publié : ${r.permalink}`);
  }
  if (m.story && !plan.publie.story) {
    // A minute apart, as a person would do it.
    await pause(60000);
    const r = await insta.publierStory({ image: url(m.story.fichier) });
    plan.publie.story = { id: r.id, le: new Date().toISOString() };
    enregistrer();
    noter({ date: m.date, creneau: "soir", type: "story", titre: `Annonce : ${p.titre}`, creations: [], media_id: r.id });
    journal("Story d’annonce publiée.");
  }
  await envoyer({
    sujet: `Instagram : « ${p.titre} » est publié`,
    html:
      titre(`${dateLisible(m.date)} : ${p.format === "reel" ? "Reel" : "carrousel"} « ${p.titre} »`) +
      paragraphe(`Publié automatiquement${plan.publie.post.permalink ? " :" : "."}`) +
      (plan.publie.post.permalink ? `<p>${lien(plan.publie.post.permalink)}</p>` : "") +
      titre("Légende") + paragraphe(p.legende) +
      titre("Créations montrées") + `<ul>${p.details.map((d) => `<li>${lien(d.lien, d.nom)} — ${d.atelier}, ${d.prix}</li>`).join("")}</ul>` +
      (p.collaborateurs?.length ? paragraphe(`Invitation à collaborer envoyée à @${p.collaborateurs.join(", @")} : la publication apparaîtra aussi sur son profil quand il l’acceptera.`) : "") +
      paragraphe("Pensez à prévenir les créateurs montrés : ils sont identifiés dans la légende."),
  });
}

try {
  if (valeur("--etape") === "envoi") await envoi();
  else await rendu();
} catch (e) {
  journal("ÉCHEC :", e.stack || e.message);
  await envoyer({
    sujet: "Instagram : une publication automatique a échoué",
    html: paragraphe(`L’étape « ${valeur("--etape") || "rendu"} » s’est arrêtée sur cette erreur :`) + `<pre style="white-space:pre-wrap;background:#f3efe6;padding:12px;border-radius:8px">${String(e.message).replace(/</g, "&lt;")}</pre>` + paragraphe("Rien n’a été publié deux fois : la prochaine exécution reprendra là où elle s’est arrêtée. Pour publier tout de suite, relancez le workflow « Publier » dans l’onglet Actions de GitHub."),
  });
  process.exit(1);
}
