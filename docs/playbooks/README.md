# Playbooks PixelFlow

Chaque playbook part d’un besoin concret et s’appuie sur une configuration ou
un exemple exécutable du dépôt. Les chemins détaillés et toutes les options
restent dans la [référence de configuration](../configuration.md).

| Besoin                                                                     | Playbook                                    | Exemple                                                                                                                                                          |
| -------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transformer les images déposées dans un dossier                            | [Dossier surveillé](./dossier-surveille.md) | [`examples/watch-folder.yaml`](../../examples/watch-folder.yaml)                                                                                                 |
| Normaliser une série, aligner un catalogue ou composer une planche-contact | [Collections](./collections.md)             | [`examples/series.yaml`](../../examples/series.yaml), [`catalog.yaml`](../../examples/catalog.yaml), [`contact-sheets.yaml`](../../examples/contact-sheets.yaml) |
| Recevoir une image ou un lot par HTTP                                      | [API HTTP](./api-http.md)                   | [`examples/http-jobs/`](../../examples/http-jobs/)                                                                                                               |
| Répliquer les lots publiés vers un stockage compatible S3                  | [Réplication S3](./s3.md)                   | [`examples/s3-mirror.yaml`](../../examples/s3-mirror.yaml)                                                                                                       |
| Diagnostiquer, annuler ou relancer un job                                  | [Exploitation](./exploitation.md)           | [Guide d’administration](../administration.md)                                                                                                                   |

## Règles communes

- Lance les commandes depuis la racine du dépôt, sauf indication contraire.
- Les chemins relatifs d’un YAML sont résolus depuis le fichier YAML.
- Compile le projet avec `corepack pnpm build` avant d’exécuter les exemples
  locaux.
- N’exécute pas deux instances sur la même arborescence de données et le même
  répertoire d’état.
- Les recettes de ce répertoire n’activent pas toutes les mêmes fonctions :
  vérifie leurs prérequis, en particulier le cache de modèles et l’accès S3.

La [mise en place](../mise-en-place.md) couvre l’installation et le premier
traitement. L’[index des exemples](../../examples/README.md) recense aussi les
recettes Docker et HTTP.
