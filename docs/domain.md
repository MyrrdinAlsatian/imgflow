# Domaine

Ce vocabulaire sert à définir les comportements à tester. Les types et règles déjà implémentés vivent dans [`src/domain/`](../src/domain/) : [pipelines et variantes](../src/domain/image-pipeline.ts), [bornes d’image](../src/domain/image.ts), [statuts et reprise des jobs](../src/domain/job.ts).

| Concept                              | Sens dans PixelFlow                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `WatchFolder`                        | Source de fichiers associée à une définition de pipeline et à des destinations.                                     |
| `ImageAsset`                         | Original identifié dont les octets sont conservés au cours du traitement.                                           |
| `PipelineDefinition`                 | Description validée et ordonnée des étapes et variantes attendues.                                                  |
| `Pipeline`, `ProcessingStep`         | Exécution de cette définition par composition d’étapes configurées indépendamment.                                  |
| `ProcessingJob`, `JobStatus`         | Suivi d’une prise en charge, de ses tentatives et de son issue. Deux dépôts distincts peuvent partager le même nom. |
| `OutputArtifact`, `ProcessingResult` | Variante publiée et résultat global qui relie le job aux sorties attendues ou à l’erreur.                           |

## Familles de processeurs

La famille décrit le service qu’un processeur rend à l’opérateur. Un processeur a une famille principale et peut réutiliser des opérations d’autres familles. La recette YAML v1 continue de sélectionner ses étapes par `type` et de définir ses sorties dans `export.variants`.

| Famille          | Rôle                                                                               | Capacités actuelles                                                                                              | Évolutions prévues                                                                        |
| ---------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Transform**    | Modifier la géométrie ou les couleurs d’une image.                                 | Orientation (`normalize`), recadrage (`trim`, `auto-crop`), redimensionnement (`resize`), flou et pixellisation. | Correction colorimétrique.                                                                |
| **Composition**  | Positionner des éléments visuels dans un cadre.                                    | Incrustation d’un filigrane (`watermark`).                                                                       | Fond, ombre portée et espace réservé au texte.                                            |
| **Intelligence** | Reconnaître un sujet ou ses repères visuels par inférence.                         | Détourage local BEN2 (`remove-background`).                                                                      | Détection de visages pour guider le cadrage.                                              |
| **Optimization** | Produire les fichiers de diffusion selon un format, un poids ou une largeur cible. | Encodage WebP, AVIF, PNG et JPEG, budget WebP et variantes responsive avec `srcset`.                             | Manifeste des exports et traitements web complémentaires.                                 |
| **Analysis**     | Extraire des informations sur l’image.                                             | Lecture interne des métadonnées de format, dimensions et orientation.                                            | Palette dominante, empreintes visuelles (ThumbHash, BlurHash) et métadonnées à restituer. |
| **Batch**        | Traiter plusieurs images en tenant compte de la collection.                        | —                                                                                                                | Normalisation d’une série, alignement d’un catalogue et génération de planches-contact.   |

Pour un portrait, **Intelligence** localise le visage et **Transform** applique le recadrage. Pour une image responsive, **Transform** calcule les dimensions et redimensionne les pixels, puis **Optimization** encode les variantes selon leur budget. **Batch** intervient lorsqu’un résultat dépend de plusieurs sources, par exemple pour aligner tous les produits d’un catalogue sur une référence commune.

## Invariants

- Transformer une représentation de travail et préserver les octets de l’original. Un fichier corrompu reste récupérable avec le diagnostic de décodage.
- Associer les événements répétés d’une même prise de possession au même travail. Une collision de nom ne doit écraser ni un original ni une sortie existante.
- Une pipeline réussit après publication de toutes les variantes attendues et archivage de l’original. Si l’archivage échoue après publication, la reprise doit pouvoir terminer l’archivage sans republier.
- Enregistrer le job, l’étape, la tentative et la cause en cas d’échec. Une erreur d’entrée définitive et une erreur d’infrastructure transitoire appellent des décisions de reprise différentes.
