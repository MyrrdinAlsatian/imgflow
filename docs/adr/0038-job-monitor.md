# Supervision HTTP des jobs

- Statut : accepted
- Date : 2026-11-30
- Périmètre : INF-02, consultation et relance des jobs persistés

L’[ADR 0040](0040-htmx-tailwind-dashboard.md) remplace la décision de livrer le
tableau de bord sous forme de document autonome sans dépendance front-end.

### Contexte

Le service possède déjà un journal SQLite des jobs, des tentatives et des
événements de nœuds, ainsi qu’une API HTTP de suivi pour un identifiant connu.
L’opérateur doit filtrer les jobs, retrouver l’étape en échec et suivre une
relance sans exposer les chemins locaux ou ajouter un second stockage.

### Décision

Ajouter une interface de supervision intégrée au serveur HTTP existant. La
page `/` et son alias `/dashboard` servent un document autonome, sans dépendance
front-end ni ressource distante. Sa présentation suit le
[système de design](../../DESIGN_SYSTEM.md) et la
[maquette de supervision](../maquette/pixelflow_suivi_du_pipeline_aper_u_1/code.html).

Les routes authentifiées lisent les jobs dans le journal SQLite :

- `GET /jobs` filtre par pipeline et statut, puis pagine les résultats.
- `GET /jobs/metrics` expose les compteurs et durées dérivés des tentatives
  publiées.
- `GET /jobs/{id}` conserve la réponse légère utilisée pour le polling.
- `GET /jobs/{id}/details` expose l’historique des tentatives, les événements
  de nœuds et les relations entre relances, sans retourner les chemins ni les
  textes d’erreur internes.
- `POST /jobs/{id}/retry` accepte uniquement un objet JSON vide et relance un
  job en échec avec le cas d’utilisation d’administration existant.

La page ne contient aucune donnée de job et reste accessible sans jeton. Toute
lecture de données et toute relance réutilisent l’authentification Bearer
existante hors boucle locale. Le jeton saisi dans le navigateur reste en
mémoire. La page actualise les jobs toutes les cinq secondes et les métriques
toutes les trente secondes.

### Alternatives écartées

- **Dépendance de composants ou CDN** : elle ajouterait une étape de build ou
  une dépendance réseau, incompatible avec les essais hors ligne et le serveur
  Node déjà présent.
- **Serveur de supervision séparé** : il dupliquerait l’authentification et
  l’accès au journal pour une interface qui ne consomme que les jobs locaux.
- **Exposer le diagnostic brut** : les erreurs peuvent contenir des chemins
  internes. L’interface montre l’état, l’opération et le nœud; les détails
  restent dans les journaux.

### Conséquences

Les jobs du moteur graphe affichent les nœuds persistés et leur durée. Le
moteur linéaire n’enregistre pas ces événements; l’interface l’indique sans
inventer de progression. Une relance affiche un nouvel identifiant lié au job
source. Le bouton de relance n’est disponible que pour un job en échec; une
requête répétée renvoie le même job de relance au lieu d’en créer un autre.

Les filtres portent sur les jobs et pipelines configurés, pas sur les lots
multipart. Les jobs historiques dont le pipeline n’est plus configuré restent
consultables, mais leurs sorties locales ne sont plus proposées par l’interface.

### Vérification et retour arrière

Les tests HTTP couvrent la page, les filtres, les métriques, l’historique
persisté, les relances et l’authentification. Aucun réseau externe n’est
nécessaire. Pour revenir à l’API de suivi seule, retirer les routes de
supervision et la page; les tables SQLite restent inchangées.
