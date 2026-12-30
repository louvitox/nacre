# Confidentialité

Nacre n'envoie aucune donnée à son auteur : il n'y a ni serveur, ni compte, ni mesure d'usage.

**Connexions sortantes par défaut** : une seule sorte, le téléchargement des listes de filtres auprès de leurs éditeurs, une fois par jour, sans cookie ni page d'origine. Comme tout serveur web, ces éditeurs voient l'adresse IP. La mise à jour automatique peut être coupée.

**Saut des sponsors YouTube (coupé par défaut)** : si vous l'activez, après un écran qui explique ce qui est envoyé et demande votre accord, Nacre demande à [SponsorBlock](https://sponsor.ajay.app) les horaires des sponsors de chaque vidéo ouverte. Il n'envoie ni l'adresse ni l'identifiant de la vidéo, seulement les 4 premiers caractères de son empreinte SHA-256, partagés par un très grand nombre de vidéos, sans cookie ni page d'origine. SponsorBlock voit tout de même votre adresse IP et l'heure, et pourrait deviner une vidéo parmi celles qu'il connaît sous ces 4 caractères. Les réponses restent en mémoire, jamais sur le disque.

**Mode invisible (coupé par défaut)** : aucune connexion de plus vers une régie. Sur les sites qui utilisent le détecteur Adblock Analytics, son script est autorisé, sauf si une autre liste le bloque.

**Enregistré sur l'appareil** : réglages, langue choisie, exceptions par site, filtres personnels, nombre de blocages par jour (400 jours au plus) et domaines les plus bloqués (300 au plus, hors navigation privée). Les sites visités ne sont pas enregistrés dans les statistiques. Le détail par page reste en mémoire et disparaît à la fermeture du navigateur. Les statistiques peuvent être coupées ou effacées.

## Permissions

| Permission | Raison |
|---|---|
| Accès à tous les sites | Une publicité peut apparaître partout ; sans cet accès, rien n'est masqué ni bloqué correctement |
| `declarativeNetRequest` | Bloquer les requêtes |
| `webRequest` | Compter les requêtes réellement refusées. Lecture seule en Manifest V3 |
| `webNavigation` | Suivre la page courante et fermer les pop-ups |
| `scripting` | Masquer les encarts et appliquer les correctifs |
| `storage` | Conserver les réglages |
| `alarms` | Mises à jour quotidiennes, fin des pauses |
| `notifications` (facultative) | Demandée seulement si vous activez les alertes |
| `privacy` (facultative) | Demandée seulement si vous activez la protection WebRTC |
