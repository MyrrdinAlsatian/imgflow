# Évolution des étapes et du moteur de pipelines

**Ordre retenu le 29 novembre 2026, à partir de l’audit du commit `e3cf47c`.** Le premier lot réunit compression sous poids cible et variantes responsive. Les traitements web et de composition passent par le moteur linéaire et la syntaxe YAML v1. Le cache précède le moteur à branches. Le rendu linéaire reste la référence de comparaison et la publication conserve son atomicité. [Roadmap produit](../docs/roadmap.md) · [Proposition pour le futur moteur](../docs/adr/0014-graphe-de-pipeline.md)

## Parcours actuels

| Entrée ou module                   | Fonctionnement observé                                                                                                                                                                                                                                            | Contrat à préserver                                                                                                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI `process` et `watch` simple    | `src/main.ts` compose le port `WebpConverter` avec `sharp-webp.ts` et éventuellement BEN2.                                                                                                                                                                        | La conversion WebP unitaire fonctionne hors ligne et conserve l’original. Ces deux commandes peuvent évoluer indépendamment du YAML.                                                                       |
| `watch --config` et validation CLI | `watch-config.ts` lit le YAML en `unknown`, valide avec Valibot, résout les chemins par rapport au fichier et vérifie les chevauchements, y compris via les liens. `configured-watch.ts` construit un renderer par pipeline au démarrage.                         | `version: 1`, `settings` facultatif, `pipelines` indexé par identifiant. Chaque pipeline a ses dossiers et ses `steps`. Une configuration invalide indique le champ fautif avant l’ouverture des watchers. |
| Dossier surveillé                  | Chokidar signale les arrivées. `watch-folder.ts` attend la stabilité du fichier, journalise la prise en charge puis soumet le job à une P-Queue commune aux dossiers et à HTTP. La réconciliation retrouve les originaux en cours.                                | Un UUID relie original, tentatives et sorties. La signature du fichier (volume, inode, taille et dates) sert à la prise en charge. Un cache de contenu devra calculer sa propre empreinte.                 |
| HTTP                               | `job-http.ts` reçoit un JPEG, PNG ou WebP binaire sur `POST /pipelines/{id}/jobs`. Il borne la taille, vérifie le format et décode avant admission, avec un seul upload en validation. Le suivi et les téléchargements utilisent `/jobs/{id}`.                    | Le client reçoit `202` et ses liens. Un nouvel envoi crée un nouveau job. Un jeton est exigé pour écouter hors boucle locale. Le multipart sera un contrat supplémentaire.                                 |
| Calcul et publication              | Le domaine décrit les étapes et la géométrie. `sharp-pipeline.ts` exécute les transformations. Le port `JobRenderer(original, staging)` retourne les noms et dimensions. `processWatchJob`, `watch-files.ts` et SQLite gèrent publication, reprises et archivage. | L’ensemble des variantes devient visible par renommage. À la reprise, un lot déjà publié passe à l’archivage. Une tentative interrompue avant publication est comptabilisée.                               |

### Opérations disponibles en YAML v1

| Étapes ou options        | Comportement pertinent pour la migration                                                                                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `normalize`, `resize`    | Normalisation EXIF uniquement en première position lorsqu’elle est demandée. Préserver `inside`, `contain`, `cover`, les fonds et les règles d’agrandissement.                                                   |
| `remove-background`      | BEN2 produit un masque sur une vue RGB de 1 024 px au plus sur le grand côté. Sharp le ramène aux dimensions courantes et le multiplie par l’alpha source.                                                       |
| `trim`, `auto-crop`      | Le premier découpe selon l’alpha et sa marge. Le second détecte le sujet, calcule ratio, marges par côté et alignement, puis applique la géométrie aux pixels source.                                            |
| `watermark`, `copyright` | Le premier compose un fichier local à l’endroit déclaré. Le second mémorise le texte XMP jusqu’à l’encodage, y compris après reconstruction des pixels.                                                          |
| `export.variants`        | Un seul export terminal, en WebP, AVIF, PNG ou JPEG aplati. Chaque variante peut redimensionner puis flouter et pixelliser sa copie. Les noms de fichiers sont portables et uniques, indépendamment de la casse. |

Le registre TypeScript actuel associe les transformations à des fonctions Sharp. Le copyright et l’export sont traités par la boucle de rendu. Dans le nouveau registre, ces comportements devront être décrits explicitement pour que la validation et l’éditeur puissent les découvrir. [Types du domaine](../src/domain/image-pipeline.ts) · [Rendu](../src/infrastructure/sharp-pipeline.ts) · [Schéma v1](../src/infrastructure/watch-config.ts)

### BEN2, calculs partagés et mémoire

`configured-watch.ts` ouvre une session uniquement si une étape utilise BEN2. Tous les jobs partagent cette session CPU FP16, une file d’inférence de concurrence un et la fermeture après l’arrêt du service. Le chargement impose les fichiers locaux et désactive le réseau. La commande de préparation vérifie les empreintes des poids et des configurations. [Adaptateur](../src/infrastructure/ben2.ts) · [Révision et protocole](../docs/adr/0005-local-ben2.md)

| Coût observé                                                                                                                                                                                                                       | Conséquence pour les prochains jalons                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Le tronc commun est déjà calculé une fois avant les variantes. Deux pipelines séparés, deux POST identiques ou deux variantes avec les mêmes effets peuvent répéter du travail.                                                    | Partager par nœud dans un job. Pour partager entre jobs, identifier le contenu et les paramètres de chaque calcul, puis publier chaque job séparément.                                                                             |
| HTTP décode l’upload pour le valider, puis le moteur rouvre l’original. Un filigrane est rouvert à chaque exécution de l’étape.                                                                                                    | Mesurer ces coûts séparément. Maintenir le contrôle de décodage avant le reçu HTTP. Une ressource de filigrane qui change doit invalider les calculs concernés.                                                                    |
| Plusieurs étapes matérialisent les pixels RGBA pour respecter l’ordre Sharp. À 64 Mpx, un seul tampon représente 256 Mo, soit environ 244 Mio. Masque, copies de travail, branches, encodeurs et allocations natives s’y ajoutent. | Libérer selon le nombre de consommateurs restants, borner aussi les nœuds actifs de l’ensemble du service et mesurer le pic RSS. Le tas JavaScript seul sous-estime le coût.                                                       |
| BEN2 est sérialisé, mais les jobs en attente d’inférence peuvent déjà posséder leurs pixels. L’admission HTTP peut aussi chevaucher un rendu.                                                                                      | Reprendre le protocole Linux du plan 001 avec le POST en parallèle d’un dépôt. Mesurer près de la limite de pixels avant d’autoriser un parallélisme de branches supérieur à un. [Plan mémoire](001-borner-concurrence-memoire.md) |

## Contrats internes envisagés pour les branches

Ce contrat intervient après les traitements linéaires et le cache. Il décrit le graphe interne **après validation du YAML v1**. L’identifiant de l’artefact désigne des données détenues par l’adaptateur. Le domaine peut donc planifier une branche sans importer Sharp ni copier tous ses pixels.

```ts
type Operation =
  | Exclude<PipelineStep, { type: "export" }>
  | Readonly<{ type: "encode"; variant: ImageVariant }>;

type OutputPort = Readonly<{ nodeId: string; port: string }>;
type PipelineNode = Readonly<{
  id: string;
  operation: Operation;
  inputs: Readonly<Record<string, OutputPort>>;
}>;

type Artifact =
  | Readonly<{ kind: "image"; id: string; dimensions: ImageDimensions; copyright?: string }>
  | Readonly<{ kind: "encoded"; id: string; dimensions: ImageDimensions; bytes: number }>;

type ExecutionContext = Readonly<{
  jobId: string;
  nodeId: string;
  configurationHash: string;
  signal: AbortSignal;
}>;
```

Le compilateur v1 part d’un port source réservé et crée une chaîne dans l’ordre déclaré, puis un nœud `encode` par variante. Le nom final vient de `variantFileName`. Un graphe validé associe chaque sortie déclarée à un port encodé. Les entrées nommées permettent plusieurs prédécesseurs quand la signature du processeur les accepte. Un masque, une collection ou des métadonnées enrichiront l’union au premier processeur qui les expose.

Le registre décrit, pour chaque type d’opération, sa version, ses ports typés, son schéma d’options et son admissibilité au cache. Il utilise les mêmes contraintes que le chargeur et pourra en dériver un JSON Schema. L’application appelle un exécuteur injecté avec l’opération validée, ses références d’entrée et le contexte. Les dépendances Sharp, BEN2 et stockage sont assemblées au démarrage. Les événements d’exécution associent job, tentative, nœud, version du processeur, hash du snapshot, durée et résultat. Le port de publication reste responsable des effets sur disque.

## Ordre d’implémentation

Dès le premier lot, documenter la famille principale de chaque nouveau processeur. WEB-01 et WEB-02 relèvent d’**Optimization** et réutilisent le redimensionnement de **Transform**. Lors de l’introduction du registre, porter cette information dans la description du processeur (champ `family`) pour que la CLI et l’éditeur puissent présenter le même classement. L’ordre des étapes vient du YAML, la compatibilité des opérations de leurs entrées et sorties, et la clé de cache du calcul demandé. [Familles de processeurs](../docs/domain.md#familles-de-processeurs)

### 1 · Livrer le poids cible et les variantes responsive sur le moteur actuel (WEB-01 et WEB-02)

Les deux fonctionnalités forment le premier lot. Chacune peut être testée depuis `watch --config` avec un export v1. L’ordre technique proposé permet aux variantes responsive de réutiliser la recherche du poids cible.

| Incrément             | Mise en œuvre proposée                                                                                                                                                                                                                                                                               | Preuve de livraison                                                                                                                                                                                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1a · Poids cible      | Étendre les options d’une variante dans `image-pipeline.ts` et `watch-config.ts`. Commencer avec WebP dans `sharp-pipeline.ts`. Rendre le budget facultatif. Chaque tentative repart des pixels de la variante et mesure les octets produits, avec un nombre d’essais borné et une qualité minimale. | Pour un budget atteignable, le fichier décodable respecte le budget. Pour un budget impossible, le diagnostic identifie la variante et le lot entier suit le parcours d’échec. Une recette à qualité fixe retrouve son rendu habituel.                                                                                     |
| 1b · Responsive       | Dans le même `export.variants`, permettre d’exprimer plusieurs largeurs cibles. Réutiliser le redimensionnement proportionnel et les encodeurs actuels. Centraliser la génération des noms pour le rendu et les liens HTTP.                                                                          | Sur une source de 800 px, une demande de 320, 640 et 1 920 px produit des largeurs réelles de 320, 640 et 800 px. Deux demandes ramenées à la même largeur et au même format donnent un seul fichier lorsque leurs paramètres coïncident. Chaque entrée du `srcset` désigne un fichier publié et porte sa largeur décodée. |
| 1c · Recette combinée | Appliquer le budget à chaque variante responsive avant publication. Dans les tests d’intégration du watcher et de l’API, contrôler la liste des sorties annoncées, les fichiers effectivement téléchargeables et le staging en cas d’erreur.                                                         | Une même recette v1 produit plusieurs largeurs WebP sous le budget. Un échec sur la dernière variante conserve l’original et laisse le lot invisible. Les sept exemples YAML existants restent valides.                                                                                                                    |

Lorsqu’une largeur réelle dépend de l’image, vérifier que le reçu HTTP et le suivi restent cohérents avec les fichiers publiés. Le `srcset` se construit à partir des dimensions finales, y compris si la recherche du poids cible autorise une réduction de résolution.

### 2 · Compléter les traitements qui s’appliquent à une image

- **Traitements web.** À partir des sorties de l’export, ajouter le manifeste WEB-04, les aperçus WEB-03 et la palette WEB-05. Pour WEB-06, prolonger la politique actuelle de retrait des métadonnées. Vérifier sur les fichiers publiés les dimensions, le poids, l’absence de GPS et le maintien du copyright demandé.
- **Traitements visuels du jalon V0.3.** L’ombre (IMG-01), le fond (IMG-02) et la zone réservée (IMG-05) relèvent de **Composition**. La correction colorimétrique (IMG-03) relève de **Transform**. Le cadrage guidé (IMG-04) utilise **Intelligence** pour obtenir les positions des visages et réutilise la géométrie de **Transform** pour découper l’image. Un port de détection peut renvoyer les boîtes nécessaires au cadrage.
- **Livraison par opération.** Étendre l’union de types, valider les options à la frontière YAML, ajouter le traitement dans l’adaptateur concerné et un exemple v1. Tester l’effet sur les pixels ou les métadonnées et le chemin d’échec avant de passer à l’opération suivante. Les collections auront leur propre contrat d’entrée au jalon BAT.

### 3 · Mettre en cache les calculs du pipeline linéaire (ENG-02)

- **Livraison et modules.** Intégrer à `sharp-pipeline.ts` un cache optionnel des calculs déterministes, en commençant par le détourage. La clé inclut le contenu de l’entrée, l’opération, ses options normalisées, sa version et les dépendances qui influencent le résultat (poids du modèle, version native, logo). Chaque consommateur reçoit son propre état de transformation. Les jobs conservent leurs identifiants, leurs répertoires et leur publication habituels.
- **Risque.** Deux étapes différentes peuvent partir de la même image et produire des résultats différents. Un changement de logo, de modèle ou de paramètres doit invalider le résultat concerné. Protéger les écritures concurrentes et les entrées lues pendant l’éviction.
- **Preuve de fin.** Avec un double de BEN2, traiter deux fois la même source avec une qualité WebP différente réutilise le masque ou le résultat de détourage. Compter les appels et comparer pixels, alpha et XMP cache activé puis désactivé. Tester une entrée corrompue, la reconstruction, les limites de taille et de durée, et la conservation de deux lots distincts après deux admissions. Mesurer les gains sur ce scénario avant de fixer un objectif de performance.

### 4 · Comparer les branches internes au moteur linéaire (ENG-01)

- **Livraison et modules.** Une fois les étapes et le cache disponibles, compiler `steps` et les variantes v1 en un tronc commun suivi des traitements propres à chaque sortie. Étendre le domaine et relier le nouvel exécuteur à `JobRenderer`. Commencer à concurrence un. Les identifiants de nœuds et les ports restent internes.
- **Risque.** Partager un objet Sharp mutable, propager le XMP à une mauvaise sortie ou publier un lot incomplet. Les suites arbitraires de transformations par branche dépassent ce qu’exprime la syntaxe actuelle. Leur déclaration publique reste à définir lors d’un besoin concret.
- **Preuve de fin.** Exécuter les sept exemples et le premier lot avec le moteur linéaire puis avec le nouveau, sur les mêmes entrées. Comparer noms, dimensions, pixels, alpha, métadonnées et erreurs, avec des tolérances adaptées au codec. Avec trois variantes, un double de BEN2 compte un seul appel par tronc commun, cache désactivé. Provoquer l’échec du deuxième encodeur puis une interruption après publication et vérifier l’archivage ainsi que l’unicité du lot.

### 5 · Borner l’exécution et suivre chaque nœud (ENG-01)

- **Livraison et modules.** Après 4 et les mesures Linux du plan 001, étendre l’ordonnanceur, `watch-folder.ts` et le journal. Garder la concurrence globale des jobs distincte du plafond de nœuds actifs partagé entre jobs. Exposer les événements et la cause d’échec en CLI. Arrêter la planification des nouveaux nœuds au premier échec. Étudier l’annulation explicite d’un job avec le journal. Dimensionner le parallélisme avec le plan 001.
- **Risque.** Une opération native peut encore tourner après annulation. La reprise pourrait confondre un job annulé avec une tentative interrompue.
- **Preuve de fin.** Avec deux jobs et des nœuds instrumentés, les plafonds mesurés sont respectés. Après erreur, aucune nouvelle branche ne démarre et les opérations déjà en cours sont drainées avant le nettoyage du staging. Après annulation, aucun nouveau nœud ne démarre, les travaux natifs en cours sont drainés et le staging est nettoyé. Vérifier cet état après redémarrage, distinct de l’arrêt gracieux du service.

### 6 · Figer la configuration par job, puis recharger le YAML (ENG-03)

- **Livraison et modules.** Après qualification du rendu, associer à l’admission un snapshot normalisé, versionné et persistant avec ses références de ressources. Étendre `sqlite-journal.ts`, `watch-files.ts`, `watch-config.ts` et `configured-watch.ts`. Préparer le candidat avant bascule, sérialiser les rechargements, gérer écriture lente et remplacement du fichier par renommage. Le cache peut être désactivé.
- **Risque.** Reprendre un job avec la nouvelle recette, publier dans de nouveaux dossiers ou fermer une session BEN2 encore utilisée. Un crash entre admission sur disque et insertion SQLite doit laisser l’association au snapshot récupérable.
- **Preuve de fin.** Un job lent, un job en attente et une relance après crash gardent la recette, les ressources et les sorties prévues lors de l’admission. Un nouveau job utilise la version suivante. Une modification invalide conserve la version active et fournit un diagnostic. Pour la première livraison, les changements de topologie des dossiers, de répertoire d’état ou d’écoute HTTP demandent un redémarrage explicite.

### 7 · Choisir la configuration d’un job HTTP (ENG-04)

- **Livraison et modules.** Après 6, étendre `job-http.ts` et la validation des options. Proposer le multipart sur la famille de routes de jobs. Un preset seul utilise son snapshot. Un preset avec surcharges applique uniquement les champs autorisés. Une configuration inline est autonome et exclut preset et surcharges. Conserver le reçu asynchrone, le suivi et les téléchargements existants. Évaluer réponse binaire directe et ZIP séparément selon les besoins des clients.
- **Risque.** Accepter depuis le réseau un chemin de filigrane, une destination ou un coût de calcul qu’un opérateur local seul peut autoriser.
- **Preuve de fin.** Deux requêtes concurrentes avec des options différentes obtiennent leurs propres sorties et survivent au redémarrage. Tester l’ancien POST brut, les combinaisons ambiguës, les erreurs structurées, les bornes d’octets, pixels, profondeur, alias, nœuds, sorties et temps. Refuser les tags personnalisés, chemins, URL et processeurs non autorisés avant admission. Les ressources disponibles sont référencées par identifiant administré.

## Migration et décisions à prendre

1. Garder les recettes en `version: 1`. Les nouveaux champs ou types d’étapes sont facultatifs pour les recettes existantes et suivent `steps` et `export.variants`. Rejouer la CLI, le watcher et le POST HTTP sur le moteur de référence à chaque livraison.
2. Effectuer une migration SQLite additive et sauvegarder le journal. À la première activation des snapshots, drainer les anciens jobs avec leur configuration d’origine ou les associer explicitement à cette configuration avant tout changement de recette. Un job historique dont la recette d’origine est inconnue doit être signalé à l’opérateur. Conserver le suivi HTTP et les téléchargements des jobs déjà publiés.
3. À chaque incrément, rejouer les contrats v1 et le test de reprise. Pour revenir au moteur précédent après bascule de l’exécuteur, arrêter les admissions, terminer les jobs que lui seul sait lire et vérifier la compatibilité du journal avant de redémarrer.

| Décision                          | Moment et question à trancher                                                                                                                                         |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Graphe, registre et artefacts     | Avant 4, valider la représentation interne et la propriété des images proposées dans l’ADR 0014. La publication par lot est acquise.                                  |
| Ressources et concurrence         | Avant d’activer le parallélisme, consigner les mesures du plan 001 dans une nouvelle ADR. Le numéro 0011 appartient déjà au recadrage automatique.                    |
| Cache et invalidation             | Avant 3, décider des versions et ressources incluses dans la clé, de la protection des lecteurs et des rétentions distinctes des jobs, artefacts et entrées de cache. |
| Snapshots et migration du journal | Avant 6, compléter la décision de reprise de l’ADR 0007 pour les jobs anciens, l’admission interrompue et le cycle de vie des modèles et ressources locales.          |
| Configuration reçue par HTTP      | Avant 7, compléter l’ADR 0013 pour le multipart, les champs autorisés, les limites par requête et la résolution des ressources.                                       |

## Référence de validation

Les performances du rendu v1 et la couverture observée figurent dans le [protocole de mesure](../docs/benchmarks.md#référence-avant-la-v02). Comparer les futures versions à charge égale, en isolant le temps en file, le temps de calcul et le délai de publication. Le corpus de régression doit couvrir l’orientation, la transparence, les effets par variante et la perte de l’original ou du lot lors d’un arrêt. Garder les vrais modèles dans les validations dédiées.
