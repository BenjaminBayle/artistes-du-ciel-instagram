// The week's preview e-mail, sent on Sunday once the week is planned: a sheet of the first
// pictures and, for each day, its idea, caption and creations (prices read today).
import fs from "node:fs";
import { chemin, config, dateLisible, prixLisible, espacesFines } from "./commun.mjs";
import { lireCatalogue } from "./catalogue.mjs";
import { planche, creationsDuJour, legendeComplete } from "./rendu/rendu.mjs";
import { envoyer, paragraphe, titre, lien } from "./courriel.mjs";

export async function envoyerApercu(plans) {
  const catalogue = await lireCatalogue();
  fs.mkdirSync(chemin("cache"), { recursive: true });
  const fichier = await planche(plans, catalogue, chemin("cache", "semaine.jpg"));
  const depot = process.env.GITHUB_REPOSITORY ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}` : "";
  let html = paragraphe("Voici ce qui partira tout seul cette semaine (image jointe). Rien à faire si tout vous va.") +
    paragraphe("Pour changer ou annuler un jour : demandez-le à Claude Code, ou ouvrez le fichier du jour dans le dossier plans/ et mettez \"annule\": true.") +
    (config().pause ? paragraphe("⚠️ L’automatisation est en pause (config.json) : rien ne sera publié tant que \"pause\" vaut true.") : "");
  for (const plan of plans) {
    let creations = [];
    try { creations = await creationsDuJour(plan, catalogue); } catch {}
    html += titre(`${dateLisible(plan.date)} — ${plan.format === "reel" ? "Reel" : "carrousel"} « ${plan.titre} ${plan.titreItalique} »`) +
      paragraphe(`${plan.idee}${plan.prepare?.par === "regles" ? " (préparé sans Claude)" : ""}`) +
      `<div style="background:#f3efe6;border-radius:8px;padding:10px 12px;margin:0 0 10px;white-space:pre-wrap">${espacesFines(legendeComplete(plan, creations)).replace(/</g, "&lt;")}</div>` +
      `<ul style="margin:0 0 8px">${creations.map((c) => `<li>${lien(c.lien, c.nom)} — ${c.atelier.nom}, ${prixLisible(c.prix)}</li>`).join("")}</ul>` +
      (plan.matin ? paragraphe(`Story du matin${plan.avent ? ` (Avent, jour ${plan.avent})` : ""} : ${plan.matin.nom}, par ${plan.matin.atelier}.`) : "") +
      (depot ? `<p style="font-size:13px">${lien(`${depot}/blob/main/plans/${plan.date}.json`, "Modifier ce jour")}</p>` : "");
  }
  await envoyer({ sujet: `Instagram : la semaine du ${dateLisible(plans[0].date)} est prête`, html, pieces: [fichier] });
}
