# Optimisation web avec PixelFlow Headless

**LOOK** — Photographie côtière, papier sable #F8F3E8, encre pétrole #103E42 et orange pâle. Les titres utilisent Geist et les paramètres Geist Mono. La cabane reste visible quand l’image change d’échelle. Le plan final passe des grandes masses colorées du ThumbHash au détail des rochers du WebP.

## Exécuter la recette

Depuis la racine du dépôt, compiler le service puis démarrer le dossier surveillé.

```sh
corepack pnpm build:headless
cd brag-output-2026-12-01-135245/demo
node ../../dist-headless/headless.js watch --config pixelflow.yaml
```

Dans un autre terminal ouvert dans le même dossier demo, déposer la source avec une publication par renommage.

```sh
cp crique.jpg work/input/crique.jpg.part
mv work/input/crique.jpg.part work/input/crique.jpg
```

Le lot apparaît sous work/output. Le dossier composition/assets/web conserve les trois WebP, le fichier crique.webp.srcset et le manifeste de l’exécution filmée.

## Intégration dans la page

Ouvrir demo/index.html dans un navigateur. La page affiche le nom du fichier chargé. Ses candidats srcset reprennent le fichier texte produit par PixelFlow, avec les chemins relatifs nécessaires pour chaque URL. L’attribut sizes correspond à la largeur CSS réelle de la photo, soit la largeur disponible plafonnée à 1 280 px.

| Largeur de la vue | Densité | Fichier observé dans Chromium, cache neuf |
| ----------------- | ------- | ----------------------------------------- |
| 360 px            | 1×      | crique@360w.webp                          |
| 360 px            | 2×      | crique@768w.webp                          |
| 768 px            | 1×      | crique@768w.webp                          |
| 1 280 px          | 1×      | crique@1280w.webp                         |

Les WebP pèsent respectivement 23 590, 97 432 et 251 526 octets. La recette utilise une qualité WebP de 82. Les poids sont propres à cette photo.

Chaque entrée image du manifeste contient preview.value en Base64. Pour intégrer le décodage dans une page, récupérer cette valeur depuis l’entrée puis la passer au décodeur.

```js
import { thumbHashToDataURL } from "thumbhash";

const bytes = Uint8Array.from(atob(preview.value), (character) => character.charCodeAt(0));
const placeholder = thumbHashToDataURL(bytes);
figure.style.backgroundImage = `url("${placeholder}")`;
```

Dans cette démonstration autonome, le décodage a lieu à la génération de la page. L’aperçu est incorporé au HTML en fond du cadre. La photo devient visible à son événement load. Les 21 octets indiqués sont ceux du hash binaire, avant Base64 et décodage. La transition du film est ralentie pour l’explication et ne mesure aucune latence réseau.

## Source photographique

Le fichier demo/crique.jpg provient de l’outil intégré ImageGen. Son prompt était :

> Generate one wide 3:2 landscape editorial travel photograph for a premium coastal field journal, suitable as a responsive web hero. A tiny solitary warm vermilion red boathouse with a pale roof perched on a rocky golden ochre promontory at the right side, looking out over a large luminous turquoise Mediterranean cove. Some foreground textured shrubs and sculptural limestone on the right, deep blue-green sea across the lower left, pastel apricot sky across the upper third, a subtle distant headland on the horizon. Late afternoon directional sunlight with gentle film grain, clean contemporary color photography, clear broad color shapes that still read when blurred and intricate natural detail when sharp. Elevated viewpoint from the coast, tangible scale, realistic geology. No people, no graphics, no letters, no watermark, no frame.
