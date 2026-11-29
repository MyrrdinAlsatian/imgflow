# Protocole de mesure

## Référence avant la V0.2

Mesures du 29 novembre 2026 sur le commit `e3cf47c`, Windows x64, Ryzen 7 3700X, 31,9 Gio de RAM, Node 24.14.0, pnpm 10.34.9, Sharp 0.35.5 et libvips 8.18.7.

### Rendu de deux variantes sans IA

Le renderer v1 lit `tests/fixtures/oriented.jpg` (80 × 40, orientation EXIF 6, SHA-256 `e4c581b6514ce0d14c356a9a7c75fa0d2a5c212e4c0c7fc01530351cf991088a`), exécute `normalize` et écrit un WebP qualité 85 et un PNG compression 6. Les deux fichiers orientés font 40 × 80, respectivement 182 et 230 octets. Un processus, un rendu de préchauffage, puis trois séries de vingt rendus séquentiels dans le même répertoire temporaire. Le chronomètre entoure l’appel à `createPipelineRenderer(steps)(input, staging)` avec le renderer construit une fois. Les percentiles utilisent les rangs 10 et 19 après tri des vingt durées. Le débit divise vingt jobs par la somme des durées. Le pic RSS est cumulatif pour le processus (`process.resourceUsage().maxRSS`).

| Série | p50      | p95      | Jobs/min | Pic RSS (Kio) |
| ----- | -------- | -------- | -------- | ------------- |
| 1     | 14,80 ms | 15,73 ms | 4 036    | 74 732        |
| 2     | 14,24 ms | 15,28 ms | 4 182    | 75 164        |
| 3     | 14,83 ms | 16,04 ms | 4 006    | 76 592        |

Cette mesure isole le rendu sur une petite fixture en cache disque chaud. Le délai de stabilité, la file, la validation HTTP, SQLite et la publication s’ajoutent au temps mesuré dans un service en fonctionnement. Pour choisir la concurrence en production, mesurer ces coûts sur le corpus Linux décrit dans le [plan mémoire](../plans/001-borner-concurrence-memoire.md). Les mesures BEN2 plus bas proviennent de la validation dédiée antérieure.

### Couverture et état des vérifications

La suite ordinaire `corepack pnpm test` passe **59 tests dans 11 fichiers**. Les tests couvrent le démarrage, la conversion, le YAML et les quatre encodeurs, le cadrage, le branding, les dossiers surveillés, la santé du service, les reprises, l’administration et HTTP. Deux cas de référence pour le graphe sont déjà présents : échec du deuxième encodeur avec nettoyage complet du staging, puis reprise d’un lot publié sans duplication. Les tests HTTP vérifient notamment le téléchargement après admission et le suivi après redémarrage.

Un second passage des 59 tests avec le collecteur V8 de Node 24 relève **95,27 % des lignes, 78,90 % des branches et 94,04 % des fonctions** des modules TypeScript exécutables de `src/` chargés par la suite. La couverture de branches atteint 75 % dans `sharp-pipeline.ts`, 77,78 % dans `job-http.ts` et 66,32 % dans `watch-files.ts`. Les cas d’échec de l’encodage et de la reprise sur disque méritent donc une attention particulière pendant la migration.

Pour reproduire cette mesure sans dépendance supplémentaire, lancer Vitest depuis un test parent `node --test --experimental-test-coverage --test-coverage-include="**/src/**/*.ts"`. Dans ce test, exécuter `node node_modules/vitest/vitest.mjs run --configLoader native --config <configuration-temporaire.mjs>` depuis la racine du projet. La configuration de mesure fixe `test.experimental.viteModuleRunner` et `test.experimental.nodeLoader` à `false`, active `test.globals` et déclare un fichier `test.setupFiles` qui importe `takeCoverage` de `node:v8` et appelle `afterAll(() => takeCoverage())`. Cette dernière étape enregistre les compteurs de chaque worker avant sa fermeture. Reprendre le même filtre et la même méthode pour comparer deux versions.

Sur Windows, la CLI valide les sept fichiers de `docker/examples/`. Format, typage, build et démarrage du JavaScript compilé passent. Le contrôle complet `corepack pnpm check` s’arrête sur 343 diagnostics de lint dans le code existant, entre autres sur `require-readable-spacing` et `no-unknown-parameters`. Les étapes suivantes ont été lancées séparément. Les mesures Linux en conteneur sous 6 Gio et la qualité du détourage sur un corpus annoté restent ouvertes.

## Reproduire le test BEN2

```sh
corepack pnpm model:prepare
corepack pnpm bench:ben2 chemin/vers/image.png
```

Le script mesure l’ouverture de la session, puis une première conversion à froid et trois conversions à chaud de la même image, en séquence. Il rapporte pour chacune le temps de la pipeline de masque (prétraitement, inférence et remise à l’échelle), le temps de conversion WebP, la taille de sortie et le pic RSS du processus. Le second argument sélectionne le répertoire du cache. [Révision du modèle](adr/0005-local-ben2.md)

## Premier essai sur CPU Windows x64

Node 24.14.0, AMD Ryzen 7 3700X (16 CPU logiques), ONNX Runtime Node 1.30.0, quatre threads intra-op. Ouverture de la session en **1,60 s**. Pic RSS du processus après quatre conversions de **4,42 Gio** (4 637 872 Kio). L’accès réseau par `fetch` était désactivé pendant le test.

La photo NASA d’Eileen Collins (512 × 512) provient du fichier `skimage/data/astronaut.png` de scikit-image v0.25.2. Son SHA-256 est `88431cd9653ccd539741b555fb0a46b61558b301d4110412b5bc28b5e3ea6cb5`. Chaque sortie pèse 41 964 octets. [Fichier source](https://github.com/scikit-image/scikit-image/blob/v0.25.2/skimage/data/astronaut.png) · [Provenance et droits](https://scikit-image.org/docs/0.25.x/api/skimage.data.html#skimage.data.astronaut)

| Conversion | Pipeline du masque | Conversion WebP complète |
| ---------- | ------------------ | ------------------------ |
| À froid    | 11,016 s           | 11,092 s                 |
| À chaud 1  | 11,015 s           | 11,092 s                 |
| À chaud 2  | 10,604 s           | 10,682 s                 |
| À chaud 3  | 10,428 s           | 10,505 s                 |

Le dossier surveillé compilé a produit un WebP RGBA 512 × 512 et une archive identique à la source. L’alpha décodé vaut 0 au point de fond (10, 10) et 254 au point du sujet (220, 100). L’image de référence ne fournit pas de masque annoté. Un essai d’inférence hors ligne passe également sur Linux CPU avec la fixture du dépôt; la qualité sur corpus et le pic RSS à froid restent à mesurer.

## Conditions reproductibles

1. Décrire CPU, nombre de cœurs disponibles, RAM, OS, architecture, versions de Node et des dépendances, configuration de la pipeline et concurrence. Pour l’IA, noter le backend, la précision, la révision, la somme SHA-256 du modèle et les limites mémoire du processus ou conteneur.
2. Constituer un corpus réutilisable avec droits documentés. Enregistrer format, dimensions, taille et somme de contrôle de chaque image. Inclure images orientées par EXIF, grands fichiers, portraits aux contours fins et fonds proches du sujet. Réserver les entrées corrompues à la mesure des échecs.
3. Préparer le modèle localement, désactiver tout accès distant et travailler sur des copies. Faire une série à froid après redémarrage du processus. Distinguer ouverture de session, chargement du modèle et première image. Puis préchauffer sur une image exclue des mesures et réutiliser la session.

## Mesurer la concurrence du watcher pour ENG-01

`bench:watch` lance le service dans un répertoire temporaire avec un lot
de copies de la même image présentes au démarrage. Le scénario `ben2`
exécute le détourage à concurrence un. Le scénario `sharp` applique une
correction colorimétrique à la résolution source. Tous deux exportent
un WebP et un aperçu JPEG. Utilise `--engine linear` ou `--engine graph`
pour comparer les moteurs sur le même lot.

Sur Linux avec systemd et le contrôleur mémoire cgroup v2, prépare le
modèle local et lance chaque lot sous une limite de 6 Gio sans swap.
[Unités temporaires systemd](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html) · [Limites mémoire systemd](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html#MemoryMax=bytes)

```sh
corepack pnpm model:prepare ./models

systemd-run --user --scope --quiet --unit=pixelflow-bench-ben2 \
  -p MemoryMax=6G -p MemorySwapMax=0 \
  corepack pnpm --silent bench:watch --scenario ben2 --model-cache ./models \
  --engine graph --concurrency 1 --jobs 4 --input ./corpus/portrait.jpg > ben2-graph-1.json

systemd-run --user --scope --quiet --unit=pixelflow-bench-sharp \
  -p MemoryMax=6G -p MemorySwapMax=0 \
  corepack pnpm --silent bench:watch --scenario sharp \
  --engine graph --concurrency 1 --jobs 4 --input ./corpus/large-63mp.png > sharp-graph-1.json
```

Choisis une image proche de 64 Mpx pour `sharp`. Répète chaque
configuration au moins trois fois, en changeant le nom du rapport.
Augmente progressivement la concurrence du scénario `sharp` et
applique le seuil de 4,5 Gio RSS du plan mémoire. Conserve le même
nombre de jobs et le même fichier pour comparer les moteurs.

Le rapport JSON indique le matériel, les versions, le scénario,
l’empreinte de l’image, le pic RSS du processus et les temps par job.
`queueMs` commence à l’admission dans SQLite. `processingMs` couvre
la tentative et la publication. `toPublicationMs` part du lot de
dépôts disponible et inclut le démarrage du service. Conserve aussi
le code de sortie et les événements OOM du cgroup en cas d’interruption.
Le chemin temporaire est écrit sur stderr avant le lancement du watcher.
Vérifie la limite effective pendant l’essai avec
`systemctl --user show pixelflow-bench-sharp.scope -p EffectiveMemoryMax`
ou avec l’unité BEN2 correspondante.
Les mesures de ce protocole sur Linux restent à consigner.

Essais de fonctionnement sous Windows x64, Node 24.14.0, Ryzen 7 3700X,
avec le moteur `graph` et une concurrence de 1.

| Scénario | Lot                                          | Pic RSS       |
| -------- | -------------------------------------------- | ------------- |
| Sharp    | Un PNG synthétique de 7 900 × 8 000 px       | 1 081 992 Kio |
| BEN2     | Deux copies de `tests/fixtures/oriented.jpg` | 4 598 904 Kio |

## Exécution et compte rendu

- Commencer avec un seul job. Rejouer le même corpus avec les mêmes temps d’arrivée et la même concurrence pour chaque configuration. Répéter au moins trois fois et publier le nombre d’images et de répétitions. Mesurer séparément une montée en charge destinée à estimer le débit maximal.
- Chronométrer l’attente en file, le traitement et le délai du dépôt prêt jusqu’à la publication. Rapporter les latences p50 et p95 **à charge égale**, le débit en images par minute, les erreurs et les tailles de sortie. Pour un petit échantillon, joindre les durées individuelles.
- Mesurer le pic RSS du processus avec le système d’exploitation et consigner l’outil utilisé. Inclure le modèle, les tampons d’image et les allocations natives. Sur une limite mémoire définie, vérifier le devenir du job et de l’original en cas d’arrêt.
- Pour le détourage, vérifier les dimensions et le canal alpha sur fonds clair et sombre. Avec des masques de référence, mesurer l’erreur absolue moyenne de l’alpha et inspecter cheveux, bords fins et zones semi-transparentes. Conserver les sorties représentatives avec la révision du modèle.
- Livrer les données brutes, les conditions et les commandes avec les résultats. Comparer les configurations à sortie et qualité comparables. Définir les seuils d’acceptation sur le matériel Linux cible avant de retenir un modèle.
