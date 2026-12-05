// Local preview of a day, without publishing: node outils/apercu.mjs 2026-12-08 [--zones]
// Draws the morning story and the evening post into apercu/<date>/ and prints the caption.
import { lireCatalogue } from "../src/catalogue.mjs";
import { lirePlan } from "../src/plan.mjs";
import { rendreJour, ouvrirNavigateur } from "../src/rendu/rendu.mjs";
import { chemin } from "../src/commun.mjs";

const args = process.argv.slice(2);
if (args.includes("--zones")) process.env.ZONES = "1";
const dates = args.filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
const catalogue = await lireCatalogue();
const { navigateur, page } = await ouvrirNavigateur();
try {
  for (const date of dates) {
    const plan = lirePlan(date);
    if (!plan) { console.log(`${date} : pas de plan (npm run planifier -- --jours ${date})`); continue; }
    const dossier = chemin("apercu", date + (process.env.ZONES ? "-zones" : ""));
    const matin = await rendreJour(plan, "matin", catalogue, dossier, { page });
    const soir = await rendreJour(plan, "soir", catalogue, dossier, { page });
    console.log(`\n=== ${date} (${plan.jour}) : ${plan.format} « ${soir.publication.titre} » → ${dossier}`);
    console.log([...(matin.fichiers || []), ...soir.fichiers].join(", "));
    console.log("\n" + soir.publication.legende + "\n");
  }
} finally {
  await navigateur.close();
}
