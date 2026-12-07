# Instagram automatique d’Artistes du Ciel

Chaque jour, sans ordinateur allumé, ce dépôt publie sur @artistesduciel :

| Quand (heure de Paris, hiver) | Quoi |
|---|---|
| 8 h 15 | une **story** : le calendrier de l’Avent des créateurs (1er–24 décembre), puis « la création du jour » |
| 18 h | un **carrousel** ou un **Reel** (vidéo animée avec musique), en alternant l’olive et le bordeaux |
| 18 h 01 | une **story** « Nouveau post / Nouvelle vidéo » qui annonce la publication |
| toutes les 30 min, 7 h–22 h 30 | **réponses aux commentaires** : Claude répond à ce qui est simple et sûr, masque le spam évident, et vous envoie par e-mail tout le reste |
| le dimanche à 16 h | Claude **prépare la semaine suivante** et vous l’envoie par e-mail (aperçu + légendes) |

Tout vient du site en direct : vraies créations, vraies photos, prix lus le jour même. Une création retirée du site entre-temps est remplacée par une autre.

## La semaine type (modifiable dans `config.json`)

| Jour | Format | Thème |
|---|---|---|
| lundi | carrousel | un **atelier à la une** (le créateur est invité comme collaborateur : la publication apparaît aussi sur son profil s’il accepte) |
| mardi | Reel | une sélection autour d’une idée |
| mercredi | carrousel | **idées cadeaux** sous un budget |
| jeudi | Reel | un atelier à la une |
| vendredi | carrousel | le **moment de l’année** (Noël, Pâques, fête des mères, rentrée…) |
| samedi | Reel | une sélection |
| dimanche | carrousel | **Parole du dimanche** : un verset (Louis Segond 1910, liste fixe dans `src/versets.json`) puis des créations |

Thèmes possibles : `atelier`, `selection`, `cadeaux`, `saison`, `nouveautes`, `verset`. Formats : `carrousel`, `reel`. Pour un jour sans publication, retirez sa ligne.

## Ce qui est vérifié avant chaque publication

- Les ateliers aux visuels faits par IA sont exclus (`ateliersExclus`), Maison Maor n’est jamais « à la une », les photos trop petites ne font jamais la couverture.
- Claude **regarde chaque photo** choisie et écarte : visuel qui semble fait par IA, montage au texte déformé, photo floue ou sombre, enfant reconnaissable, produit peu visible.
- Une création n’est pas remontrée avant 21 jours ; un atelier n’est pas « à la une » deux fois en 60 jours.
- Avant de préparer la semaine, Claude lit les chiffres des 15 derniers posts (engagement, enregistrements, partages) et reprend les formats et accroches qui ont le mieux marché ; une accroche vague ou racoleuse est refusée.
- Pas plus de 5 hashtags, pas de prix inventé (les prix viennent du site), versets uniquement de la liste.
- Rien n’est placé sous le compteur « 1/8 », le bouton d’identification ni le bouton du son.
- Chaque créateur montré est identifié dans la légende (@ son compte, lu sur sa page du site).
- Rien n’est publié deux fois : si une étape échoue, la suivante reprend là où elle s’est arrêtée, et vous recevez un e-mail.

## Ce que l’API d’Instagram ne permet pas (pour tout le monde)

- **Pas de musique de la bibliothèque Instagram** : les Reels ont leur propre musique (Mixkit, libre de droits, `assets/musique/LICENCE.txt`).
- **Pas de stickers** dans les stories (lien, sondage, question). La story « Nouveau post » dit « À voir sur notre compte » ; vous pouvez toujours ajouter un sticker à la main si vous le souhaitez.
- **Pas de « partager ce post en story »** au sens du bouton : une story dédiée est publiée à la place.
- **Pas de réponses aux messages privés (DM)** : Meta exige pour cela une vérification de l’entreprise et un examen de l’app. Instagram propose ses propres « Questions fréquentes » automatiques dans les DM (Paramètres → Outils pour les entreprises).
- Format des carrousels : **4:5** (1080 × 1350), le plus haut que l’API accepte.

---

## Mise en route (une seule fois, environ 30 minutes)

### 1. Le jeton Instagram (Meta)

Le compte @artistesduciel doit être un compte **professionnel** (c’est déjà le cas : il a été sponsorisé).

1. Ouvrez https://developers.facebook.com/apps et connectez-vous avec votre compte Facebook.
2. **Créer une app** → cas d’usage **« Gérer les messages et le contenu sur Instagram »** → type **Entreprise**. Nom : « Artistes du Ciel – publication ».
3. Dans l’app : **Instagram → Configuration de l’API avec Instagram Business Login**.
4. À la ligne « Générer des jetons d’accès », cliquez **Ajouter un compte**, connectez-vous à **@artistesduciel** et acceptez **toutes** les autorisations : publier du contenu, gérer les commentaires, gérer les messages, statistiques (les statistiques servent à apprendre de vos meilleurs posts).
5. Dans l’application Instagram : Paramètres → Messages et réponses aux stories → Outils connectés → **Autoriser l’accès aux messages** (pour voir vos messages privés dans l’Administration du site).
6. Cliquez **Générer un jeton** à côté de @artistesduciel, connectez-vous, **copiez le jeton** (une longue suite de lettres). Recliquez **Générer un jeton** pour en avoir un second : le premier va dans GitHub (étape 4), le second dans l’Administration du site (Instagram → Connecter). Chacun se renouvelle tout seul.

L’app peut rester en **mode développement** : elle ne sert qu’à votre propre compte. Le jeton dure 60 jours ; il est renouvelé automatiquement chaque lundi.

### 2. La clé Claude (Anthropic)

1. https://console.anthropic.com → **Billing** : ajoutez 10 € de crédit, et une limite de dépense mensuelle (15 € suffit).
2. **API Keys → Create Key** (« instagram ») → copiez la clé (`sk-ant-…`).

Coût estimé : 5 à 10 € par mois (le planning du dimanche, la lecture des photos et des commentaires). Sans clé, tout fonctionne quand même avec des textes simples, sans Claude (et les commentaires vous sont tous envoyés par e-mail).

### 3. La clé Brevo (e-mails)

Dans Brevo (le compte qui envoie déjà les e-mails du site) : **SMTP & API → Clés API → Générer une nouvelle clé** (« instagram »). Les e-mails partent de bonjour@artistesduciel.fr.

### 4. Les secrets GitHub

Dans le dépôt sur GitHub : **Settings → Secrets and variables → Actions → New repository secret**, un par un :

| Nom | Valeur |
|---|---|
| `INSTAGRAM_TOKEN` | le jeton de l’étape 1 |
| `ANTHROPIC_API_KEY` | la clé de l’étape 2 |
| `BREVO_API_KEY` | la clé de l’étape 3 |
| `COURRIEL` | l’adresse qui reçoit les aperçus et les commentaires à voir (plusieurs : séparées par des virgules) |
| `CLE_CHIFFREMENT` | déjà mise par Claude (elle chiffre le jeton renouvelé) |

Ou depuis le Terminal : `gh secret set INSTAGRAM_TOKEN` (puis collez la valeur).

### 5. Premier essai

Dans l’onglet **Actions** du dépôt :

1. **Renouveler le jeton Instagram → Run workflow** : doit finir en vert avec « Jeton valable pour @artistesduciel » (le premier jour, le journal dit que le renouvellement n’est possible qu’après 24 heures : c’est normal, il se fera tout seul lundi).
2. **Planifier la semaine → Run workflow** : vous recevez l’e-mail de la semaine.
3. Si l’aperçu vous plaît, il n’y a plus rien à faire : la première publication part au prochain créneau.

---

## Le tableau de bord : Administration → Instagram (sur le site)

Sur artistesduciel.fr, en super admin, l’onglet **Instagram** de l’Administration montre tout d’un coup :
- **À faire maintenant** : commentaires et messages privés sans réponse, publication du jour, et ce qui attend sur le site (messages à l’équipe, candidatures, ateliers qui ne répondent pas à leurs acheteurs) ;
- chaque commentaire et message privé en attente, avec une case pour répondre et **« Proposer toutes les réponses »** (Claude écrit, vous relisez, un clic envoie) ;
- **« Ai-je bien répondu à tout le monde ? »** : Claude relit vos réponses et donne une liste de contrôle ;
- les chiffres de chaque publication (portée, vues, partages, enregistrements, engagement) et **« Conseils et accroches »** ;
- la semaine prévue ici, avec un lien pour modifier chaque jour.

## Au quotidien

- **Rien à faire.** Le dimanche, l’e-mail de la semaine arrive ; s’il vous va, laissez faire.
- **Changer ou annuler un jour** : demandez-le à Claude Code (« annule le post de mardi », « refais mercredi sur les bijoux »), ou ouvrez `plans/AAAA-MM-JJ.json` sur GitHub et mettez `"annule": true`.
- **Tout arrêter** : dans `config.json`, `"pause": true`.
- **Publier tout de suite** : Actions → **Publier** → Run workflow (choisir `soir` ou `matin`).
- **Refaire la semaine** : Actions → **Planifier la semaine** → cocher « Refaire aussi les jours déjà prévus ».
- **Voir à quoi ressemblera un jour, sans rien publier** : Actions → **Essai du rendu (sans publier)** → Run workflow avec une date ; les images et la vidéo se téléchargent en bas de la page de l’essai (« Artifacts »).
- **Voir un jour sur votre Mac avant qu’il parte** : `npm run apercu -- 2026-12-08` (les images arrivent dans `apercu/`). Avec `--zones`, les boutons d’Instagram sont dessinés en rose par-dessus.

## Réglages (`config.json`)

| Réglage | Effet |
|---|---|
| `pause` | `true` : plus rien n’est publié |
| `semaine` | format et thème de chaque jour |
| `storyDuMatin`, `storyApresPublication` | les deux stories du jour |
| `commentaires.repondre` | `false` : aucune réponse automatique, tout vous est envoyé |
| `commentaires.masquerLeSpam` | masque le spam évident (réversible dans Instagram) |
| `musiqueDesReels` | musique de fond des Reels |
| `ateliersExclus` | ateliers jamais montrés (visuels faits par IA) |
| `ateliersJamaisALaUne`, `ateliersJamaisEnCouverture` | limites par atelier |
| `creationsExclues` | identifiants de créations à ne jamais montrer |
| `joursSansRepeter` | délai avant de remontrer une même création |

## Coûts

GitHub (dépôt public, Actions et Pages) : gratuit. Instagram : gratuit. Brevo : gratuit jusqu’à 300 e-mails par jour. Claude : 5 à 10 € par mois.

## Confidentialité

Le dépôt est **public** (c’est ce qui rend GitHub Actions et Pages gratuits, et Instagram va chercher les images sur Pages). Il ne contient **aucun secret** : les clés sont des secrets GitHub, le jeton renouvelé est chiffré (`etat/jeton.chiffre`). Des commentaires, seul l’identifiant est gardé (`etat/commentaires.json`), jamais le nom ni le texte. Les e-mails, eux, contiennent les commentaires à voir : ils ne vont qu’à `COURRIEL`.

## Pour Claude Code (sessions suivantes)

- Code : `src/plan.mjs` (planning, Claude + règles), `src/rendu/` (gabarits HTML rendus par Chrome, Reels image par image puis ffmpeg), `src/publier.mjs` (rendu → GitHub Pages → API Instagram), `src/commentaires.mjs`, `src/instagram.mjs` (graph.instagram.com), `src/jeton.mjs`.
- Ton et règles de la marque : `src/regles.md`. Versets : `src/versets.json` (Louis Segond 1910 uniquement, recopiés mot pour mot).
- Chaque jour planifié est un fichier `plans/AAAA-MM-JJ.json` modifiable à la main ; ce qui est publié est noté dans `etat/historique.json`.
- Tester sans publier : `node src/plan.mjs --jours AAAA-MM-JJ --sans-ia`, puis `npm run apercu -- AAAA-MM-JJ --zones`. `node src/commentaires.mjs --essai` montre les décisions sans répondre.
