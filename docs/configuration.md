# Configuration YAML

Enregistrer cet exemple dans `pixelflow.yaml`, puis exécuter `node dist/main.js watch --config ./pixelflow.yaml`. Les chemins relatifs partent du répertoire de ce fichier. Les cinq dossiers d’un pipeline et ceux des autres pipelines doivent être disjoints. Le service crée les dossiers manquants après avoir validé toute la configuration.

```yaml
version: 1
settings:
  concurrency: 1
  stabilityMs: 2000
  maxRetries: 3
  scanIntervalSeconds: 60
  logLevel: info
pipelines:
  photos:
    watch: ./data/input/photos
    output: ./data/output/photos
    archive: ./data/archive/photos
    failed: ./data/failed/photos
    steps:
      - type: normalize
      - type: resize
        width: 1200
        height: 800
        fit: inside
      - type: export
        variants:
          - format: webp
          - format: webp
            name: blurred-pixelated
            effects:
              blurSigma: 40
              pixelBlockSize: 32
          - format: webp
            name: thumbnail-256
            resize:
              width: 256
              height: 256
          - format: avif
            quality: 65
          - format: jpeg
            name: preview
            background: "#ffffff"
  icons:
    watch: ./data/input/icons
    output: ./data/output/icons
    archive: ./data/archive/icons
    failed: ./data/failed/icons
    steps:
      - type: trim
        padding: 0.05
      - type: resize
        width: 256
        height: 256
        fit: contain
        background: transparent
      - type: export
        variants:
          - format: png
```

## Normaliser une série

`node dist/main.js batch normalize ./examples/series.yaml` traite une
liste d’images sur un cadre commun. L’[exemple YAML](../examples/series.yaml)
utilise deux images du dépôt. Les chemins d’entrée, de sortie et de
modèle sont relatifs au YAML.

| Champ                             | Usage                                                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `version`                         | Version du fichier, actuellement `1`.                                                                            |
| `images`                          | Liste ordonnée de fichiers JPEG, PNG ou WebP à une seule image.                                                  |
| `output`                          | Dossier dans lequel un sous-dossier par exécution est créé.                                                      |
| `canvas.width` et `canvas.height` | Cadre final en pixels, limité à 16 383 px par côté et 64 millions de pixels.                                     |
| `padding`                         | Marges minimales en pixels par côté (`top`, `right`, `bottom`, `left`). Valeur par défaut de 0 pour chaque côté. |
| `background`                      | `transparent` par défaut, ou une couleur opaque `#RRGGBB`.                                                       |
| `detectionMode`                   | `auto` par défaut, `alpha` pour une source transparente, `white` pour un sujet sur fond blanc.                   |
| `alignment`                       | `center` par défaut. `face` utilise le repère UltraFace lorsqu’un visage est détecté.                            |
| `modelCache`                      | Répertoire contenant le modèle UltraFace pour `alignment: face`. Valeur par défaut `models`.                     |
| `quality`                         | Qualité WebP de 1 à 100, avec 85 par défaut.                                                                     |

PixelFlow applique l’orientation EXIF, détecte le sujet et le met à
l’échelle en conservant ses proportions. Le sujet entier reste dans les
marges demandées. Avec `alignment: face`, le service rapproche le visage
du centre autant que le permettent les marges. Il centre le sujet quand
aucun visage n’est détecté. [Préparer UltraFace](#cadrage-guidé-par-un-visage)

Chaque lot contient un `manifest.json` qui reprend l’ordre des sources.
Les fichiers portent leur rang, par exemple `0001.webp`. Quand une image
échoue ou qu’aucun sujet n’est détecté, l’entrée correspondante indique
`status: "failed"` et un diagnostic. Les autres images continuent.
Le lot et son manifeste sont publiés ensemble. Le code de sortie est
`1` si au moins une image a échoué. Les originaux restent à leur emplacement.
[Décision BAT-01](adr/0032-series-normalization.md)

## Aligner un catalogue

`node dist/main.js batch align ./examples/catalog.yaml` applique une échelle
commune aux sujets détectés. PixelFlow mesure la largeur et la hauteur
maximales dans la série et choisit l’échelle qui laisse tous les sujets
dans le cadre et ses marges. Les petits sujets gardent une taille relative
plus petite. Pour que ce rapport en pixels représente celui des produits
réels, utilise des images prises à la même échelle.

Le mode catalogue reprend les champs d’une série. Par défaut,
`alignment: bottom` centre horizontalement les sujets et aligne leur boîte
détectée sur le bas de la zone de contenu. `center` centre les sujets et
`face` utilise le repère UltraFace, avec un centrage de repli si aucun visage
n’est détecté. Les quatre marges restent applicables dans chaque mode.

Le `manifest.json` indique le facteur d’échelle et l’alignement dans
`catalog.scale` et `catalog.alignment`. Un fichier illisible ou modifié
après sa mesure figure comme un échec à son rang. Si aucune source
n’a été mesurée, `catalog.scale` vaut `null`.
[Exemple YAML](../examples/catalog.yaml) · [Décision BAT-02](adr/0033-catalog-alignment.md)

## Générer des planches-contact

Ajoute `contactSheet` au YAML de `batch normalize` ou de `batch align`.
La même option est disponible dans le JSON de `POST /batches`. Chaque
page compose des miniatures des WebP produits par le lot et conserve
la même grille, y compris sur la dernière page.

```yaml
contactSheet:
  columns: 3
  rows: 4
  cellWidth: 160
  cellHeight: 160
  gap: 8
  background: "#ffffff"
```

Ces valeurs sont les défauts. `columns` et `rows` peuvent aller de
1 à 12. `gap` est l’espace en pixels entre les cellules. Le fond accepte
`transparent` ou une couleur `#RRGGBB`. La grille complète est limitée à
4 096 px par côté. Les miniatures gardent leurs proportions et sont
centrées dans leur cellule.

Les fichiers `contact-0001.webp`, `contact-0002.webp`, etc. suivent
l’ordre des sources, de gauche à droite et de haut en bas. Une image
en échec garde sa case vide. Le manifeste liste les pages dans
`contactSheets` et indique le fichier, la ligne et la colonne
de chaque réussite dans `items[].contactSheet`. Les lignes et les
colonnes commencent à 1. Les fichiers individuels restent téléchargeables.

```powershell
node dist/main.js batch normalize ./examples/contact-sheets.yaml
```

[Exemple YAML](../examples/contact-sheets.yaml) · [Décision BAT-03](adr/0035-contact-sheets.md)

## Importer les entrées depuis S3

L’import S3 complète le dossier `watch` existant. Les deux sources
alimentent le même pipeline. Le bloc global `settings.s3Input` configure
la connexion; chaque pipeline sélectionne un préfixe avec `s3Input.prefix`.

```yaml
settings:
  scanIntervalSeconds: 30
  s3Input:
    bucket: pixelflow-incoming
    region: us-east-1
    endpoint: http://127.0.0.1:9000
    forcePathStyle: true

pipelines:
  gallery:
    watch: ./data/input/gallery
    processing: ./data/processing/gallery
    output: ./data/output/gallery
    archive: ./data/archive/gallery
    failed: ./data/failed/gallery
    s3Input:
      prefix: incoming/gallery/
    steps:
      - type: export
        variants: [{ format: webp }]
```

Le service examine le préfixe au démarrage puis toutes les
`scanIntervalSeconds` secondes (60 par défaut). Tous les objets déjà
présents sont candidats à l’import, puis les nouveaux objets le deviennent.
Les objets inchangés ne créent pas de doublon après un redémarrage. Une
nouvelle génération sous la même clé crée un job distinct.

PixelFlow conserve les objets dans le bucket. Il télécharge leur contenu en
flux dans le répertoire local de traitement, puis suit le cycle normal
d’archivage, de reprise ou de quarantaine. Le nom local est formé du dernier
segment de la clé, préfixé par `s3-`; les caractères non portables sont
remplacés par `_`. Les marqueurs de dossier vides sont ignorés.

Choisis un préfixe dont le volume d’objets existants est maîtrisé : la
première activation importe aussi les objets déjà présents. Le service utilise
`s3:ListBucket` et `s3:GetObject`. Si l’objet change entre son listing et son
téléchargement, la condition ETag empêche d’admettre une autre génération; le
prochain scan réessaie avec ses nouvelles métadonnées.

Les identifiants utilisent les mêmes variables d’environnement et la chaîne
du SDK que la [réplication des sorties](#répliquer-les-sorties-vers-s3).
`settings.s3Input` ne réplique pas les sorties. Pour activer aussi leur
réplication, configure séparément `settings.s3`.
[Décision INF-01](adr/0037-s3-input.md)

## Répliquer les sorties vers S3

Ajoute `settings.s3` au YAML pour répliquer les nouveaux lots publiés.
La réplication couvre les jobs photo et les séries HTTP. Elle s’appuie sur
les sorties locales et poursuit les transferts en attente au redémarrage.
Le statut du job indique la publication locale. Les téléchargements HTTP
lisent les fichiers locaux disponibles et utilisent S3 en leur absence.

```yaml
settings:
  s3:
    bucket: pixelflow-exports
    endpoint: http://127.0.0.1:9000
    prefix: pixelflow
```

Pour un service compatible S3, renseigne l’adresse de son API dans
`endpoint`. PixelFlow utilise l’adressage par chemin avec un endpoint
personnalisé. Si ton fournisseur utilise le nom du bucket dans le
domaine, configure `forcePathStyle: false`. `region` vaut `us-east-1`
par défaut et peut être remplacée par la valeur attendue par le service.

Renseigne les identifiants du fournisseur dans l’environnement du
processus PixelFlow. Si tu utilises des identifiants temporaires,
ajoute `PIXELFLOW_S3_SESSION_TOKEN`.

```powershell
$env:PIXELFLOW_S3_ACCESS_KEY_ID = '<identifiant>'
$env:PIXELFLOW_S3_SECRET_ACCESS_KEY = '<clé-secrète>'
```

Ces variables sont prioritaires. En leur absence, le client résout
les identifiants avec la chaîne standard du SDK. Si `endpoint` est
omis, le client déduit celui d’Amazon S3 depuis `region`.
[Chaîne d’identifiants du SDK](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/setting-credentials-node.html)

Les écritures conditionnelles sont désactivées par défaut avec un
endpoint personnalisé. Configure `conditionalWrites: true` si ton
fournisseur prend en charge ou exige l’en-tête `If-None-Match`.
Sans endpoint personnalisé, elles sont activées par défaut.
[Écritures conditionnelles S3](https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html)

Le principal doit pouvoir lire et écrire les objets du préfixe avec
`s3:GetObject` et `s3:PutObject`. Sur Amazon S3, la lecture d’un index
encore absent doit renvoyer `404`, ce qui nécessite `s3:ListBucket`.
[Permissions de lecture](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html) · [Permissions d’écriture](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/command/PutObjectCommand/)

Les objets sont rangés sous `<prefix>/jobs/<id>/files/` ou
`<prefix>/batches/<id>/files/`. Le manifeste du rendu, quand il existe,
est transféré après les images. L’index `_publication.json`, placé à côté
de `files/`, indique que tous les fichiers du lot sont disponibles.
Une interruption laisse l’intention de transfert dans le lot local.
Conserve les fichiers locaux jusqu’à la présence de l’index distant.

Un changement de destination nécessite un redémarrage. Les lots en
attente restent associés à leur destination d’origine. Le service conserve
son journal et les fichiers de suivi des séries dans le répertoire d’état.
Le Compose fourni utilise un réseau isolé. Une instance qui réplique
vers S3 doit disposer d’un accès réseau à sa destination.
[Exemple YAML](../examples/s3-mirror.yaml) · [Décision INF-01](adr/0036-s3-output-mirror.md)

## API HTTP des jobs

Pour accepter des images par HTTP, ajoute ce bloc sous `settings` dans le YAML du
service `watch --config`. Le bloc est facultatif et toutes ses valeurs ci-dessous
sont les valeurs par défaut.

```yaml
settings:
  http:
    host: 127.0.0.1
    port: 8080
    maxUploadBytes: 20971520
```

Le service accepte `127.0.0.1`, `::1`, `0.0.0.0` et `::`. Les adresses
`0.0.0.0` et `::` exigent la variable d’environnement `PIXELFLOW_HTTP_TOKEN`.
Si elle est définie, chaque requête doit envoyer `Authorization: Bearer <jeton>`.
Le jeton donne accès aux pipelines et aux jobs de toute l’instance. Pour un
accès distant, termine HTTPS au niveau d’un proxy inverse. Le Compose fourni
isole le réseau du conteneur. Les exemples suivants utilisent le service
lancé directement sur l’hôte.

### Envoyer une image

`POST /pipelines/{pipelineId}/jobs` reçoit le fichier binaire dans le corps
de la requête. Indique `image/jpeg`, `image/png` ou `image/webp` dans
`Content-Type`. PixelFlow vérifie la taille, le format déclaré, la limite
de 64 millions de pixels et le décodage de l’image fixe. Il conserve
l’original sous `image.jpg`, `image.png` ou
`image.webp` selon son format. La limite configurable du corps est comprise
entre 1 octet et 100 Mio.

```sh
curl -i http://127.0.0.1:8080/pipelines/photos/jobs \
  -H "Content-Type: image/jpeg" --data-binary @photo.jpg
```

Le service répond `202 Accepted` après avoir stocké l’image et enregistré
le job. L’en-tête `Location` reprend l’URL de suivi. Exemple pour un
pipeline qui exporte `image.webp` et `preview.jpg`.

```json
{
  "jobId": "de4d6520-c804-46bb-812e-e221108c9cf9",
  "status": "pending",
  "statusUrl": "/jobs/de4d6520-c804-46bb-812e-e221108c9cf9",
  "estimatedProcessingMs": 180,
  "outputs": [
    {
      "name": "image.webp",
      "url": "/jobs/de4d6520-c804-46bb-812e-e221108c9cf9/outputs/image.webp"
    },
    {
      "name": "preview.jpg",
      "url": "/jobs/de4d6520-c804-46bb-812e-e221108c9cf9/outputs/preview.jpg"
    }
  ]
}
```

`estimatedProcessingMs` est la moyenne des 20 derniers rendus réussis
du pipeline, ou de tous les rendus réussis si leur nombre est inférieur.
La valeur est `null` au premier envoi si le pipeline n’a aucun historique
de réussite. Elle couvre le rendu et la publication du lot. L’attente
en file, les nouvelles tentatives et l’archivage ont leurs propres délais.

### Traiter une série par HTTP

`POST /batches` reçoit un multipart avec un champ `images` par fichier
JPEG, PNG ou WebP, dans l’ordre de la série, et un champ `options` avec
un objet JSON. Utilise `mode: "normalize"` pour ajuster chaque sujet au
cadre ou `mode: "align"` pour appliquer l’échelle commune du catalogue.
Les deux modes acceptent `version: 1`, `canvas`, `padding`,
`background`, `detectionMode`, `alignment`, `quality` et `contactSheet`. Le cadre
`canvas` est obligatoire. Les autres options reprennent les valeurs
par défaut de la [commande locale](#normaliser-une-série).

```sh
curl -i http://127.0.0.1:8080/batches \
  -F 'images=@./tests/fixtures/oriented.jpg;type=image/jpeg' \
  -F 'images=@./tests/fixtures/transparent.png;type=image/png' \
  -F 'options=@./examples/http-jobs/batch-align.json;type=application/json'
```

Le reçu `202 Accepted` indique `batchId`, `imageCount`, `statusUrl`
et les sorties prévues. `estimatedProcessingMs` vaut `null`.
`GET /batches/{batchId}` indique l’état et, une fois le lot publié,
les compteurs `counts.completed`, `counts.failed` et les sorties
réelles. `GET /batches/{batchId}/outputs/{name}` télécharge un WebP
ou `manifest.json`. Les noms reprennent le rang de l’image dans le
multipart. Un lot avec une réussite est `completed`, même s’il
contient des échecs individuels. Si toutes les images échouent pendant
le rendu, le lot est `failed` et son manifeste reste téléchargeable.
Si `contactSheet` est configuré, le reçu et le suivi donnent aussi les
liens vers les pages WebP.

#### Suivre les étapes d’un lot

Le champ `progress` de `GET /batches/{batchId}` indique la dernière
tentative (`attempt`), l’étape active (`currentStep`) et l’horodatage
`updatedAt` en millisecondes Unix. Les étapes apparaissent dans l’ordre
dans `steps`. Le mode `align` commence par `measure`, la mesure du premier
plan. Les deux modes passent ensuite par `render` et `publish`. Quand
`contactSheet` est configuré, l’étape `contact-sheet` s’intercale entre elles.

```json
{
  "attempt": 1,
  "currentStep": "render",
  "updatedAt": 1795986000000,
  "steps": [
    {
      "id": "measure",
      "status": "completed",
      "total": 2,
      "processed": 2,
      "failed": 0,
      "currentImage": null
    },
    {
      "id": "render",
      "status": "running",
      "total": 2,
      "processed": 1,
      "failed": 0,
      "currentImage": 2
    },
    {
      "id": "publish",
      "status": "pending",
      "total": 1,
      "processed": 0,
      "failed": 0,
      "currentImage": null
    }
  ]
}
```

`processed` inclut les échecs, comptés aussi dans `failed`. `currentImage`
est le rang de l’image en cours, à partir de 1. La publication compte
une seule opération pour le lot entier. Une étape peut avoir l’état
`pending`, `running`, `completed`, `failed` ou `interrupted`.
La composition des planches compte les pages et expose `currentPage`
pour la page en cours, à partir de 1.

Une demande en attente a `attempt: 0` jusqu’au début du premier rendu.
Après une interruption, la reprise ouvre une nouvelle tentative et
redémarre les étapes à partir des originaux stockés. Un lot publié
conserve son dernier point de progression après redémarrage. Les lots
terminés avant l’ajout de ce suivi peuvent omettre `progress`.

L’API accepte de 1 à 16 images, avec une limite totale de fichiers de
`settings.http.maxUploadBytes`. Chaque image est limitée à
16 777 216 pixels et le cadre à 4 096 px par côté. Une image illisible
au contrôle initial empêche l’admission du lot. Pour `alignment: "face"`,
le service doit avoir une recette active qui utilise UltraFace. Le modèle
capturé à l’admission sert également en cas de reprise.

Les séries partagent la concurrence des jobs photo. Elles utilisent
la même authentification et leurs routes restent disponibles au
redémarrage. Les fichiers admis et les sorties sont conservés dans
`settings.stateDirectory/batches/`. Sauvegarde ce dossier avec l’état
du service pour conserver la reprise et les téléchargements.

### Découvrir les étapes et la configuration disponibles

`GET /capabilities` renvoie le catalogue des étapes et des options de
recette. Il utilise la même authentification que les jobs.

```sh
curl http://127.0.0.1:8080/capabilities
```

- `steps` contient chaque type d’étape, ses options et son admissibilité
  en inline (`inline`). Les étapes avec `inline: false` sont disponibles
  dans le YAML administré. Les options décrivent les types, les valeurs
  possibles, les valeurs par défaut et les bornes déclarées. Un champ
  `required: false` indique une option facultative.
- `overrides` décrit les surcharges d’encodage autorisées pour les presets.
  `inlineRestrictions` indique les restrictions propres aux recettes
  inline. Les règles entre plusieurs champs et l’ordre des étapes sont
  vérifiés au moment de l’admission.
- `engine` et `imageResourceIds` reflètent le YAML actif et se mettent à
  jour après un rechargement réussi. Les identifiants d’images sont
  utilisables dans les champs de référence de `inlineRestrictions`.
- `modes`, `inputMediaTypes` et `limits` indiquent les modes multipart,
  les types de fichiers acceptés et les limites d’admission. `presetsUrl`
  pointe vers le catalogue des presets actuellement disponibles.
- `batchUpload` indique la route, les modes et les limites d’un lot HTTP.

### Déclarer des presets dans le YAML

Ajoute un bloc `presets` au même niveau que `pipelines`. Chaque entrée
contient les étapes d’une recette YAML v1. Le dernier step est `export`.
Par exemple, ce preset produit une vignette WebP carrée de 192 × 192 px.

```yaml
presets:
  square:
    steps:
      - type: resize
        width: 192
        height: 192
        fit: cover
      - type: export
        variants:
          - format: webp
            name: square
```

Pour utiliser cette recette, envoie `{"preset":"square"}` dans le champ
`options` d’un POST multipart sur `/pipelines/photos/jobs` si `photos`
est un pipeline configuré. Le preset fournit les étapes. Le pipeline de
l’URL fournit les dossiers d’admission, de sortie et d’archivage.

Les identifiants du bloc `presets` doivent être distincts de ceux des
pipelines. Les pipelines restent disponibles comme presets. Tu peux
ajouter, modifier ou retirer un preset explicite en rechargeant le YAML.
Les jobs déjà admis conservent leur recette. Les chemins de ressources
dans les presets YAML sont relatifs au fichier, comme dans les pipelines.

### Lister les presets disponibles

`GET /presets` renvoie `200 OK` et liste les presets déclarés ainsi que
les recettes des pipelines, triés par identifiant. Chaque entrée indique les noms des
sorties prévues pour la recette active. La liste reflète les rechargements
du YAML. Si un jeton est configuré, envoie le même en-tête
`Authorization` que pour les jobs.

```sh
curl http://127.0.0.1:8080/presets
```

```json
{
  "presets": [{ "id": "photos", "outputs": ["image.webp", "preview.jpg"] }]
}
```

Utilise la valeur `id` dans le champ `preset` des options multipart.
Pour une variante responsive, la liste indique le fichier `.srcset`.
Les fichiers image effectivement produits figurent dans le suivi du job
après publication.

### Choisir la recette avec un envoi multipart

Le [guide d’exemple](../examples/http-jobs/README.md) fournit une configuration locale,
les trois fichiers JSON et les commandes PowerShell pour envoyer une image,
suivre le job et télécharger ses sorties.

La même route accepte `multipart/form-data` avec deux champs. `image`
contient le fichier JPEG, PNG ou WebP. `options` contient l’un des objets
JSON ci-dessous, sous forme de texte ou de fichier `application/json`.
Le pipeline indiqué dans l’URL fixe les répertoires du job. Le preset
peut désigner n’importe quelle recette de `GET /presets`.

**Preset seul** pour utiliser sa recette actuelle.

```json
{ "preset": "photos" }
```

**Preset avec surcharges** pour modifier ses encodeurs. Chaque entrée
désigne une variante par son `name` et son `format`. Fournis `quality`
de 1 à 100 pour WebP, JPEG ou AVIF, ou `compressionLevel` de 0 à 9 pour
PNG. Une variante se surcharge une seule fois et ses autres réglages
sont hérités. Si une variante WebP a un budget, sa qualité doit rester
au moins égale à `minQuality`.

```json
{
  "preset": "photos",
  "overrides": {
    "variants": [{ "name": "preview", "format": "jpeg", "quality": 70 }]
  }
}
```

**Recette inline** pour fournir les étapes complètes du job. L’objet
`inline` contient `version: 1` et `steps`. Les champs `preset` et
`overrides` sont réservés aux deux modes précédents.

```json
{
  "inline": {
    "version": 1,
    "steps": [
      { "type": "resize", "width": 1200, "height": 1200 },
      { "type": "watermark", "image": "logo" },
      { "type": "export", "variants": [{ "format": "webp", "name": "card" }] }
    ]
  }
}
```

Déclare `logo` dans le YAML du service, au même niveau que `pipelines`.
Les chemins sont relatifs au YAML. Une recette inline référence ces
identifiants pour le filigrane et le fond image. Le service capture les
fichiers au démarrage et lors du rechargement du YAML. Un job conserve
la version capturée lors de son admission.

```yaml
resources:
  logo: ./assets/logo.png
```

Enregistre l’un des objets JSON dans `options.json`, puis envoie l’image.

```sh
curl -i http://127.0.0.1:8080/pipelines/photos/jobs \
  -F 'image=@photo.jpg;type=image/jpeg' \
  -F 'options=@options.json;type=application/json'
```

Le reçu `202`, le suivi et les téléchargements sont communs aux deux
types d’envoi. La recette sélectionnée ou dérivée est persistée avant
l’admission. L’estimation reste basée sur l’historique du pipeline
d’accueil. Les erreurs du multipart retournent un champ `error` et,
pour les refus de validation, un code tel que `invalid_recipe` ou
`unknown_preset`.

| Limite                            | Valeur                                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Image encodée                     | `settings.http.maxUploadBytes`, comme pour le POST binaire                                           |
| Options et enveloppe              | 16 Kio de JSON, profondeur maximale de 12, et 4 Kio pour l’enveloppe multipart                       |
| Recette inline ou avec surcharges | 12 étapes et 16 fichiers de sortie, manifeste, variantes responsive et leurs aperçus compris         |
| Entrée et ressources inline       | 16 777 216 pixels. Les ressources et les dimensions demandées sont limitées à 4 096 pixels par côté. |
| Réception et admission HTTP       | 30 s. Ce délai porte sur l’admission, le rendu se déroule ensuite dans la file.                      |

Les étapes inline autorisées sont `normalize`, `trim`, `resize`, `lqip`,
`color-correction`, `copyright`, `watermark`, `compose-background`
et `export`. Les effets par variante et les budgets WebP restent
configurables dans les presets administrés. Le service valide un envoi à
la fois et peut garder un multipart en attente. Une requête au-delà de
cette capacité reçoit `503` avec `Retry-After: 1`.

### Suivre le job et récupérer ses sorties

```sh
curl http://127.0.0.1:8080/jobs/de4d6520-c804-46bb-812e-e221108c9cf9

curl -f -o image.webp \
  http://127.0.0.1:8080/jobs/de4d6520-c804-46bb-812e-e221108c9cf9/outputs/image.webp
```

- `GET /jobs/{jobId}` renvoie rapidement le statut courant, le pipeline, le
  nombre de tentatives, `retryAt` (horodatage Unix en millisecondes ou `null`)
  et les sorties disponibles. Les états terminaux sont `completed`, `failed`
  et `cancelled`. Dès `published`, les sorties sont téléchargeables. Le suivi
  retrouve aussi les jobs reçus par dossier surveillé.
- `GET /jobs/{jobId}/details` ajoute l’historique des tentatives, les événements
  de nœuds persistés et les liens de relance. Les jobs du moteur linéaire
  n’ont pas d’historique de nœuds; les diagnostics détaillés restent dans les
  journaux du service.
- `GET /jobs/{jobId}/outputs/{name}` renvoie le fichier avec son type MIME.
  Une sortie demandée pendant l’attente du rendu renvoie `409 Conflict`.
  Un job inconnu ou une sortie introuvable renvoie `404 Not Found`. Les
  fichiers restent téléchargeables tant que leur lot est présent dans le
  répertoire de sortie configuré.
- `GET /jobs` renvoie une page de jobs triée du plus récent au plus ancien.
  Les paramètres facultatifs `status`, `pipeline`, `limit` et `offset`
  filtrent et paginent le résultat. `limit` vaut 50 par défaut et ne dépasse
  pas 100. `GET /jobs/metrics` renvoie les compteurs persistés, le taux de
  réussite et la médiane des rendus publiés.
- Dans la variante avec interface, `GET /` et `GET /dashboard` servent
  l’interface de supervision. En headless, ces chemins suivent le traitement
  des routes inconnues. L’interface filtre
  par pipeline et statut, actualise la liste automatiquement, affiche les
  tentatives et l’historique des nœuds du moteur graphe, et relie une relance
  à son job source. Les jobs du moteur linéaire n’ont pas d’historique de nœuds.
- Depuis l’interface, relance un job en échec; le service répond
  `202 Accepted` avec l’identifiant du nouveau job, ou `200 OK` si cette relance
  existe déjà. La route équivalente est
  `POST /jobs/{jobId}/retry` avec `Content-Type: application/json` et le corps
  `{}`. Un job inconnu renvoie `404`, un job qui n’est pas en échec `409`.
- La page HTML ne contient aucune donnée de job. Hors boucle locale, les routes
  de données, y compris les relances, exigent le jeton Bearer configuré.
  L’interface le garde uniquement en mémoire pendant l’onglet. Les chemins
  locaux et les diagnostics détaillés restent dans les journaux du service.

```sh
curl 'http://127.0.0.1:8080/jobs?status=failed&pipeline=photos&limit=50&offset=0'
curl http://127.0.0.1:8080/jobs/metrics
curl http://127.0.0.1:8080/jobs/de4d6520-c804-46bb-812e-e221108c9cf9/details
curl -X POST http://127.0.0.1:8080/jobs/de4d6520-c804-46bb-812e-e221108c9cf9/retry \
  -H 'Content-Type: application/json' -d '{}'
```

La [décision INF-02](adr/0038-job-monitor.md) décrit les limites de l’interface
et la façon dont elle utilise l’historique SQLite.

- L’envoi renvoie `400` pour un corps vide, `413` si la taille est dépassée,
  `415` si le type ou l’encodage HTTP est refusé et `422` si l’image est
  invalide ou ne correspond pas au type déclaré. Un POST binaire reçu
  pendant une admission retourne `503` avec `Retry-After: 1`.

## Exemples pour Docker Compose

| Configuration                                               | Usage                                                                                                                                                           | Fichiers dans `data/output/<id-de-job>/`                                           | Cache BEN2 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------- |
| [Images web](../docker/pixelflow.yaml)                      | Détourer une image, puis produire des miniatures et une variante floue et pixelisée.                                                                            | `image.webp`, `blurred-pixelated.webp`, `thumbnail-256.webp`, `thumbnail-512.webp` | Requis     |
| [Réseaux sociaux](../docker/examples/social.yaml)           | Recadrer au centre pour remplir un carré de 1080 × 1080 px, puis en tirer une miniature.                                                                        | `social-square.jpg`, `thumbnail-320.webp`                                          | Facultatif |
| [Catalogue produit](../docker/examples/catalog.yaml)        | Détourer le produit, resserrer le cadre autour du sujet, puis le centrer sur un carré de 1200 × 1200 px.                                                        | `product-transparent.png`, `product-white.jpg`, `thumbnail-320.avif`               | Requis     |
| [Galerie photo](../docker/examples/gallery.yaml)            | Conserver le cadrage d’origine pour la vue agrandie (1 920 px max.), la grille (960 px max.) et la miniature (400 px max.).                                     | `lightbox.webp`, `gallery-960.webp`, `thumbnail-400.webp`                          | Non        |
| [Diffusion vidéo](../docker/examples/video-thumbnails.yaml) | Recadrer une image de couverture en 16:9 pour obtenir une affiche de 1 280 × 720 px et des miniatures de 640 × 360 et 320 × 180 px.                             | `poster-1280.jpg`, `thumbnail-640.webp`, `thumbnail-320.webp`                      | Non        |
| [Site de recettes](../docker/examples/recipes.yaml)         | Recadrer la photo du plat en 4:3 pour la fiche recette (1 200 × 900 px) et la carte du sommaire (600 × 450 px).                                                 | `recipe-hero.avif`, `recipe-hero.jpg`, `recipe-card.webp`                          | Non        |
| [Site de formation](../docker/examples/training.yaml)       | Conserver tout le cadre d’une capture ou d’un schéma. Publier un PNG détaillé (1 920 px max.), un visuel de cours (960 px max.) et une miniature (480 px max.). | `lesson-detail.png`, `lesson-inline.webp`, `lesson-thumbnail.webp`                 | Non        |

Pour la diffusion vidéo, déposer une image de couverture ou une image extraite en amont de la vidéo, au format JPEG, PNG ou WebP.

Après avoir préparé les [répertoires hôte et leurs droits](deployment.md#préparer-et-démarrer), sélectionner un fichier depuis la racine du dépôt. Par exemple, sous un shell Linux :

```sh
export PIXELFLOW_CONFIG_FILE=./docker/examples/gallery.yaml
docker compose up -d --build --force-recreate
```

Déposer les images dans `data/input/`. Le modèle doit être préparé pour les exemples qui utilisent BEN2. Pour les autres exemples, un dossier `models/` vide suffit au montage Compose. Pour valider un fichier avant de démarrer le service, utiliser `node dist/main.js admin validate <fichier.yaml>` après compilation.

### Exécuter plusieurs pipelines en parallèle

L’[exemple parallèle](../docker/examples/parallel.yaml) fait tourner la galerie photo et les miniatures vidéo dans le même service. Les deux pipelines partagent le journal et la limite globale de deux jobs simultanés (`settings.concurrency: 2`). Chaque pipeline a ses propres dossiers.

Depuis la racine du dépôt, sélectionner ce YAML avec Compose :

```sh
export PIXELFLOW_CONFIG_FILE=./docker/examples/parallel.yaml
docker compose up -d --build --force-recreate
```

| Dépôt sur l’hôte                                     | Lot publié sur l’hôte                       |
| ---------------------------------------------------- | ------------------------------------------- |
| Photo dans `data/input/gallery/`                     | `data/output/gallery/<id-de-job>/`          |
| Couverture vidéo dans `data/input/video-thumbnails/` | `data/output/video-thumbnails/<id-de-job>/` |

PixelFlow crée les sous-dossiers au démarrage. Si tu changes la configuration d’un service existant, laisse d’abord se terminer les jobs en cours.

## Réglages

| Champ                          | Effet                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `version`                      | Version du schéma. La valeur actuelle est `1`.                                                                                                                     |
| `settings.concurrency`         | Nombre de jobs simultanés, partagé entre tous les dossiers. Par défaut, `1`. Une seule inférence BEN2 s’exécute à la fois.                                         |
| `settings.stabilityMs`         | Durée d’observation d’un dépôt, en millisecondes. Par défaut, `2000`.                                                                                              |
| `settings.modelCache`          | Répertoire des modèles BEN2 et UltraFace, par défaut `./models`. Chaque modèle demandé est chargé au démarrage.                                                    |
| `settings.logLevel`            | Niveau des journaux. Valeurs acceptées `trace`, `debug`, `info`, `warn`, `error`, `fatal` et `silent`. Par défaut, `info`.                                         |
| `settings.stateDirectory`      | Répertoire local qui contient `jobs.sqlite` et le verrou du service. Par défaut, `./data/state`. Il doit être disjoint des dossiers de pipeline.                   |
| `settings.maxRetries`          | Nombre de nouvelles tentatives après le premier essai, par défaut `3`. Avec `0`, le premier échec termine le job. Une tentative interrompue compte dans ce budget. |
| `settings.scanIntervalSeconds` | Intervalle du scan de réconciliation, en secondes. Valeur par défaut `60`. Un premier scan a lieu au démarrage.                                                    |
| `pipelines.<id>.processing`    | Répertoire de prise en charge. Par défaut, `./data/processing/<id>`.                                                                                               |

Les identifiants de pipeline et les noms de variante acceptent jusqu’à 64 caractères alphanumériques, tirets ou tirets bas. Ils commencent par un caractère alphanumérique. Les noms réservés sous Windows sont rejetés.

## Étapes

Les étapes sont exécutées dans l’ordre du YAML. `normalize`, lorsqu’elle est présente, vient en premier. Chaque pipeline se termine par un seul `export`.

L’étape [`auto-crop`](#recadrage-automatique-du-sujet) cadre le sujet avec un ratio et une marge, en agrandissant le canevas si nécessaire.

L’étape [`lqip`](#aperçu-webp-avec-létape-lqip) génère un aperçu WebP pour le chargement.

| Étape               | Comportement                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `normalize`         | Applique l’orientation EXIF. Les encodeurs retirent les métadonnées de la source.                                                                                                                                                                                                                                                                  |
| `remove-background` | Combine le masque du premier plan avec l’alpha existant. Indiquer `model: ben2` et préparer le cache avant de démarrer. [Préparation de BEN2](../README.md#détourer-une-image-avec-ben2)                                                                                                                                                           |
| `trim`              | Recadre autour des pixels dont l’alpha atteint 16 sur 255. `padding` ajoute une marge relative de 0 à 1 sur chaque côté, dans les limites de l’image. La valeur par défaut est 0. Une image entièrement transparente conserve ses dimensions.                                                                                                      |
| `resize`            | `width` et `height` vont de 1 à 16 383. Avec `inside` (par défaut), l’image tient dans ces limites sans agrandissement. `contain` complète le cadre et `cover` recadre pour remplir les dimensions exactes. Ces deux modes acceptent jusqu’à 64 millions de pixels. La couleur de fond de `contain` vaut `transparent` ou une couleur `"#RRGGBB"`. |
| `export`            | Encode toutes les variantes dans un répertoire temporaire avant de publier le lot sous `output/<id-de-job>/`.                                                                                                                                                                                                                                      |

Les variantes partent de l’image produite par les étapes communes et peuvent préciser leurs propres options :

| Option                           | Effet                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `resize.width` / `resize.height` | Limites maximales, de 1 à 16 383 pixels. Conserve les proportions, ne recadre pas et n’agrandit pas l’image. |
| `effects.blurSigma`              | Flou gaussien, sigma de 0,3 à 100. Une valeur élevée produit un flou plus fort.                              |
| `effects.pixelBlockSize`         | Taille maximale des blocs de pixelisation, entier de 2 à 512 pixels.                                         |

Pour une variante, les opérations s’appliquent après les étapes communes, dans cet ordre : redimensionnement, flou, pixelisation. Le nom par défaut est `image`. Utiliser des noms distincts pour sortir plusieurs variantes d’un même format, par exemple `hero.webp` et `compact.webp`. JPEG utilise l’extension `.jpg`. WebP, AVIF et JPEG acceptent une qualité de 1 à 100, respectivement 85, 65 et 85 par défaut. PNG accepte un `compressionLevel` de 0 à 9, avec 6 par défaut. JPEG aplatit la transparence sur `background`, blanc par défaut.

Une clé inconnue, une étape mal placée ou une valeur invalide interrompt le démarrage avec le chemin du champ concerné, par exemple `pipelines.photos.steps[1].width`. Si un encodeur échoue, le service retire les variantes temporaires puis réessaie selon le budget. Lorsque le budget est épuisé, il conserve l’original et son diagnostic dans `failed/`.

### Moteur séquentiel à branches

`watch --config` peut exécuter une recette YAML v1 sous forme de graphe
interne pendant la qualification du moteur.

```yaml
settings:
  pipelineEngine: graph
```

Le moteur calcule les étapes communes une fois puis exécute une branche
par variante dans l’ordre déclaré. Les variantes responsive et le
manifeste sont publiés avec le lot complet. La valeur par défaut
`pipelineEngine: linear` sélectionne le moteur de référence. Les deux
valeurs utilisent les mêmes étapes et les mêmes options d’export.

Depuis la racine du projet, utilise la
[recette d’exemple](../examples/pipeline-graph.yaml) après compilation.

### Recette conservée par job

Au démarrage, PixelFlow fige les étapes YAML et leurs valeurs par défaut,
le moteur choisi, ainsi que les fichiers utilisés pour le filigrane, le fond,
BEN2 ou UltraFace. Les ressources référencées doivent être valides avant
l’ouverture des dossiers surveillés et de l’API HTTP.

Chaque nouveau job conserve cette recette lors des reprises, y compris
après un redémarrage avec un nouveau YAML. La commande `admin retry`
reprend la recette du job d’origine.

Sauvegarde le répertoire `recipes/` avec le journal dans
`settings.stateDirectory`. Plusieurs recettes peuvent partager une même
copie de ressource. Les copies sont conservées sur disque pour permettre
les relances. Avant la première activation, termine les anciens jobs
avec leur configuration d’origine. Si un ancien job sans recette reste
à traiter, PixelFlow signale que sa recette d’origine est inconnue et
utilise celle du service.

### Rechargement à chaud du YAML

Enregistre le YAML pendant que le service tourne pour modifier les étapes,
le moteur, le répertoire source des modèles ou le cache BEN2. Par exemple,
supprime `settings.maskCache` pour désactiver le cache des masques. Une fois
le fichier stabilisé, PixelFlow prépare les recettes et leurs ressources,
puis les active ensemble. Les nouveaux dépôts et envois HTTP utilisent les
recettes activées. Les dossiers et envois déjà admis gardent leur recette et
leurs sorties prévues.

Pour remplacer le fichier en une seule opération, écris le nouveau YAML dans
le même dossier, puis renomme-le sur le fichier surveillé. Si le fichier est
illisible ou qu’une recette ne peut pas être préparée, PixelFlow journalise
l’erreur et garde la configuration active. Enregistre à nouveau le YAML
après avoir corrigé l’erreur ou remplacé un modèle, un fond ou un filigrane.

Un redémarrage est requis pour ajouter, supprimer ou renommer un pipeline,
modifier les dossiers, le répertoire d’état, les réglages HTTP, la concurrence,
la stabilité des dépôts, le budget de relances, l’intervalle de scan ou le
niveau de journalisation.

### Cache des masques BEN2

Ajoute `settings.maskCache` pour réutiliser le détourage d’un job à
l’autre. Par exemple, la même image exportée en WebP à deux qualités
différentes peut utiliser le même masque. Chaque job publie son lot.

```yaml
settings:
  maskCache:
    maxBytes: 268435456
    maxAgeSeconds: 604800
```

`maskCache: {}` active les valeurs de l’exemple, soit 256 Mio et sept jours.
Les masques sont stockés sous `cache/ben2/` dans `settings.stateDirectory`.
Le cache accepte jusqu’à 4 096 entrées. Il supprime les entrées expirées à
la première utilisation et lors des insertions. Les masques les plus
anciens laissent la place aux nouveaux quand une limite est atteinte.
L’âge est calculé depuis l’écriture.

PixelFlow recalcule les entrées invalides. Un masque trop grand pour le
budget est utilisé directement. Une erreur d’accès au cache est journalisée
et le traitement reprend via BEN2. Après avoir préparé une nouvelle version
du modèle, enregistre le YAML pour qu’il soit relu. La version du modèle
et son empreinte sont conservées pour les jobs déjà admis.

### Ombre portée

L’étape `drop-shadow` compose une ombre derrière l’image courante en
utilisant son canal alpha. Pour suivre la silhouette d’un sujet, utilise une
image transparente ou place cette étape après le détourage et le recadrage.
Sur une image opaque, l’ombre suit le rectangle de l’image.

```yaml
steps:
  - type: drop-shadow
    offsetX: 0
    offsetY: 8
    sigma: 8
    opacity: 0.35
    color: "#000000"
  - type: export
    variants:
      - { format: webp }
```

Les valeurs de l’exemple sont les valeurs par défaut. Les décalages
`offsetX` et `offsetY` sont des entiers signés en pixels. Les valeurs
positives déplacent l’ombre vers la droite ou le bas. `sigma` règle le
flou gaussien entre 0,3 et 100 px. Utilise `sigma: 0` pour un bord net.
`opacity` est comprise entre 0 et 1. À 0, le cadre est conservé tel quel.

Le cadre s’agrandit pour accueillir le décalage et le halo. Le pipeline
signale une erreur si le résultat dépasse 16 383 px sur un côté ou
64 millions de pixels.

### Composition du fond

L’étape `compose-background` place un fond derrière l’image courante et
conserve la taille du cadre. Place-la après le détourage et le recadrage,
ainsi qu’après `drop-shadow` si l’ombre doit apparaître sur le fond.

```yaml
- type: compose-background
  background: { type: color, color: "#F4F1EB" }
```

Pour utiliser une image de fond, indique le chemin d’un JPEG, PNG ou WebP
relatif au fichier YAML.

```yaml
- type: compose-background
  background:
    type: image
    image: ./fonds/studio.jpg
    fit: cover
```

`cover`, le réglage par défaut, remplit le cadre en recadrant l’image de
fond au centre si nécessaire. `contain` centre l’image de fond entière
et laisse les marges libres transparentes. Les deux modes conservent les
proportions du fond et appliquent son orientation EXIF. Le fond reste
visible à travers les pixels semi-transparents du sujet.

### Correction colorimétrique

`color-correction` règle la luminosité, le contraste et la saturation
du cadre courant. Les trois réglages sont des multiplicateurs entre 0 et 2.
Une valeur omise vaut 1 et laisse le réglage neutre.

```yaml
- type: color-correction
  brightness: 1.05
  contrast: 1.15
  saturation: 0.9
```

Le traitement ajuste la saturation, puis le contraste autour du gris
moyen, puis la luminosité. `saturation: 0` donne une image en niveaux de
gris. Les dimensions et le canal alpha sont conservés. Place cette étape
avant `compose-background` pour corriger le sujet seul, ou après pour
corriger le rendu composé.

### Cadrage guidé par un visage

`face-crop` recadre l’image autour du visage détecté avec le meilleur score
au-dessus du seuil. Place `normalize` avant le cadrage pour appliquer
l’orientation EXIF de la source. Pour garder le ratio final, place les
autres réglages de cadrage avant cette étape.

```yaml
- type: normalize
- type: face-crop
  aspectRatio: "4:5"
  padding: 0.5
  threshold: 0.7
  fallback: center
  background: transparent
```

Les valeurs montrées pour `face-crop` sont les valeurs par défaut. La marge
`padding` est une proportion de la boîte du visage, appliquée de chaque côté.
Le recadrage utilise les pixels à leur résolution d’origine. Si le cadrage
dépasse l’image, la couleur `background` complète le cadre.

Sans visage détecté, `fallback: center` prend le plus grand recadrage centré
au ratio demandé qui tient dans l’image et respecte les limites du moteur.
Si le ratio exige un cadre plus grand que l’image, le cadre est complété.
`fallback: keep` garde le cadre d’origine.

Avant le premier démarrage, prépare le modèle UltraFace RFB-320 sur une
machine connectée.

```sh
corepack pnpm model:prepare:ultraface ./models
```

Passe à la commande le même répertoire que celui défini dans
`settings.modelCache`. Le chemin de la commande est relatif au dossier
courant. Dans le YAML, il est relatif au fichier de configuration.
Le script vérifie le SHA-256 du fichier `ultraface/version-RFB-320.onnx`
et télécharge le modèle s’il manque. Un fichier existant dont l’empreinte
est incorrecte est signalé et conservé. Le service vérifie à nouveau le
fichier au démarrage et l’inférence sur CPU fonctionne hors ligne.
[Fiche UltraFace](https://github.com/onnx/models/tree/main/validated/vision/body_analysis/ultraface)

### Zone réservée au texte

`reserve-text-area` crée un cadre au ratio demandé avec une bande libre sur
un côté. Le sujet est centré dans le reste du cadre à sa résolution d’origine.

```yaml
- type: reserve-text-area
  aspectRatio: "4:5"
  side: left
  fraction: 0.33
  background: "#F4F1EB"
```

`side` accepte `left`, `right`, `top` ou `bottom`. `fraction` est une
proportion strictement comprise entre 0 et 1, mesurée sur la largeur pour
une bande latérale et sur la hauteur pour une bande horizontale. La bande
est arrondie au pixel supérieur. Par défaut, le ratio est `4:5`, la bande
occupe un tiers à gauche et le fond est transparent.

Sur une image détourée, chaque pixel d’alpha non nul fait partie du sujet.
Un cadre opaque ou entièrement transparent est utilisé dans son intégralité.
Place cette étape après le détourage ou l’ombre portée, et avant une
éventuelle composition de fond. Un recadrage ultérieur peut déplacer la
bande. Si aucun cadre compatible ne respecte les limites du moteur, le
pipeline signale une erreur avant l’export.

### Métadonnées des variantes

Les exports WebP, AVIF, PNG et JPEG retirent les métadonnées de la source,
dont l’EXIF et ses coordonnées GPS, l’IPTC, le XMP et le profil ICC intégré.
Ajoute `normalize` en première étape pour appliquer l’orientation EXIF aux
pixels avant l’export. L’original archivé conserve ses métadonnées.

Le champ `metadata` s’applique à chaque entrée de `export.variants`.
`copyright`, la valeur par défaut, écrit la mention configurée par l’étape
`copyright` dans le champ XMP `dc:rights`. En l’absence de cette étape,
PixelFlow écrit le crédit « Processed with PixelFlow » dans la description
XMP `dc:description`. `metadata: strip` retire le copyright et le crédit
logiciel. Le filigrane reste intégré aux pixels.

```yaml
- type: export
  variants:
    - { format: webp, name: signature, metadata: copyright }
    - { format: webp, name: public, metadata: strip }
```

### Manifeste d’export

Ajoute `manifest: true` à l’étape terminale `export` pour publier un fichier
`manifest.json` avec les variantes. Par défaut, le manifeste est désactivé.

```yaml
- type: export
  manifest: true
  variants:
    - { format: webp, name: hero, widths: [320, 640] }
```

Le manifeste contient une version de schéma et la liste `files`. Chaque fichier y
figure avec son nom relatif au lot et son poids exact en octets. Les entrées
`image` ajoutent les dimensions encodées en pixels. Les entrées `srcset`
désignent les fichiers texte qui relient les images responsive à leurs largeurs.

```json
{
  "version": 1,
  "files": [
    { "kind": "image", "name": "hero@320w.webp", "bytes": 8290, "width": 320, "height": 240 },
    { "kind": "image", "name": "hero@640w.webp", "bytes": 21130, "width": 640, "height": 480 },
    { "kind": "srcset", "name": "hero.webp.srcset", "bytes": 41 }
  ]
}
```

Avec l’API HTTP, le reçu `202` annonce le lien du manifeste. Le fichier devient
téléchargeable à l’adresse `/jobs/{jobId}/outputs/manifest.json` dès la
publication du lot. Si l’encodage d’une variante ou l’écriture du manifeste
échoue, le lot entier suit le parcours habituel de nouvelle tentative et
de quarantaine.

### Aperçu WebP avec l’étape `lqip`

Ajoute une étape `lqip` avant `export` pour produire `lqip.webp` à partir de
l’image courante. L’aperçu conserve les proportions et la transparence de
l’image à cette étape. Les dimensions sont des maximums et les petites images
gardent leur taille.

| Option    | Valeur par défaut | Plage                    |
| --------- | ----------------- | ------------------------ |
| `width`   | 24                | Entier de 1 à 128 pixels |
| `height`  | 24                | Entier de 1 à 128 pixels |
| `quality` | 35                | Entier de 1 à 100        |

Une recette accepte une seule étape `lqip`. Lorsque cette étape est présente,
elle réserve le nom de sortie `lqip.webp`. L’aperçu reprend la mention XMP en
vigueur au moment où il est généré. Avec `manifest: true`, le manifeste
inclut son poids et ses dimensions. L’API HTTP annonce le lien dans le
reçu `202` et rend le fichier téléchargeable à
`/jobs/{jobId}/outputs/lqip.webp` dès la publication du lot.

### Aperçus ThumbHash

Ajoute `preview: thumbhash` à un export dont le manifeste est activé.
Chaque entrée `image` du manifeste reçoit un objet `preview` avec
`algorithm: "thumbhash"` et `value`, qui contient les octets ThumbHash
en Base64. Les entrées `srcset` conservent leurs champs habituels.

```yaml
- type: export
  manifest: true
  preview: thumbhash
  variants:
    - { format: webp, name: hero, widths: [320, 640] }
```

PixelFlow échantillonne chaque fichier encodé à 100 px au plus sur le grand
côté et conserve ses proportions. Un WebP transparent conserve un aperçu
avec transparence et un JPEG aplati donne un aperçu opaque. Le client décode
la valeur Base64 en octets, puis les passe à un décodeur ThumbHash pour
afficher l’aperçu pendant le chargement de l’image.
[Format ThumbHash](https://evanw.github.io/thumbhash/)

### Palette des couleurs dominantes

Ajoute `palette` à un export avec `manifest: true`. L’option `colors` fixe le
nombre maximal de couleurs entre 1 et 16. Avec `palette: {}`, la limite est de 5.

```yaml
- type: export
  manifest: true
  palette: { colors: 4, format: oklch }
  variants:
    - { format: webp, name: hero, widths: [320, 640] }
```

Chaque entrée `image` reçoit un tableau `palette` de couleurs sRGB classées de
la plus à la moins présente. `format` choisit la notation CSS dans le
manifeste. Le classement des couleurs reste le même dans chaque format.

| `format`           | Exemple                        |
| ------------------ | ------------------------------ |
| `hex` (par défaut) | `#FF0000`                      |
| `rgb`              | `rgb(255 0 0)`                 |
| `hsl`              | `hsl(0 100% 50%)`              |
| `oklch`            | `oklch(0.62796 0.25768 29.23)` |

En `oklch`, les couleurs neutres utilisent une chroma de `0` et une teinte
`none`. [CSS Color 4](https://www.w3.org/TR/css-color-4/#specifying-oklab-oklch)

L’analyse part du fichier encodé. Elle groupe les couleurs proches, ignore les
pixels entièrement transparents et pondère les autres par leur opacité. Une
image entièrement transparente donne un tableau vide. L’option peut être
combinée à `preview: thumbhash` dans le même export.

### Budget WebP et variantes responsive

```yaml
- type: export
  variants:
    - format: webp
      name: hero
      widths: [320, 640, 1920]
      quality: 85
      budget:
        maxBytes: 120000
        minQuality: 20
```

- `budget.maxBytes` fixe le poids maximal en octets pour chaque WebP,
  métadonnées XMP comprises. L’encodeur essaie d’abord `quality`, puis réduit
  la qualité dans la plage autorisée, avec au plus neuf encodages par fichier.
  `minQuality` vaut 1 par défaut et doit être inférieur ou égal à `quality`.
  Si l’encodage à la qualité minimale dépasse le budget, la variante échoue
  et le lot suit les règles ordinaires de nouvelle tentative et de quarantaine.
- `widths` accepte jusqu’à 12 largeurs par variante, pour tous les formats
  d’export. Choisis entre `widths` et `resize` dans une même variante. Chaque
  largeur est plafonnée à celle de l’image après les étapes communes. Les
  largeurs identiques sont fusionnées au sein de la variante.
- Sur une image de 800 px de large, l’exemple produit `hero@320w.webp`,
  `hero@640w.webp`, `hero@800w.webp` et `hero.webp.srcset`. Le fichier
  `.srcset` contient les noms relatifs et leurs largeurs encodées. Si la page
  HTML se trouve ailleurs, préfixe les noms avec l’URL du répertoire des images.
- Pour une variante responsive, le reçu HTTP annonce le lien du fichier
  `.srcset`. Après publication, le suivi liste aussi les images effectivement
  produites. Le fichier `.srcset` et ses images sont publiés ensemble.

#### Un aperçu LQIP par largeur

Ajoute `lqip: true` à une variante qui définit `widths`.

```yaml
- type: export
  manifest: true
  variants:
    - { format: webp, name: hero, widths: [320, 640, 1280], lqip: true }
```

Pour une source de 800 px, le rendu publie trois aperçus, par exemple
`hero@800w.webp.lqip.webp` pour `hero@800w.webp`. Chaque aperçu est produit à
partir du fichier encodé correspondant. Le WebP à qualité 35 tient dans une
boîte de 24 × 24 pixels et conserve les proportions sans agrandissement.

Le manifeste facultatif relie chaque variante à son aperçu par le champ
`lqip` et décrit le fichier d’aperçu dans une entrée image. Le `.srcset`
référence les images principales. Les aperçus figurent dans les sorties
HTTP après publication. Pour l’admission d’une recette inline ou avec
surcharges, chaque largeur demandée compte pour deux fichiers avec
`lqip: true`, avant le plafonnement des largeurs à celle de la source.

Conserver le même répertoire d’état et les mêmes chemins de pipeline tant que des jobs sont en cours. Les tentatives reprises utilisent la recette associée à leur admission. Exécuter un seul service par arborescence de données et par répertoire d’état. [Décision de persistance](adr/0007-durable-watch-jobs.md) · [Recettes persistantes](adr/0029-durable-job-recipes.md)

## Copyright et filigrane

Ajouter ces étapes avant `export`, après les recadrages et redimensionnements communs.

```yaml
- type: copyright
  text: "© 2026 Atelier Exemple"
- type: watermark
  image: ./logo.png
  position: bottom-right
  widthRatio: 0.2
  opacity: 0.8
  margin: 12
```

- `copyright` ajoute la mention dans le champ XMP `dc:rights` de chaque variante PNG, WebP, JPEG ou AVIF. Elle reste disponible après les transformations. Si plusieurs mentions sont configurées, la dernière s’applique.
- `watermark` incruste un logo PNG, WebP ou JPEG. Le chemin est relatif au fichier YAML. Les positions possibles sont `top-left`, `top-right`, `bottom-left`, `bottom-right` et `center`. La largeur relative est strictement positive, au plus `1`. L’opacité va de `0` à `1` et la marge est exprimée en pixels. Les valeurs montrées sont celles par défaut. Le logo conserve ses proportions et sa transparence, et son cadre s’adapte aux petites images.
- Les redimensionnements et effets propres aux variantes s’appliquent ensuite à l’image filigranée. Une opacité de `0` désactive le filigrane.

## Recadrage automatique du sujet

Ajouter `auto-crop` après `remove-background` et avant le redimensionnement final. Pour des images déjà transparentes ou prises sur fond blanc, l’étape fonctionne directement après `normalize`.

```yaml
steps:
  - type: normalize
  - type: remove-background
    model: ben2
  - type: auto-crop
    aspectRatio: "4:5"
    padding: 0.1
  - type: resize
    width: 1200
    height: 1500
    fit: inside
  - type: export
    variants:
      - format: webp
```

| Paramètre               | Défaut        | Effet                                                                                                                                                                                                                                                                      |
| ----------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`               | `true`        | Avec `false`, l’étape transmet l’image directement.                                                                                                                                                                                                                        |
| `detectionMode`         | `auto`        | `alpha` détecte le sujet par opacité. `white` le détecte par écart au blanc en ignorant les pixels entièrement transparents. `auto` utilise l’alpha si au moins un pixel est sous le seuil d’opacité. Sinon, il utilise la détection du blanc.                             |
| `alphaThreshold`        | `15`          | Opacité minimale incluse, de 1 à 255. Diminuez-la pour inclure des contours plus diffus dans la détection.                                                                                                                                                                 |
| `colorTolerance`        | `20`          | Tolérance de 0 à 255 par canal RVB. Un pixel est considéré comme blanc si ses trois canaux sont supérieurs ou égaux à `255 - colorTolerance`.                                                                                                                              |
| `aspectRatio`           | `"1:1"`       | Rapport largeur:hauteur donné sous forme de chaîne. Chaque terme est un entier positif de 1 à 99 999. Exemples `"4:5"`, `"16:9"`.                                                                                                                                          |
| `padding`               | `0.1`         | Marge minimale de 0 à 1, commune aux quatre côtés ou définie avec `top`, `right`, `bottom` et `left`. Les côtés omis valent 0,1. Chaque marge est proportionnelle à l’axe correspondant du sujet détecté et arrondie au pixel supérieur.                                   |
| `alignment`             | `center`      | Répartit l’espace vertical supplémentaire après application de la marge minimale. Avec `top`, cet espace est placé sous le sujet. Avec `bottom`, il est placé au-dessus. L’espace horizontal supplémentaire se répartit de part et d’autre du sujet et de ses marges.      |
| `background`            | `transparent` | Couleur des pixels ajoutés hors de l’image d’origine. Accepte `transparent` ou une couleur `"#RRGGBB"`. Le fond déjà présent dans la zone conservée garde ses pixels.                                                                                                      |
| `analysisResolution`    | `1024`        | Nombre maximal de cellules sur le côté long du masque d’analyse, de 1 à 2 048.                                                                                                                                                                                             |
| `removeArtifacts`       | `true`        | Écarte du calcul du cadre les petites composantes isolées. Les pixels d’un artefact situé dans le cadre final restent visibles.                                                                                                                                            |
| `minComponentAreaRatio` | `0.001`       | Surface minimale d’une composante en proportion du masque entier, de 0 à 1. Si aucune composante n’atteint ce seuil, la plus grande est retenue. En cas d’égalité, la première dans l’ordre de lecture est retenue. Avec `0`, toutes les composantes contribuent au cadre. |

Pour définir une marge différente sur chaque côté, remplacer le nombre par un objet. Dans cet exemple, le bas reçoit une marge proportionnelle nulle et l’espace vertical ajouté pour respecter le ratio est placé au-dessus du sujet.

```yaml
- type: auto-crop
  aspectRatio: "1:1"
  alignment: bottom
  padding:
    top: 0.15
    right: 0.05
    bottom: 0
    left: 0.1
```

Une cellule du masque est active dès qu’elle contient un pixel du sujet. Le filtrage examine les composantes connexes en incluant les diagonales et conserve l’union des composantes significatives. Les limites sont reportées dans l’image d’origine avec une cellule de sécurité de chaque côté, même si la marge configurée vaut zéro. Les pixels retenus, y compris semi-transparents, gardent leur résolution et leur opacité.

Une image entièrement transparente ou sans sujet détecté poursuit la pipeline telle quelle. En mode `white`, une zone blanche isolée du sujet peut se confondre avec le fond. Un masque à faible résolution peut fusionner des composantes proches. Les contours diffus sous le seuil d’opacité peuvent être exclus s’ils dépassent la marge de sécurité et le cadre calculé.

Le canevas respecte exactement le ratio demandé en pixels entiers. Si le ratio minimal ou le canevas requis dépasse 16 383 px par côté ou 64 millions de pixels, PixelFlow signale une erreur. Un redimensionnement ultérieur peut arrondir les dimensions au pixel. [Décision d’architecture](adr/0011-auto-crop.md)

## Consulter le journal

Ouvrir `jobs.sqlite` en lecture seule dans un client SQLite. La table `jobs` contient l’état courant, les chemins et le nombre de tentatives. La table `job_attempts` contient le résultat et l’erreur éventuelle de chaque tentative.

```sql
SELECT id, name, status, attempts, last_error, output_path, result_path
FROM jobs
ORDER BY created_at DESC;
```
