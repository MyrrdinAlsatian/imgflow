# Le guide très simple des étapes

Une pipeline PixelFlow ressemble à une petite file de machines :

```text
photo d'origine
    -> remettre la photo à l'endroit
    -> choisir ce que l'on garde
    -> décorer
    -> choisir la taille
    -> fabriquer les fichiers
```

La photo passe dans les machines de haut en bas. L'ordre écrit dans le YAML est
donc l'ordre réellement utilisé. Il ne faut pas mettre toutes les machines dans
chaque recette : on choisit seulement celles dont on a besoin.

## La règle la plus importante

Une recette suit presque toujours cet ordre :

1. `normalize` remet la photo à l'endroit. Si cette étape existe, elle est
   obligatoirement la première.
2. Les étapes d'intelligence trouvent le sujet ou le visage.
3. Les étapes de cadrage choisissent la partie de l'image à garder.
4. Les étapes de décoration ajoutent une ombre, un fond ou une zone de texte.
5. `resize` donne une taille commune si toutes les sorties en ont besoin.
6. Le copyright et le filigrane signent l'image.
7. `export` fabrique les fichiers. Cette étape est obligatoirement la dernière
   et il ne peut y en avoir qu'une.

Voici l'ordre de départ conseillé pour une recette complète :

```yaml
steps:
  - type: normalize
  - type: remove-background
    model: ben2
  - type: auto-crop
  - type: color-correction
    brightness: 1
    contrast: 1
    saturation: 1
  - type: drop-shadow
  - type: reserve-text-area
  - type: compose-background
    background: { type: color, color: "#F4F1EB" }
  - type: resize
    width: 1200
    height: 1500
    fit: inside
  - type: copyright
    text: "© 2026 Ma boutique"
  - type: watermark
    image: ./logo.png
  - type: export
    variants:
      - { format: webp, name: image }
```

Cet exemple montre le rangement, pas une obligation d'utiliser toutes les
étapes. Une galerie ordinaire n'a généralement besoin que de `normalize`,
`resize` et `export`.

## Les machines disponibles

| Étape                | Explication très simple                                 | Place conseillée                                                                      |
| -------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `normalize`          | Tourne la photo dans le bon sens grâce à son EXIF.      | Toujours en premier.                                                                  |
| `remove-background`  | Demande à BEN2 d'enlever le fond.                       | Après `normalize`, avant le cadrage et les ombres.                                    |
| `auto-crop`          | Trouve le sujet et construit un cadre autour de lui.    | Après le détourage si le fond doit être enlevé.                                       |
| `trim`               | Coupe les bords transparents avec une petite marge.     | Après le détourage; utile pour un logo ou un objet transparent.                       |
| `face-crop`          | Trouve un visage et cadre autour de lui.                | Après `normalize`; remplace souvent `auto-crop`, au lieu de s'y ajouter.              |
| `color-correction`   | Change lumière, contraste et couleurs.                  | Avant le fond pour corriger le sujet seul; après le fond pour corriger toute l'image. |
| `drop-shadow`        | Dessine une ombre derrière les pixels visibles.         | Après le détourage et le cadrage, avant le fond.                                      |
| `reserve-text-area`  | Agrandit le cadre et garde une zone vide pour du texte. | Après le détourage ou l'ombre, avant le fond.                                         |
| `compose-background` | Pose une couleur ou une image derrière le sujet.        | Après l'ombre et la zone de texte.                                                    |
| `resize`             | Réduit ou ajuste le cadre commun.                       | Après le cadrage et la composition.                                                   |
| `copyright`          | Écrit un droit d'auteur dans les métadonnées XMP.       | Avant `export`; habituellement près de la fin.                                        |
| `watermark`          | Colle un logo visible sur les pixels.                   | Après les cadrages et le `resize` commun.                                             |
| `lqip`               | Crée un aperçu WebP pour le chargement.                 | Après les transformations à refléter dans l’aperçu.                                   |
| `export`             | Fabrique WebP, AVIF, PNG ou JPEG.                       | Toujours et uniquement en dernier.                                                    |

Deux choix demandent un peu de réflexion :

- `face-crop` sert aux portraits; `auto-crop` sert plutôt à un objet ou un
  sujet détouré. Les enchaîner recadre deux fois et peut couper trop fort.
- `trim` serre le cadre autour de la transparence. `auto-crop` sait en plus
  viser un ratio comme `1:1` ou `4:5`, choisir l'alignement et détecter un sujet
  sur fond blanc.

## Les outils cachés dans `export`

Les éléments suivants ne sont pas des étapes supplémentaires. Ce sont des
consignes données à la dernière machine :

| Option                     | Ce qu'elle fait                                                 |
| -------------------------- | --------------------------------------------------------------- |
| `variants`                 | Donne les formats et les noms à fabriquer.                      |
| `resize` dans une variante | Donne une taille à une seule sortie.                            |
| `widths`                   | Fabrique plusieurs largeurs responsive et un fichier `.srcset`. |
| `effects`                  | Ajoute du flou, puis de la pixellisation, à une variante.       |
| `budget`                   | Cherche une qualité WebP qui respecte un poids maximal.         |
| `metadata`                 | Conserve le copyright généré ou retire toute métadonnée.        |
| `manifest: true`           | Fabrique l'inventaire `manifest.json`.                          |
| `preview: thumbhash`       | Ajoute un petit aperçu flou dans le manifeste.                  |
| `palette`                  | Ajoute les couleurs dominantes dans le manifeste.               |

Un `resize` placé avant `export` touche toutes les variantes. Un `resize`
placé dans une variante ne touche que cette variante. C'est la différence
entre « tout le monde met le même manteau » et « chacun choisit son manteau ».

## LQIP pour afficher un aperçu pendant le chargement

L’étape `lqip` produit un fichier `lqip.webp` (Low Quality Image Placeholder).
Le navigateur peut l’utiliser comme image de fond pendant le téléchargement de
l’image principale. Place l’étape après le cadrage et le filigrane si l’aperçu
doit reprendre ces transformations. Les étapes suivantes reçoivent l’image
courante à sa taille de travail.

```yaml
steps:
  - type: normalize
  - type: lqip
    width: 24
    height: 24
    quality: 35
  - type: export
    manifest: true
    variants:
      - { format: webp, name: hero }
```

Le lot contient `lqip.webp`, `hero.webp` et leur inventaire dans `manifest.json`.
Un aperçu issu d’une photo au ratio 2:1 mesure ici 24 × 12 pixels. Les trois
options peuvent être omises pour conserver les valeurs de cet exemple.
Le [YAML d’exemple](../examples/lqip.yaml) combine cette étape avec des aperçus
propres aux variantes responsive.

## ThumbHash expliqué comme une toute petite image

Un ThumbHash est une poignée d'octets qui résument les formes, les couleurs,
la transparence et le ratio approximatif d'une image. Le navigateur peut
afficher ce petit nuage coloré tout de suite, puis le remplacer par la vraie
image quand son téléchargement est terminé.

ThumbHash ne remplace donc pas une miniature :

- la miniature reste une vraie image que l'on peut regarder;
- le ThumbHash est un aperçu très flou prévu pour patienter;
- PixelFlow calcule un ThumbHash différent pour chaque fichier encodé;
- il est placé dans `manifest.json`, jamais dans un fichier séparé.

### La plus petite recette ThumbHash

```yaml
version: 1
settings:
  stateDirectory: ../data/thumbhash/state
pipelines:
  gallery:
    watch: ../data/thumbhash/input
    processing: ../data/thumbhash/processing
    output: ../data/thumbhash/output
    archive: ../data/thumbhash/archive
    failed: ../data/thumbhash/failed
    steps:
      - type: normalize
      - type: export
        manifest: true
        preview: thumbhash
        variants:
          - format: webp
            name: image
            quality: 85
```

Les deux lignes vont ensemble :

```yaml
manifest: true
preview: thumbhash
```

Sans manifeste, PixelFlow refuse `preview: thumbhash`, car il n'aurait aucun
endroit où ranger la valeur.

### Ce que PixelFlow produit

```text
output/<id-du-job>/
  image.webp
  manifest.json
```

Le manifeste ressemble à ceci :

```json
{
  "version": 1,
  "files": [
    {
      "kind": "image",
      "name": "image.webp",
      "bytes": 42137,
      "width": 1200,
      "height": 800,
      "preview": {
        "algorithm": "thumbhash",
        "value": "2QcSHQRnh493V4dIh4eXh1h4kJUI"
      }
    }
  ]
}
```

La valeur montrée est seulement un exemple. Il ne faut pas la recopier :
PixelFlow calcule la vraie valeur à partir de chaque sortie.

### Afficher le ThumbHash dans un navigateur

Le paquet `thumbhash` sait transformer la valeur Base64 en petite image. Dans
une application JavaScript ou TypeScript qui utilise ce paquet :

```ts
import { thumbHashToDataURL } from "thumbhash";

function thumbHashBase64ToDataUrl(value: string): string {
  const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  return thumbHashToDataURL(bytes);
}

const manifest = await fetch("/jobs/mon-job/outputs/manifest.json").then((response) => {
  if (!response.ok) throw new Error("Could not load the image manifest.");
  return response.json();
});

const file = manifest.files.find((candidate: { name?: string }) => candidate.name === "image.webp");
const image = document.querySelector<HTMLImageElement>("#photo");

if (image && file?.preview?.algorithm === "thumbhash") {
  image.src = thumbHashBase64ToDataUrl(file.preview.value);
  const finalImage = new Image();
  finalImage.onload = () => {
    image.src = finalImage.src;
  };
  finalImage.src = "/jobs/mon-job/outputs/image.webp";
}
```

Dans une vraie interface, valide le JSON reçu avant de l'utiliser et réserve
la place de l'image avec sa largeur et sa hauteur. Ainsi, la page ne saute pas
quand la vraie image remplace l'aperçu.

## Six recettes à copier et adapter

Les extraits suivants remplacent la propriété `steps` d'une pipeline complète.

### 1. Galerie web simple

But : une grande image, une miniature et leurs aperçus ThumbHash.

```yaml
steps:
  - type: normalize
  - type: resize
    width: 1920
    height: 1920
    fit: inside
  - type: export
    manifest: true
    preview: thumbhash
    variants:
      - { format: webp, name: lightbox, quality: 88 }
      - format: webp
        name: thumbnail
        quality: 80
        resize: { width: 400, height: 400 }
```

PixelFlow calcule deux ThumbHash : un pour `lightbox.webp` et un pour
`thumbnail.webp`. Ils peuvent différer car l'encodage et la taille diffèrent.

### 2. Image responsive pour un site

But : laisser le navigateur choisir une largeur et afficher un aperçu pendant
le chargement.

```yaml
steps:
  - type: normalize
  - type: export
    manifest: true
    preview: thumbhash
    palette: { colors: 4, format: hex }
    variants:
      - format: webp
        name: hero
        quality: 85
        widths: [320, 640, 1280, 1920]
        lqip: true
        budget: { maxBytes: 180000, minQuality: 45 }
```

Chaque image réellement créée reçoit son propre ThumbHash et sa propre
palette. L'entrée `.srcset` du manifeste n'en reçoit pas, car c'est un fichier
texte et non une image. Une source plus petite que 1920 px n'est pas agrandie.

Avec `lqip: true`, `hero@640w.webp` a son aperçu `hero@640w.webp.lqip.webp`.
Le champ `lqip` de chaque variante dans le manifeste indique le fichier à
afficher. L’aperçu reprend les proportions de la variante dans une boîte de
24 × 24 pixels.

### 3. Produit détouré pour une boutique

But : enlever le fond, cadrer le produit, ajouter une ombre et fabriquer un
WebP transparent ainsi qu'un JPEG blanc.

```yaml
steps:
  - type: normalize
  - type: remove-background
    model: ben2
  - type: auto-crop
    aspectRatio: "1:1"
    padding: 0.08
    alignment: center
  - type: drop-shadow
    offsetX: 0
    offsetY: 10
    sigma: 10
    opacity: 0.3
    color: "#000000"
  - type: resize
    width: 1200
    height: 1200
    fit: contain
    background: transparent
  - type: export
    manifest: true
    preview: thumbhash
    variants:
      - { format: webp, name: transparent, quality: 88 }
      - { format: jpeg, name: white, quality: 88, background: "#FFFFFF" }
```

Le ThumbHash du WebP peut garder de la transparence. Celui du JPEG est opaque,
car le JPEG final a été aplati sur le fond blanc.

### 4. Portrait pour un réseau social

```yaml
steps:
  - type: normalize
  - type: face-crop
    aspectRatio: "4:5"
    padding: 0.5
    threshold: 0.7
    fallback: center
    background: "#F4F1EB"
  - type: color-correction
    brightness: 1.03
    contrast: 1.08
    saturation: 0.95
  - type: resize
    width: 1080
    height: 1350
    fit: cover
    background: "#F4F1EB"
  - type: copyright
    text: "© 2026 Studio Exemple"
  - type: export
    manifest: true
    preview: thumbhash
    variants:
      - { format: jpeg, name: portrait, quality: 88, background: "#F4F1EB" }
```

Cette recette nécessite UltraFace dans `settings.modelCache`. Sans visage,
`fallback: center` utilise un cadrage centré.

### 5. Bannière avec une place pour le texte

```yaml
steps:
  - type: normalize
  - type: remove-background
    model: ben2
  - type: auto-crop
    aspectRatio: "4:5"
    padding: 0.08
  - type: reserve-text-area
    aspectRatio: "16:9"
    side: left
    fraction: 0.33
    background: "#F4F1EB"
  - type: compose-background
    background: { type: color, color: "#F4F1EB" }
  - type: resize
    width: 1600
    height: 900
    fit: contain
    background: "#F4F1EB"
  - type: export
    manifest: true
    preview: thumbhash
    variants:
      - { format: webp, name: banner, quality: 88 }
```

Le texte lui-même n'est pas écrit par PixelFlow : la recette réserve seulement
une place propre pour que le site ou un outil de création l'ajoute ensuite.

### 6. Logo ou objet déjà transparent

```yaml
steps:
  - type: normalize
  - type: trim
    padding: 0.05
  - type: resize
    width: 512
    height: 512
    fit: contain
    background: transparent
  - type: export
    manifest: true
    preview: thumbhash
    variants:
      - { format: png, name: logo, compressionLevel: 9 }
      - { format: webp, name: logo-web, quality: 90 }
```

## Vérifier une recette sans traiter de photo

Enregistre d'abord la recette dans un fichier YAML complet, avec `version`,
`settings` et `pipelines`, comme dans l'exemple ThumbHash. Puis lance :

```sh
node dist/main.js admin validate ./chemin/vers/ma-recette.yaml
```

La commande vérifie la forme du YAML, les chemins des ressources et les règles
d'ordre. Elle ne prouve pas qu'une recette donne un beau résultat : teste aussi
une vraie photo représentative avant de traiter tout un catalogue.

Un exemple complet prêt à lancer se trouve dans
[`examples/watch-folder.yaml`](../examples/watch-folder.yaml). La liste exacte
des paramètres et de leurs limites reste disponible dans la
[référence de configuration](./configuration.md).
