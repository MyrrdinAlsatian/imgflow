# Playbook : traiter des collections d’images

Utilise les commandes `batch` pour produire une série sur un cadre commun,
aligner les sujets d’un catalogue ou créer des planches-contact. Les sources
restent à leur emplacement; les résultats sont écrits dans un nouveau lot.

Depuis la racine du dépôt :

```sh
corepack pnpm build
node dist/main.js batch normalize ./examples/series.yaml
node dist/main.js batch align ./examples/catalog.yaml
node dist/main.js batch normalize ./examples/contact-sheets.yaml
```

Les fichiers YAML utilisent les fixtures du dépôt et écrivent sous
`data/series-example/`, `data/catalog-example/` et
`data/contact-sheets-example/`. Chaque exécution crée un sous-dossier de lot.

## Choisir le mode

| Fichier                                                     | Résultat                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [`series.yaml`](../../examples/series.yaml)                 | Aligne chaque sujet sur un canevas commun, dans l’ordre des sources.            |
| [`catalog.yaml`](../../examples/catalog.yaml)               | Applique une échelle commune aux sujets et les aligne en bas de la zone.        |
| [`contact-sheets.yaml`](../../examples/contact-sheets.yaml) | Produit les images individuelles et une page de contact par cellule configurée. |

Chaque lot contient un `manifest.json` et des images nommées selon leur rang,
par exemple `0001.webp`. Dans l’exemple de planches-contact, la grille est
configurée à une cellule : le résultat comporte donc plusieurs pages. Les
valeurs de grille et les règles de détection sont décrites dans la
[référence des collections](../configuration.md#normaliser-une-série).

## Lire le manifeste

Le manifeste conserve l’ordre des sources et donne le statut de chaque image.
Une image illisible ou sans sujet détecté peut être signalée en échec tandis
que les autres continuent. Le lot est publié avec le manifeste; la commande
renvoie un code de sortie `1` si au moins une image a échoué.

Pour traiter tes propres images, remplace la liste `images` dans une copie du
YAML. Les chemins sont relatifs à ce fichier. Pour l’alignement par visage,
prépare UltraFace et sélectionne `alignment: face`; le mode catalogue exige
des photos prises à la même échelle pour que l’échelle calculée soit
significative.

L’option `contactSheet` est aussi disponible avec l’API multipart. Le
[playbook HTTP](./api-http.md) montre comment l’envoyer.
