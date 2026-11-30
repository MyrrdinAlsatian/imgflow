# Composants HTML avec htmx et Tailwind CSS

- Statut : superseded par [0041](0041-edge-fsd.md)
- Date : 2026-11-30
- Périmètre : socle de composants de la variante avec interface

## Contexte

Les maquettes fournissent des fragments HTML et le système de design décrit les
couleurs, la typographie et les formes. Le tableau de bord existant utilise son
propre HTML et reste fonctionnel indépendamment de ce nouveau socle.

## Décision

Les composants sont des fonctions TypeScript pures qui produisent du HTML côté
serveur. Leurs libellés sont échappés et les fragments composables proviennent
des fonctions du module. Les liens et requêtes htmx acceptent uniquement des
chemins de même origine ; les cibles htmx sont des identifiants simples.
Les liens de navigation restent utilisables sans htmx.

Tailwind CSS compile les classes utilisées par ces composants et les jetons
clairs et sombres du système de design. Le build de l'interface copie également
htmx 4.0.2 depuis la dépendance locale : aucune ressource réseau n'est requise
à l'exécution. Cette version est publiée sous le tag npm `next`.

## Conséquences

Les fichiers produits sous `dist/ui/` sont prêts à être servis par une future
interface ; aucun nouvel écran ni route HTTP n'est créé ici. Les consommateurs
doivent servir ces fichiers depuis la même origine, respecter leur politique
de sécurité de contenu et fournir les polices Outfit et Geist ou accepter les
polices de repli. La compilation headless reste indépendante de ce socle.

Une réponse htmx doit être un fragment HTML échappé, pas une réponse JSON de
l'API existante. Avant d'utiliser une action POST, son intégration doit gérer
l'authentification, la protection contre les requêtes intersites et les erreurs
HTTP. Pour une navigation htmx, la cible doit englober la navigation et son
contenu, et la réponse doit les restituer ensemble avec le lien courant à jour.
Les composants ne créent ni endpoint ni autorisation implicite.

## Utilisation

Le module `src/ui/components.ts` exporte `badge`, `button`, `card`, `tabs`,
`jobRow`, `kanbanCard`, `imagePreview` et `text`. Par exemple, une carte peut
combiner du texte échappé et un badge :

```typescript
const content = card({
  title: "Job",
  content: [text(fileName), badge("running", "Running")],
});
```

Le build produit `components.js`, `components.css` et `htmx.min.js` dans
`dist/ui/`. La feuille inclut le preflight Tailwind et ne génère que les
classes détectées dans le module de composants ; une interface qui emploie
d'autres classes doit ajouter ses propres sources à son build CSS.
