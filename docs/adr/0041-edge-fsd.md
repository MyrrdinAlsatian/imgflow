# Templates Edge et organisation Feature-Sliced Design

- Statut : accepted
- Date : 2026-11-30
- Périmètre : composants de la variante avec interface
- Remplace : [0040](0040-htmx-components.md)
- Complétée par : [0042](0042-vues-supervision.md)

## Contexte

Le socle de composants htmx et Tailwind a été préparé sans modifier le tableau
de bord existant. Les chaînes HTML et les composants métier étaient regroupés
dans un même module. Edge permet de séparer le balisage de la préparation typée
des données, tandis que Feature-Sliced Design organise l'interface par usage.

## Décision

Les templates `.edge` et leurs fonctions de rendu TypeScript sont voisins :

- `src/ui/shared/ui/` contient les composants indépendants du métier, notamment
  les badges, boutons, cartes, liens de navigation et aperçus d'image.
- `src/ui/shared/lib/` contient le rendu Edge et les validations communes.
- `src/ui/entities/job/` contient les représentations de jobs et leur API publique.

Les slices métier dépendent de `shared`, jamais l'inverse. Les couches FSD
`features`, `widgets`, `pages` et `app` ne sont ajoutées que lorsqu'une
fonctionnalité concrète les justifie. Le domaine, les cas d'utilisation et
l'infrastructure restent hors de cette organisation d'interface.

Les composants effectuent un rendu synchrone pour préserver leur contrat
existant. Les templates sont chargés depuis le disque et compilés en cache ;
en développement, une modification de template nécessite un redémarrage du
processus. Edge échappe les expressions ordinaires. Les sorties HTML brutes
des templates sont réservées aux fragments produits par les composants et
aux chaînes préalablement échappées ; les templates eux-mêmes sont du code
de confiance, jamais des données fournies par les utilisateurs.

La validation des chemins de même origine, des cibles htmx et des progressions
reste en TypeScript. Les liens fonctionnent sans htmx. Les réponses aux
requêtes htmx doivent être des fragments HTML, et les actions POST exigent
authentification, protection contre les requêtes intersites et gestion des
erreurs. La cible d'une navigation htmx englobe la navigation et son contenu,
qui sont rendus ensemble avec le lien courant à jour.

## Conséquences

Le build compile le TypeScript, analyse les templates et modules avec Tailwind,
et copie les templates Edge ainsi que htmx sous `dist/ui/`. Les chemins de
templates sont relatifs au module de rendu, en développement comme après
compilation. Aucun accès réseau n'est nécessaire à l'exécution. La feuille
inclut le preflight Tailwind ; une interface avec d'autres classes doit ajouter
ses propres sources au build CSS.

Les nouveaux composants sont importables par la variante avec interface, mais
aucune route ne sert encore leurs ressources et le tableau de bord existant
n'est pas modifié. Les fichiers d'interface restent absents de la compilation
headless. Les templates et le moteur Edge doivent être présents dans les
livrables avec interface ; les polices Outfit et Geist nécessitent une
distribution locale ou utilisent les polices de repli.

## Utilisation

```typescript
import { badge, card, text } from "./shared/ui/index.ts";
import { jobRow } from "./entities/job/index.ts";

const summary = card({
  title: "Job",
  content: [text(fileName), badge("running", "Running")],
});
```
