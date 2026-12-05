// Answers the comments of the last posts: Claude reads each new one with what the post shows,
// answers what is simple and sure, hides obvious spam, and sends everything else to the team.
//
//   node src/commentaires.mjs           every 30 minutes (.github/workflows/commentaires.yml)
//   node src/commentaires.mjs --essai   shows what it would do, answers nothing
//
// etat/commentaires.json keeps only the comments' ids and what was done (no names, no words):
// the repository is public.
import { chemin, config, lireJSON, ecrireJSON, espacesFines, prixLisible, journal } from "./commun.mjs";
import { lireCatalogue } from "./catalogue.mjs";
import { historique } from "./plan.mjs";
import { demanderJSON, claudeDisponible, regles, objet, texte, liste } from "./claude.mjs";
import { envoyer, paragraphe, titre, lien } from "./courriel.mjs";
import * as insta from "./instagram.mjs";

const ESSAI = process.argv.includes("--essai");
const ETAT = chemin("etat", "commentaires.json");
const JOUR = 86400000;

const CONSIGNES = `Tu lis les nouveaux commentaires laissés sous les publications Instagram d'Artistes du Ciel et tu décides pour chacun :
- « repondre » : remerciements, compliments, émojis, « Amen », encouragements ; questions simples dont la réponse est sûre d'après ce que montre la publication (prix affiché d'une création montrée, nom de l'atelier, comment commander : directement auprès du créateur, depuis sa page sur artistesduciel.fr, lien en bio ; comment devenir créateur : « Devenir créateur » sur artistesduciel.fr, offert jusqu'au 2 février 2027). Un créateur qui commente la publication qui le montre : remercie-le chaleureusement.
- « signaler » : tout ce qui demande une personne : critique, plainte, question sur une commande, un délai, une livraison, une taille ou une matière non indiquée, demande de prière ou confidence personnelle, deuil, sujet sensible, débat, question théologique, demande de partenariat ou de presse, question précise d'un créateur, et tout doute.
- « masquer » : spam évident (promotion d'un autre compte, faux recruteur « écris-nous en DM pour collaborer », arnaque, lien suspect), insulte, haine, contenu sexuel.
- « ignorer » : un commentaire qui ne fait qu'identifier un ami (« @marie regarde ») ou qui ne s'adresse pas au compte.

Pour « repondre », écris la réponse : 1 ou 2 phrases courtes, chaleureuses, simples, variées d'un commentaire à l'autre (jamais « Merci pour votre commentaire »), au vouvoiement sauf si la personne tutoie, au plus un émoji. Dans la langue du commentaire. Sans @ au début (il est ajouté tout seul). N'invente rien : si la réponse n'est pas dans ce qui t'est donné, choisis « signaler ».
Pour « signaler » et « masquer », la raison en quelques mots ; la réponse reste vide.`;

const SCHEMA = objet({
  decisions: liste(objet({
    id: texte("L'identifiant du commentaire"),
    action: { type: "string", enum: ["repondre", "signaler", "masquer", "ignorer"] },
    reponse: texte("La réponse si action = repondre, sinon chaîne vide"),
    raison: texte("Pourquoi, en quelques mots"),
  })),
});

async function contexteDesPublications(medias) {
  const catalogue = await lireCatalogue().catch(() => null);
  const parMedia = new Map(historique().filter((h) => h.media_id).map((h) => [h.media_id, h]));
  const contexte = new Map();
  for (const m of medias) {
    const h = parMedia.get(m.id);
    const creations = (h?.creations || []).map((id) => catalogue?.parId.get(id)).filter(Boolean);
    contexte.set(m.id, [
      `Publication du ${m.timestamp.slice(0, 10)} (${m.permalink})`,
      `Légende : ${(m.caption || "").slice(0, 700)}`,
      ...creations.map((c) => `- ${c.nom}, par ${c.atelier.nom} (${c.atelier.lieu || "lieu non précisé"}) : ${prixLisible(c.prix)}. ${c.description.slice(0, 220)} Page : ${c.lien}`),
    ].join("\n"));
  }
  return contexte;
}

async function principal() {
  const cfg = config().commentaires;
  const etat = lireJSON(ETAT, { traites: {} });
  const moi = await insta.compte();
  const depuis = Date.now() - cfg.joursSuivis * JOUR;
  const medias = (await insta.mediasRecents(20)).filter((m) => new Date(m.timestamp).getTime() >= depuis && m.comments_count > 0);

  const nouveaux = [];
  for (const m of medias) {
    for (const c of await insta.commentaires(m.id)) {
      if (etat.traites[c.id] || c.hidden || c.username === moi.username) continue;
      const reponses = c.replies?.data || [];
      const nous = reponses.filter((r) => r.username === moi.username);
      if (nous.length) {
        // We already answered: a new message from them afterwards goes to the team.
        const derniere = nous.map((r) => r.timestamp).sort().at(-1);
        for (const r of reponses) {
          if (r.username !== moi.username && r.timestamp > derniere && !etat.traites[r.id]) {
            nouveaux.push({ media: m, id: r.id, username: r.username, text: r.text, suite: c.text, deja: true });
          }
        }
        etat.traites[c.id] = { action: "deja-repondu", le: new Date().toISOString() };
        continue;
      }
      if (Date.now() - new Date(c.timestamp).getTime() > 7 * JOUR) {
        etat.traites[c.id] = { action: "trop-ancien", le: new Date().toISOString() };
        continue;
      }
      nouveaux.push({ media: m, id: c.id, username: c.username, text: c.text });
    }
  }
  if (!nouveaux.length) {
    journal("Aucun nouveau commentaire.");
    return ecrireJSON(ETAT, etat);
  }
  journal(`${nouveaux.length} nouveau(x) commentaire(s).`);

  let decisions = new Map();
  const aRelire = nouveaux.filter((n) => !n.deja);
  if (aRelire.length && claudeDisponible() && cfg.repondre) {
    const contexte = await contexteDesPublications([...new Map(aRelire.map((n) => [n.media.id, n.media])).values()]);
    const lignes = [...new Set(aRelire.map((n) => n.media.id))].map((idMedia) => {
      const ici = aRelire.filter((n) => n.media.id === idMedia);
      return `### ${contexte.get(idMedia)}\n\nCommentaires :\n${ici.map((n) => `- id ${n.id} — ${n.username} : « ${n.text} »`).join("\n")}`;
    });
    try {
      const r = await demanderJSON({ systeme: `${regles()}\n\n${CONSIGNES}`, contenu: lignes.join("\n\n"), schema: SCHEMA, effort: "medium" });
      decisions = new Map(r.decisions.map((d) => [d.id, d]));
    } catch (e) {
      journal("Claude n’a pas pu lire les commentaires, ils sont envoyés à l’équipe :", e.message);
    }
  }

  const aVoir = [], faits = [];
  let reponses = 0;
  for (const n of nouveaux) {
    let d = n.deja ? { action: "signaler", raison: "nouvelle réponse dans une conversation" } : decisions.get(n.id) || { action: "signaler", raison: cfg.repondre ? "pas de décision automatique" : "réponses automatiques coupées" };
    if (d.action === "repondre" && (!d.reponse?.trim() || reponses >= cfg.maxReponsesParPassage)) d = { action: "signaler", raison: "réponse à écrire" };
    if (d.action === "masquer" && !config().commentaires.masquerLeSpam) d = { ...d, action: "signaler" };
    const message = d.action === "repondre" ? `@${n.username} ${espacesFines(d.reponse.trim())}` : "";
    if (ESSAI) {
      console.log(`[${d.action}] ${n.username} : « ${n.text} »${message ? `\n   → ${message}` : ""}${d.raison ? `\n   (${d.raison})` : ""}`);
      continue;
    }
    try {
      if (d.action === "repondre") { await insta.repondre(n.id, message); reponses++; faits.push({ n, message }); }
      if (d.action === "masquer") await insta.masquer(n.id);
    } catch (e) {
      d = { action: "signaler", raison: `échec : ${e.message}` };
    }
    if (d.action === "signaler" || d.action === "masquer") aVoir.push({ n, d });
    etat.traites[n.id] = { action: d.action, le: new Date().toISOString() };
  }
  if (ESSAI) return;
  // Keep the last 3000 decisions.
  etat.traites = Object.fromEntries(Object.entries(etat.traites).sort((a, b) => (a[1].le < b[1].le ? -1 : 1)).slice(-3000));
  ecrireJSON(ETAT, etat);
  journal(`${faits.length} réponse(s), ${aVoir.length} à voir par l’équipe.`);

  if (aVoir.length) {
    const bloc = ({ n, d }) => `<div style="border-left:3px solid #DCB46B;padding:6px 12px;margin:0 0 14px">
      <div><b>${n.username}</b> sur ${lien(n.media.permalink, "cette publication")}${d.action === "masquer" ? " — <b>masqué</b> (réversible dans Instagram)" : ""}</div>
      ${n.suite ? `<div style="color:#6b6457">En réponse à : « ${n.suite.replace(/</g, "&lt;")} »</div>` : ""}
      <div>« ${n.text.replace(/</g, "&lt;")} »</div>
      <div style="color:#6b6457;font-size:13px">${d.raison || ""}</div></div>`;
    await envoyer({
      sujet: `Instagram : ${aVoir.length} commentaire${aVoir.length > 1 ? "s" : ""} à voir`,
      html: titre("À voir par une personne") + aVoir.map(bloc).join("") +
        (faits.length ? titre("Réponses envoyées automatiquement") + `<ul>${faits.map(({ n, message }) => `<li>« ${n.text.replace(/</g, "&lt;")} » → ${message.replace(/</g, "&lt;")}</li>`).join("")}</ul>` : "") +
        paragraphe("Répondez depuis l’application Instagram (Notifications ou la publication)."),
    });
  }
}

try {
  if (!(await import("./jeton.mjs")).jetonPresent()) {
    journal("Pas encore de jeton Instagram (secret INSTAGRAM_TOKEN) : rien à lire.");
    process.exit(0);
  }
  await principal();
} catch (e) {
  journal("ÉCHEC :", e.stack || e.message);
  process.exit(1);
}
