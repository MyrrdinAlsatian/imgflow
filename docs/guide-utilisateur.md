# Guide utilisateur

Pour construire une recette image pas à pas, consulte le
[guide très simple des étapes](./guide-des-etapes.md). Il explique l'ordre
conseillé, les choix de cadrage et plusieurs usages de ThumbHash.

PixelFlow transforme des images fixes, surveille des dossiers et peut recevoir
des traitements par HTTP. Ce guide aide à choisir le parcours, déposer les
fichiers correctement et retrouver le résultat.

## Choisir un parcours

| Besoin                                               | Parcours                                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Convertir une image maintenant                       | Commande [`process`](../README.md#utiliser-le-traitement-local).                                |
| Transformer automatiquement les nouveaux fichiers    | Dossier surveillé et pipeline YAML; voir le [playbook dédié](./playbooks/dossier-surveille.md). |
| Uniformiser plusieurs images ou aligner un catalogue | Traitement par lot; voir le [playbook collections](./playbooks/collections.md).                 |
| Recevoir des images depuis une application           | API asynchrone; voir le [playbook HTTP](./playbooks/api-http.md).                               |
| Copier les résultats vers un stockage objet          | Réplication S3 facultative; voir le [playbook S3](./playbooks/s3.md).                           |

Pour une première installation, commence par le [tutoriel de mise en place](./mise-en-place.md).

## Préparer les images

Les entrées sont des images fixes JPEG, PNG ou WebP. Une vidéo doit être
représentée par une image de couverture; PixelFlow ne traite pas la vidéo
elle-même.

Pour un dossier surveillé :

1. Dépose les fichiers directement dans le dossier `watch` configuré, pas dans
   un sous-dossier.
2. Pendant une copie longue, écris d’abord sous un nom terminé par `.part` ou
   `.tmp`, puis renomme le fichier quand la copie est terminée.
3. Vérifie les journaux si le fichier n’est pas pris en charge.

Les noms cachés, liens symboliques et fichiers dans des sous-dossiers sont
ignorés. PixelFlow observe aussi la stabilité des dépôts; une période sans
changement ne garantit pas qu’un producteur en pause a fini sa copie.

## Retrouver les résultats

Un pipeline surveillé publie un dossier par job sous son chemin `output`. Les
noms des variantes dépendent de la recette. Le lot complet n’est publié qu’une
fois les variantes prêtes.

| Résultat                              | Emplacement                                                       |
| ------------------------------------- | ----------------------------------------------------------------- |
| Variantes publiées                    | `output/<id-du-job>/`                                             |
| Original d’un traitement réussi       | `archive/<id-du-job>/`                                            |
| Original d’un échec et son diagnostic | `failed/<id-du-job>/original/` et `failed/<id-du-job>/error.json` |
| Travail pris en charge ou en cours    | `processing/<id-du-job>/`                                         |

La commande `process` conserve l’original à son emplacement et écrit le WebP
au chemin demandé. Les traitements par lot gardent également leurs sources;
leur manifeste décrit les images réussies et celles qui ont échoué.

## Consulter un job

Pour un service lancé depuis le dépôt, les commandes d’administration lisent
le journal configuré :

```sh
node dist/main.js admin jobs --config ./examples/watch-folder.yaml --limit 10
node dist/main.js admin job "$JOB_ID" --config ./examples/watch-folder.yaml
```

Dans le conteneur Docker, utilise le chemin de configuration visible dans le
conteneur :

```sh
docker compose exec -T pixelflow \
  node /app/dist/main.js admin jobs \
  --config /etc/pixelflow/pipelines.yaml
```

Le suivi d’un job indique son état, ses tentatives et son diagnostic. Les
sorties HTTP deviennent téléchargeables dès l’état `published`; l’archivage
de l’original peut encore être en cours. Les états finaux d’un job HTTP sont
`completed`, `failed` et `cancelled`.

## En cas de problème

| Symptôme                         | Vérification                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Le fichier reste dans `input/`   | Vérifie qu’il est directement dans le dossier surveillé, complet, non caché et au format accepté. Consulte les journaux et la durée de stabilité configurée. |
| Le fichier arrive dans `failed/` | Lis `error.json`, puis inspecte le job avec `admin job`. L’original est conservé.                                                                            |
| BEN2 ou UltraFace ne démarre pas | Vérifie le cache local et `settings.modelCache`; aucun téléchargement n’est fait par le traitement hors ligne.                                               |
| Le conteneur est `unhealthy`     | Consulte `docker compose logs` et le détail du healthcheck dans le [guide de déploiement](./deployment.md).                                                  |
| Une sortie existe déjà           | Choisis un nouveau chemin. PixelFlow ne remplace pas une sortie existante.                                                                                   |

Un job de dossier surveillé peut être relancé avec son identifiant. Le
[playbook d’exploitation](./playbooks/exploitation.md) décrit les commandes de
consultation, d’annulation et de relance. Les lots HTTP ont leur propre route
de suivi et repartent des fichiers admis par le service.

## Accès HTTP et sauvegardes

Par défaut, l’API écoute sur `127.0.0.1`. Une écoute sur toutes les interfaces
nécessite `PIXELFLOW_HTTP_TOKEN`; chaque requête doit alors fournir un jeton
Bearer. Pour un accès distant, configure HTTPS sur un proxy inverse et ne
publie pas directement le port sans contrôle d’accès.

Pour sauvegarder une installation, arrête le service et conserve ensemble le
répertoire de données, l’état SQLite, les recettes persistées, le cache des
modèles utilisé et le YAML actif. La [procédure Docker](./deployment.md)
détaille les montages et la reprise.

## Capacités et limites à connaître

- Les pipelines peuvent normaliser, recadrer, redimensionner, composer un
  arrière-plan, appliquer des effets et exporter plusieurs variantes.
- BEN2 et UltraFace s’exécutent localement sur CPU lorsqu’ils sont configurés;
  leur cache doit être préparé à l’avance.
- Les fichiers exportés sont distincts des originaux archivés. Une erreur de
  traitement ne doit pas faire disparaître la source.
- Les options, limites et formats précis sont décrits dans la
  [référence YAML et HTTP](./configuration.md).
