# Vues Edge.js et Feature-Sliced Design

- Statut : accepted
- Date : 2026-11-30
- Périmètre : organisation du frontend et rendu serveur de la variante avec interface

### Décision

Edge.js 6.5.1 rend les pages et les fragments demandés par HTMX. Les vues
`.edge` contiennent le HTML et les conditions d’affichage. Le TypeScript
prépare les données typées, les libellés, les formats et les URLs. Les
interpolations dynamiques utilisent l’échappement HTML d’Edge. Le layout
insère le HTML déjà rendu de ses slots.

Le frontend suit Feature-Sliced Design sous `src/ui/`. La couche `app/`
assemble Edge, les assets et les points d’entrée de rendu. La slice
`pages/job-dashboard/` expose son rendu par `index.ts` et garde son modèle,
ses fragments, ses styles et son script. Les composants génériques
`layout.edge` et `status-badge.edge` sont dans le segment `shared/ui/`.

Une couche consomme les points d’entrée des couches inférieures. Une slice
reste indépendante des autres slices de sa couche. Le code spécifique à
une page reste dans sa slice. Une interaction réutilisée peut rejoindre
`features/`, un bloc autonome réutilisé `widgets/`, et une représentation
métier commune `entities/`.

### Conséquences

`build:ui` copie les vues Edge, compile les classes utilisées dans les
vues et assemble le runtime serveur Edge avec Vite. Le build headless
compile son propre point d’entrée et conserve les contrats JSON. Les
routes HTML réutilisent l’authentification et les lectures du serveur HTTP.
En développement, Edge lit les vues sous `src/ui/`. Après un changement de
classes Tailwind, `build:ui:assets` régénère le CSS.

[Documentation Feature-Sliced Design](https://feature-sliced.design/docs/get-started/overview)
· [Documentation Edge.js](https://edgejs.dev/docs/getting_started)
