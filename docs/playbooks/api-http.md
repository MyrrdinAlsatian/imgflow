# Playbook : envoyer et récupérer des images par HTTP

Ce parcours lance l’API locale fournie dans `examples/http-jobs/`, envoie une
image avec un preset, suit le job puis télécharge ses sorties. Il ne nécessite
pas de modèle d’inférence.

## Démarrer le service

```sh
corepack pnpm build
node dist/main.js admin validate ./examples/http-jobs/pipelines.yaml
node dist/main.js watch --config ./examples/http-jobs/pipelines.yaml
```

L’exemple écoute sur `127.0.0.1:8081`. Si le port est déjà utilisé, change
`settings.http.port` dans le YAML et adapte les commandes ci-dessous. Laisse
ce processus actif.

<a id="brancher-une-interface-personnalisee"></a>

## Brancher une interface personnalisée

```sh
corepack pnpm build:headless
corepack pnpm start:headless watch --config ./examples/http-jobs/pipelines.yaml
```

Découvre les presets et options disponibles via `GET /presets` et
`GET /capabilities`. Tu peux ensuite envoyer une image comme dans l’exemple
ci-dessous et utiliser `GET /jobs`, `GET /jobs/{jobId}/details` et
`GET /jobs/metrics` pour la supervision.

Pour une interface web, fais transiter les appels HTTP par son serveur ou
configure un proxy inverse qui expose l’interface et l’API sur la même
origine. PixelFlow ne configure pas CORS. Si l’API exige un jeton, les
requêtes transmettent l’en-tête `Authorization: Bearer <jeton>`. Ton serveur
peut le conserver et l’ajouter aux requêtes qu’il envoie à PixelFlow.
[Référence des routes HTTP](../configuration.md#api-http-des-jobs)

## Envoyer une image

Dans un second terminal, envoie la fixture avec le preset et ses surcharges :

```sh
curl --fail-with-body --show-error \
  http://127.0.0.1:8081/pipelines/photos/jobs \
  -F 'image=@tests/fixtures/oriented.jpg;type=image/jpeg' \
  -F 'options=@examples/http-jobs/preset-overrides.json;type=application/json'
```

La réponse `202 Accepted` contient `jobId`, `statusUrl` et les sorties
annoncées. Le preset d’exemple produit `photo.webp` et `preview.jpg`.
Utilise le `statusUrl` retourné pour suivre le job :

```sh
curl --fail-with-body --show-error \
  "http://127.0.0.1:8081/jobs/<JOB_ID>"
```

Remplace `<JOB_ID>` par la valeur du reçu. Lorsque le statut est `published`
ou `completed`, télécharge une sortie avec son URL :

```sh
curl --fail --output photo.webp \
  "http://127.0.0.1:8081/jobs/<JOB_ID>/outputs/photo.webp"
```

Le [guide de l’exemple HTTP](../../examples/http-jobs/README.md) fournit aussi
les variantes PowerShell, les presets disponibles, les recettes inline et le
téléchargement de toutes les sorties.

## Envoyer une série

Pour aligner un groupe d’images, envoie chaque fichier dans un champ `images`
et le JSON du lot dans `options` :

```sh
curl --fail-with-body --show-error \
  http://127.0.0.1:8081/batches \
  -F 'images=@tests/fixtures/oriented.jpg;type=image/jpeg' \
  -F 'images=@tests/fixtures/transparent.png;type=image/png' \
  -F 'options=@examples/http-jobs/batch-align.json;type=application/json'
```

Le reçu donne `batchId` et `statusUrl`. Le suivi expose la progression, les
compteurs de réussite et d’échec et, après publication, les liens des images
et du manifeste. Consulte les contraintes, tailles maximales et états dans la
[référence de l’API](../configuration.md#api-http-des-jobs).

## Protéger l’accès

L’exemple reste lié à l’interface locale. Si l’API doit écouter sur toutes les
interfaces, configure `PIXELFLOW_HTTP_TOKEN` côté service et envoie
`Authorization: Bearer <jeton>` avec chaque requête. Pour l’accès distant,
termine HTTPS sur un proxy inverse; ne publie pas directement un port HTTP
non protégé.
