# Playbook : traiter un dossier surveillé

Ce parcours valide un pipeline sans modèle d’inférence. Il prend une image
déposée, publie trois variantes et conserve l’original.

## Démarrer le pipeline

Depuis la racine du dépôt :

```sh
corepack pnpm build
node dist/main.js admin validate ./examples/watch-folder.yaml
node dist/main.js watch --config ./examples/watch-folder.yaml
```

La validation n’ouvre pas le watcher. La dernière commande reste active et
surveille `data/watch-example/input/`.

## Déposer une image

Dans un second terminal, copie une image sous un nom temporaire, puis termine
le dépôt par un renommage :

```sh
cp tests/fixtures/oriented.jpg data/watch-example/input/photo.jpg.part
mv data/watch-example/input/photo.jpg.part \
  data/watch-example/input/photo.jpg
```

Le renommage doit avoir lieu sur le même volume pour éviter une copie partielle
visible par le service.

## Vérifier le résultat

```sh
find data/watch-example/output -type f -print
find data/watch-example/archive -type f -print
```

Le dossier publié contient `image.webp`, `thumbnail.webp`, `preview.jpg` et
`manifest.json`. L’original `photo.jpg` est placé dans l’archive du même job.
Les petites sources ne sont pas agrandies pour atteindre la taille demandée
par une variante.

La recette se trouve dans [`examples/watch-folder.yaml`](../../examples/watch-folder.yaml).
Pour changer les étapes ou ajouter un format, modifie le YAML puis consulte la
[référence des étapes et exports](../configuration.md#étapes).

## Traiter un échec

Liste les jobs en échec et inspecte le diagnostic :

```sh
node dist/main.js admin jobs \
  --config ./examples/watch-folder.yaml --status failed
node dist/main.js admin job "$JOB_ID" --config ./examples/watch-folder.yaml
```

Après correction de la cause, demande une relance :

```sh
node dist/main.js admin retry "$JOB_ID" --config ./examples/watch-folder.yaml
```

La relance crée un nouveau job à partir de l’original conservé. Son nouvel
identifiant sert pour le suivi suivant. Pour les règles de reprise et les
statuts détaillés, consulte le [guide d’administration](../administration.md).

Arrête le watcher avec `Ctrl+C`. Au redémarrage, conserve le même YAML, les
mêmes chemins et le dossier `data/watch-example/state`.
