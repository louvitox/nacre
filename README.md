# Nacre

Bloqueur de publicités, de traqueurs et de sites dangereux pour les navigateurs Chromium (Manifest V3). Gratuit, sans compte, sans collecte. Tout se passe sur l'appareil.

## Installer

1. Ouvrir `chrome://extensions` (ou `edge://extensions`).
2. Activer le **mode développeur**.
3. Cliquer sur **Charger l'extension non empaquetée** et choisir le dossier `dist`. S'il est absent, le fabriquer avec `npm run build`.
4. Épingler Nacre dans la barre d'outils. Raccourci : `Alt+Maj+N`.

Le dossier `dist` doit rester en place : le navigateur le lit à chaque démarrage. Les pages déjà ouvertes doivent être rechargées. Désactiver tout autre bloqueur, sinon les deux se gênent.

Chrome 128 ou plus récent est requis. Testé avec Chrome 159 et Edge 159 sous Windows.

## Modules

Chacun se coupe séparément dans Réglages › Protection.

| Module | Ce qu'il fait |
|---|---|
| Publicités | Bloque les requêtes, masque les encarts, neutralise les scripts publicitaires, y compris dans le lecteur YouTube |
| Traqueurs | Bloque la mesure d'audience et le pistage |
| Vie privée | Nettoie les liens (`utm_*`, `fbclid`…), envoie le signal GPC ; protection WebRTC en option |
| Pop-ups | Ferme les fenêtres publicitaires ouvertes par un clic détourné |
| Sites dangereux | Affiche un avertissement avant une page signalée ; repère localement les adresses imitées |
| Cookies | Refuse à votre place quand la bannière le permet, sinon la masque |
| Nuisances | Masque les fenêtres d'inscription, demandes de notification et autres incitations |

Trois niveaux : **essentiel**, **équilibré** (par défaut), **strict**. Le niveau strict bloque davantage et peut gêner certains sites.

### Fonctions en plus

Coupées par défaut. Elles s'activent dans la fenêtre de Nacre ou dans Réglages › Protection. Changer de niveau ne les modifie pas.

**Sauter les sponsors sur YouTube.** Passe les annonces lues par les créateurs, avec un bouton pour revenir. Les horaires viennent des contributeurs de SponsorBlock : une vidéo récente ou peu vue peut ne pas en avoir. Ce qui est envoyé est décrit dans `PRIVACY.md`.

**Mode invisible.** Pour les sites qui refusent l'entrée aux bloqueurs. Les publicités restent bloquées, mais la page reçoit les réponses qu'elle attend : fausses publicités mesurées comme visibles, scripts de régie « chargés », requêtes d'essai réussies. Si un mur s'affiche malgré tout, il est retiré. Se coupe pour un seul site avec « Un problème sur ce site ? » › Scripts correctifs. Sans effet sur YouTube, qui a son propre dispositif.

## Langues

Français, anglais, allemand, espagnol, italien. À l'installation, Nacre suit la langue du navigateur, ou l'anglais si elle n'est pas disponible. Réglages › **Langue / Language** permet d'en choisir une autre : le changement est immédiat, touche toutes les fenêtres ouvertes de Nacre et reste après un redémarrage.

Seuls le nom et la description affichés par Chrome dans `chrome://extensions` suivent toujours la langue du navigateur.

## Si un site fonctionne mal

Dans la fenêtre de Nacre, par ordre de préférence :

1. **Un problème sur ce site ?** : couper seulement le masquage, les scripts, les cookies ou les pop-ups, réafficher ce que vous avez masqué, remettre le site à zéro ou copier un rapport.
2. **Pubs permises** : les traqueurs restent bloqués.
3. **Coupé** : seuls les sites dangereux restent bloqués.

Réglages › Avancé › **Diagnostic** compare l'état réel du navigateur aux réglages et envoie une requête d'essai.

## Limites

Aucun bloqueur n'arrête tout.

- **Publicité servie par le site lui-même** : si elle est dans le même flux que le contenu, elle peut passer.
- **YouTube, Twitch et autres plateformes vidéo** changent souvent de méthode. Le blocage tient jusqu'au prochain changement, puis dépend des listes et d'une nouvelle version.
- **Garde-fou YouTube** : si la lecture est refusée, ou reste figée 14 secondes, Nacre y autorise les publicités pendant 24 heures, recharge la page une fois et l'indique dans sa fenêtre. Une connexion très lente peut le déclencher.
- **Manifest V3** interdit de modifier une réponse réseau et de lire les alias DNS (CNAME). Les filtres uBlock Origin qui en dépendent sont ignorés ; `filters/report.json` les compte, liste par liste.
- **Scriptlets reçus par mise à jour** : ils s'exécutent très tôt, sans garantie de passer avant le premier script de la page. Ceux du paquet l'ont.
- **Mode invisible** : aucun bloqueur n'est indétectable partout. Un site peut vérifier côté serveur que ses publicités ont été vues, réserver le contenu aux abonnés, ou inventer un nouveau test. Le mode modifie des fonctions de la page : le couper si un site se comporte mal.
- **Page d'avertissement** : son adresse est fixe, car Chrome refuse d'y diriger une page dangereuse autrement. Une version publiée en boutique aurait un identifiant connu, qu'un site pourrait chercher ; une version installée depuis un dossier a un identifiant propre à l'appareil.
- **Sites dangereux** : seules les menaces déjà signalées sont connues.
- **Temps gagné** : c'est une estimation, et l'interface montre son calcul. Les compteurs, eux, viennent des requêtes réellement refusées par le navigateur.

## Développer

Node 22.5 ou plus récent. Aucune dépendance à installer.

```
npm run build          compile src/ et les listes en cache vers dist/
npm run build:fresh    télécharge d'abord les listes
npm run release        produit aussi release/nacre-<version>.zip
npm run source         prépare github/, le code à mettre en ligne
```

### Tester

```
npm test               compilateur, réglages, textes
npm run test:browser   blocage réel dans Chrome, réseau simulé en local
npm run test:language  langues, changement immédiat, redémarrage de Chrome
npm run test:youtube   parcours réel sur YouTube (captures dans youtube/)
npm run test:popup     chaque commande de la fenêtre, par de vrais clics
npm run test:stealth   mode invisible face à 8 méthodes de détection simulées
npm run test:detectors mode invisible face à de vrais détecteurs (captures dans detecteurs/)
npm run test:sponsors  saut des sponsors sur le vrai YouTube (captures dans sponsors/)
npm run test:update    mise à jour d'une vraie liste, refus d'une liste anormale
npm run test:sites     vrais sites, avec et sans Nacre (captures dans sites/)
npm run bench          coût des réglages, mémoire, réveil, surcoût par page
```

Les tests utilisent un profil Chrome jetable ; le vôtre n'est jamais ouvert. Si Chrome est ailleurs, définir `CHROME_PATH`. La même variable sert à tester Edge : lui donner le chemin de `msedge.exe`. Pour fabriquer et tester sans toucher à l'extension installée, définir `NACRE_DIST` vers un autre dossier.

### Ajouter une langue

1. Copier `src/locales/en.js` vers `src/locales/<code>.js` et traduire.
2. Ajouter le code et son nom dans `src/core/i18n.js`.

La fabrication s'arrête si un texte manque ou si une variable (`$1`) a disparu.

### Corriger un site cassé par une liste

`src/core/compat.js` contient les requêtes qu'aucune liste ne peut bloquer (`VITAL`) et les scriptlets écartés sur un site (`SKIP`). Il s'applique aussi aux listes reçues par mise à jour.

### Mettre à jour

**Les listes** se mettent à jour seules, une fois par jour, ou par Réglages › Listes de filtres › Mettre à jour. Protections :

- HTTPS et hôtes autorisés seulement (`ALLOWED_HOSTS` dans `src/core/catalog.js`), redirections comprises ;
- refus d'une liste tronquée, vidée ou anormalement gonflée ; la version précédente reste active ;
- une liste choisit parmi des actions prévues, elle ne peut jamais apporter de code ;
- les actions les plus puissantes ne sont acceptées que depuis le paquet.

Les éditeurs ne signent pas leurs listes. La vérification porte donc sur la source et la vraisemblance, pas sur une signature.

**L'extension** :

1. changer `version` dans `package.json` ;
2. `npm run build:fresh`, puis tous les tests ;
3. `npm run release` ;
4. installation locale : cliquer sur ⟳ dans `chrome://extensions` ; boutique : envoyer l'archive.

Une nouvelle version au moins mensuelle est conseillée : elle remet les scriptlets à jour dans le paquet.

## Architecture

```
src/locales/      un fichier de textes par langue
src/core/         listes, réglages, langues, compatibilité, compilateur de filtres (Node et navigateur)
src/background/   service worker : moteur, compteurs, mises à jour, pop-ups
src/content/      masquage, refus des cookies, sélecteur d'éléments
src/page/         scriptlets exécutés dans la page
src/resources/    remplaçants neutres de scripts publicitaires
src/ui/           fenêtre, réglages, page d'avertissement
tools/            fabrication, pilote Chrome, icônes, archive
```

Le blocage est fait par le navigateur (`declarativeNetRequest`), même quand le service worker dort. À chaque mise à jour, seul l'écart avec les règles du paquet est ajouté.

**Firefox** : le noyau et l'interface sont réutilisables. Il reste à adapter le manifeste (`background`, `browser_specific_settings`) et à vérifier les quotas de règles. Ce portage n'est pas fait.
