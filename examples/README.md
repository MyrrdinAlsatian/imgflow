# Exemples PixelFlow

Si tu découvres les pipelines, commence par le
[guide très simple des étapes](../docs/guide-des-etapes.md), notamment la partie
sur les aperçus ThumbHash.

Les exemples se lancent depuis la racine du dépôt. Compile une fois avant les
commandes locales :

```sh
corepack pnpm build
```

Les chemins d’un YAML sont relatifs à ce fichier. Les recettes locales
écrivent leurs résultats sous `data/`. Évite de lancer deux watchers sur la
même arborescence de données et le même état.

## Exemples locaux

| Fichier                                        | Utilité                                                                       | Commande                                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [`watch-folder.yaml`](./watch-folder.yaml)     | Pipeline linéaire sans modèle : variantes WebP/JPEG, manifeste et aperçu.     | `node dist/main.js watch --config ./examples/watch-folder.yaml`    |
| [`lqip.yaml`](./lqip.yaml)                     | Aperçu global et aperçu WebP pour chaque largeur responsive.                  | `node dist/main.js watch --config ./examples/lqip.yaml`            |
| [`series.yaml`](./series.yaml)                 | Normaliser une série d’images sur un cadre commun.                            | `node dist/main.js batch normalize ./examples/series.yaml`         |
| [`catalog.yaml`](./catalog.yaml)               | Appliquer une échelle commune et aligner les sujets en bas.                   | `node dist/main.js batch align ./examples/catalog.yaml`            |
| [`contact-sheets.yaml`](./contact-sheets.yaml) | Produire les images d’un lot et ses planches-contact.                         | `node dist/main.js batch normalize ./examples/contact-sheets.yaml` |
| [`pipeline-graph.yaml`](./pipeline-graph.yaml) | Exemple du moteur graphe avec variantes responsive, manifeste et budget WebP. | `node dist/main.js admin validate ./examples/pipeline-graph.yaml`  |
| [`s3-mirror.yaml`](./s3-mirror.yaml)           | Répliquer les lots vers un endpoint S3 configuré.                             | `node dist/main.js watch --config ./examples/s3-mirror.yaml`       |

Pour envoyer une image ou un lot HTTP, suis le
[guide `http-jobs`](./http-jobs/README.md). Il inclut le YAML de service, des
presets, des options inline et des requêtes PowerShell.

Les recettes de séries, de catalogue et de planches-contact utilisent les
fixtures du dépôt. Leurs manifestes et résultats sont décrits dans le
[playbook collections](../docs/playbooks/collections.md). Les exemples S3
nécessitent un endpoint et un bucket accessibles; l’exemple ne démarre pas de
serveur S3.

## Exemples Docker Compose

Les configurations dans [`docker/examples/`](../docker/examples/) partagent
les volumes du Compose principal. La référence YAML compare leurs sorties et
leurs besoins de modèle dans [Exemples pour Docker Compose](../docs/configuration.md#exemples-pour-docker-compose).

- `gallery.yaml` : variantes pour une galerie photo, sans modèle.
- `social.yaml` : carré pour les réseaux sociaux.
- `catalog.yaml` : détourage BEN2 et variantes produit.
- `video-thumbnails.yaml` : affiches et miniatures à partir d’images fixes.
- `recipes.yaml` : formats pour fiches et cartes de recettes.
- `training.yaml` : sorties pour captures et schémas.
- `parallel.yaml` : deux pipelines dans un même service.

Pour les prérequis, le cache BEN2, les permissions et la vérification du
healthcheck, suis le [guide de déploiement](../docs/deployment.md).
