# Interface de supervision avec HTMX et Tailwind CSS

- Statut : accepted
- Date : 2026-11-30
- Périmètre : interface officielle de supervision et build avec interface

L’[ADR 0041](0041-edge-and-feature-sliced-design.md) précise l’organisation du
frontend et déplace les vues et la feuille de style dans la slice du tableau
de bord.

### Contexte

Le tableau de bord de l’[ADR 0038](0038-job-monitor.md) fabrique son HTML dans
le navigateur à partir de réponses JSON. Les maquettes PixelFlow offrent des
composants qui seront plus simples à réutiliser avec des vues HTML rendues
sur le serveur et des styles compilés en commun.

### Décision

Épingler `htmx.org` en version 4.0.2, `tailwindcss` et
`@tailwindcss/cli` en version 4.3.5. Le build avec interface compile les
classes Tailwind utilisées par les vues et sert le CSS et les scripts
depuis PixelFlow. Toutes les requêtes du tableau de bord sont de même origine
et l’interface fonctionne sans CDN.

Les routes `/dashboard/jobs`, `/dashboard/jobs/{id}/details` et
`/dashboard/metrics` rendent les fragments HTML sur le serveur. Elles
réutilisent les lectures, la pagination et l’authentification de l’API JSON.
HTMX applique les réponses dans la page. Le script local gère le jeton en
mémoire, les relances JSON et le téléchargement authentifié.

### Conséquences

Les dépendances front-end sont utilisées à la compilation. Le build
headless contient uniquement le moteur, la CLI et l’API JSON. Le choix
d’HTMX pour la supervision laisse à l’éditeur de graphe la possibilité
d’utiliser du JavaScript dédié pour ses interactions locales.

Les tokens de style du tableau de bord précédent sont conservés dans
`src/ui/dashboard.css`. Le serveur échappe les données injectées dans les
fragments HTML et la politique de sécurité de contenu limite scripts,
styles et requêtes à l’origine du service.
