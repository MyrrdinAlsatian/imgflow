# Mettre PixelFlow en place

Ce tutoriel t’accompagne jusqu’à un premier traitement, puis présente les deux
façons de lancer le service : directement avec Node.js ou avec Docker Compose.
Pour l’exploitation détaillée de Compose, consulte le [guide de déploiement](./deployment.md).

## Choisir un mode

| Mode           | À choisir si…                                                                                      | Pré-requis principaux                                               |
| -------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Local          | Tu veux convertir des images, tester une configuration ou surveiller un dossier sur cette machine. | Node.js 24.14.0 ou plus récent dans la série 24, et Corepack.       |
| Docker Compose | Tu veux faire tourner le service en arrière-plan sur Linux.                                        | Docker Engine, BuildKit et Docker Compose v2; Linux amd64 ou arm64. |

Les commandes ci-dessous utilisent un shell POSIX. Sous PowerShell, le dépôt
documente aussi l’usage de `corepack.cmd pnpm` dans le [README](../README.md).

## Installer et vérifier en local

Depuis la racine du dépôt, vérifie les versions, installe celles du lockfile et
compile l’application :

```sh
node --version
corepack pnpm --version
corepack pnpm install --frozen-lockfile
corepack pnpm build
```

Le projet épingle pnpm dans `package.json`; Corepack sélectionne cette version.
La compilation crée `dist/`.

Lance une conversion de vérification sur une image fournie avec le dépôt :

```sh
mkdir -p data
node dist/main.js process tests/fixtures/oriented.jpg data/demo.webp \
  --width 1200 --height 800 --quality 85
```

Le fichier `data/demo.webp` doit exister après la commande. PixelFlow conserve
l’image source et refuse d’écraser une sortie déjà présente; choisis un autre
nom pour refaire l’essai.

## Démarrer un dossier surveillé

L’exemple [`watch-folder.yaml`](../examples/watch-folder.yaml) ne requiert pas
de modèle ni de service externe. Valide-le, puis démarre le watcher :

```sh
node dist/main.js admin validate ./examples/watch-folder.yaml
node dist/main.js watch --config ./examples/watch-folder.yaml
```

Dans un second terminal, dépose la fixture en deux temps. Le renommage évite
que PixelFlow prenne en charge une copie encore incomplète :

```sh
cp tests/fixtures/oriented.jpg data/watch-example/input/photo.jpg.part
mv data/watch-example/input/photo.jpg.part \
  data/watch-example/input/photo.jpg
```

Le lot publié contient `image.webp`, `thumbnail.webp`, `preview.jpg` et
`manifest.json` sous `data/watch-example/output/`. L’original traité se trouve
dans `data/watch-example/archive/`. Les chemins de l’exemple sont relatifs au
fichier YAML. `Ctrl+C` arrête le service proprement; relance la même commande
pour retrouver son journal et ses données.

## Préparer les modèles facultatifs

Les configurations sans détourage ni cadrage par visage n’ont pas besoin de
modèle. Pour utiliser BEN2 ou UltraFace, prépare leur cache une fois sur une
machine connectée :

```sh
corepack pnpm model:prepare ./models
corepack pnpm model:prepare:ultraface ./models
```

N’exécute que la commande correspondant aux étapes de ta configuration. Les
scripts vérifient les fichiers téléchargés; ensuite, les modèles sont lus
depuis le disque local. La configuration doit pointer vers ce même répertoire
avec `settings.modelCache`.

## Lancer le service avec Docker Compose

Le Compose fourni active BEN2. Il faut donc préparer le cache et accorder au
conteneur (UID/GID `1000`) l’accès en lecture à `models/` et en écriture à
`data/` :

```sh
corepack pnpm install --frozen-lockfile
mkdir -p data/input models
corepack pnpm model:prepare ./models
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

La préparation de BEN2 nécessite une connexion réseau la première fois et
télécharge environ 219 Mo. Le service utilise ensuite le cache local. Le
conteneur Compose fourni est isolé du réseau; il convient au traitement local,
pas à la réplication S3 telle quelle.

Pour tester Compose sans modèle, sélectionne plutôt une recette sans BEN2 :

```sh
export PIXELFLOW_CONFIG_FILE=./docker/examples/gallery.yaml
docker compose up -d --build --force-recreate
```

Si le service affiche `EACCES` ou reste `unhealthy`, suis les étapes de
diagnostic du [guide d’exploitation](./deployment.md). Ne supprime pas `data/`
ou `models/` pour résoudre un problème : ces dossiers contiennent les jobs,
les originaux et le cache du modèle.

## Étapes suivantes

- [Guide utilisateur](./guide-utilisateur.md) pour choisir un parcours et
  retrouver les sorties.
- [Playbooks](./playbooks/README.md) pour des tâches concrètes.
- [Configuration YAML](./configuration.md) pour le schéma complet.
