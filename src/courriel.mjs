// E-mails to the team, through Brevo (the site's own sender). Without BREVO_API_KEY or
// COURRIEL nothing is sent and nothing breaks: the message is only written in the log.
import fs from "node:fs";
import path from "node:path";
import { config, echapperHTML, journal } from "./commun.mjs";

/** The GitHub run that sent this e-mail, to open its log. */
export const lienDuPassage = () =>
  process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";

/**
 * @param {{sujet: string, html: string, pieces?: string[]}} message  pieces: files to attach
 */
export async function envoyer({ sujet, html, pieces = [] }) {
  const cle = process.env.BREVO_API_KEY, a = process.env.COURRIEL;
  if (!cle || !a) {
    journal(`(e-mail non envoyé, BREVO_API_KEY ou COURRIEL manquant) ${sujet}`);
    return false;
  }
  const { expediteur } = config();
  const corps = {
    sender: { name: expediteur.nom, email: expediteur.email },
    to: a.split(",").map((email) => ({ email: email.trim() })),
    subject: sujet,
    htmlContent: `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#23251c;max-width:640px">${html}${lienDuPassage() ? `<p style="color:#6b6457;font-size:13px;margin-top:28px">Détail du passage : <a href="${lienDuPassage()}">${lienDuPassage()}</a></p>` : ""}</div>`,
  };
  if (pieces.length) corps.attachment = pieces.map((f) => ({ name: path.basename(f), content: fs.readFileSync(f).toString("base64") }));
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": cle, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(corps),
  });
  if (!r.ok) {
    journal(`E-mail refusé par Brevo (${r.status}) : ${await r.text()}`);
    return false;
  }
  return true;
}

export const paragraphe = (texte) => `<p style="margin:0 0 12px">${echapperHTML(texte).replace(/\n/g, "<br>")}</p>`;
export const titre = (texte) => `<h2 style="font-family:Georgia,serif;font-size:20px;margin:24px 0 10px">${echapperHTML(texte)}</h2>`;
export const lien = (url, texte = url) => `<a href="${echapperHTML(url)}" style="color:#3d4628">${echapperHTML(texte)}</a>`;
