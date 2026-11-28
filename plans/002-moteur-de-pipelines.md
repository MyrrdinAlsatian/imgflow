# V0.2 · Faire évoluer le moteur de pipelines

**Plan proposé le 29 novembre 2026, sur la base du commit `e3cf47c`.** La première livraison permet à l’opérateur de valider ses fichiers v1 avec le futur modèle de graphe. La suivante lui permet de décrire deux cadrages différents après un même détourage. Les décisions sur la syntaxe v2, la publication et les reprises sont soumises à validation avant la refonte. [Roadmap produit](../docs/roadmap.md) · [ADR proposée](../docs/adr/0014-graphe-de-pipeline.md)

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

| Coût observé                                                                                                                                                                                                                       | Conséquence pour V0.2                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Le tronc commun est déjà calculé une fois avant les variantes. Deux pipelines séparés, deux POST identiques ou deux variantes avec les mêmes effets peuvent répéter du travail.                                                    | Partager par nœud dans un job. Pour partager entre jobs, identifier le contenu et les paramètres de chaque calcul, puis publier chaque job séparément.                                                                             |
| HTTP décode l’upload pour le valider, puis le moteur rouvre l’original. Un filigrane est rouvert à chaque exécution de l’étape.                                                                                                    | Mesurer ces coûts séparément. Maintenir le contrôle de décodage avant le reçu HTTP. Une ressource de filigrane qui change doit invalider les calculs concernés.                                                                    |
| Plusieurs étapes matérialisent les pixels RGBA pour respecter l’ordre Sharp. À 64 Mpx, un seul tampon représente 256 Mo, soit environ 244 Mio. Masque, copies de travail, branches, encodeurs et allocations natives s’y ajoutent. | Libérer selon le nombre de consommateurs restants, borner aussi les nœuds actifs de l’ensemble du service et mesurer le pic RSS. Le tas JavaScript seul sous-estime le coût.                                                       |
| BEN2 est sérialisé, mais les jobs en attente d’inférence peuvent déjà posséder leurs pixels. L’admission HTTP peut aussi chevaucher un rendu.                                                                                      | Reprendre le protocole Linux du plan 001 avec le POST en parallèle d’un dépôt. Mesurer près de la limite de pixels avant d’autoriser un parallélisme de branches supérieur à un. [Plan mémoire](001-borner-concurrence-memoire.md) |

## Contrats TypeScript proposés

L’exemple décrit le graphe **après validation**. L’identifiant de l’artefact désigne des données détenues par l’adaptateur. Le domaine peut donc planifier une branche sans importer Sharp ni copier tous ses pixels.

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

## Incréments de la V0.2

Chaque incrément ci-dessous apporte un comportement vérifiable depuis une entrée du projet. Les dépendances indiquent lesquels peuvent avancer séparément.

### 1 · Valider le graphe des configurations v1 (ENG-01)

- **Livraison et modules.** Faire compiler les `steps` v1 après validation Valibot. Brancher le résultat sur la validation de la CLI admin. Toucher `src/domain/image-pipeline.ts`, le compilateur du domaine, `watch-config.ts` et les tests de configuration. Dépend de l’accord sur la représentation proposée.
- **Risque.** Perdre un défaut implicite, confondre le copyright avec une transformation de pixels ou renommer une sortie JPEG.
- **Preuve de fin.** Valider les sept exemples de `docker/examples/`. Vérifier identifiants déterministes, branchement des variantes, ordre des effets et noms de sortie. Tester directement le rejet des cycles, sources absentes, ports incompatibles et noms en collision. L’erreur nomme le nœud et le champ.

### 2 · Exécuter des branches à concurrence un (ENG-01)

- **Livraison et modules.** Après 1, relier l’ordonnancement topologique aux opérations Sharp existantes derrière `JobRenderer`, dans `src/application/`, `sharp-pipeline.ts` et `configured-watch.ts`. Introduire le YAML v2 sur le watcher et les presets HTTP. Conserver la configuration des dossiers et séparer les nœuds des sorties.
- **Risque.** Partager un objet Sharp mutable, contaminer le XMP d’une branche sœur ou publier un lot incomplet.
- **Preuve de fin.** Avec un double de `BackgroundRemover`, un nœud BEN2 alimente un carré avec logo, un portrait sans logo et une archive transparente avec un seul appel. Comparer les sorties v1 et v2 (dimensions, pixels avec tolérance adaptée au codec, alpha, XMP et noms). Faire échouer le deuxième encodeur puis redémarrer après publication. Le client voit zéro ou un lot complet et l’original reste localisable.

### 3 · Borner l’exécution et suivre chaque nœud (ENG-01)

- **Livraison et modules.** Après 2, étendre l’ordonnanceur, `watch-folder.ts` et le journal. Garder la concurrence globale des jobs distincte du plafond de nœuds actifs partagé entre jobs. Exposer les événements et la cause d’échec en CLI. Ajouter `fail-fast`, `continue-independent` et l’annulation explicite d’un job. Dimensionner le parallélisme avec le plan 001.
- **Risque.** Une opération native peut encore tourner après annulation. La reprise pourrait confondre un job annulé avec une tentative interrompue.
- **Preuve de fin.** Avec deux jobs et des nœuds instrumentés, les plafonds mesurés sont respectés. Après erreur, les descendants sont ignorés et seules les branches indépendantes peuvent finir selon la politique. Après annulation, aucun nouveau nœud ne démarre, les travaux natifs en cours sont drainés et le staging est nettoyé. Vérifier cet état après redémarrage, distinct de l’arrêt gracieux du service.

### 4 · Réutiliser un calcul entre jobs (ENG-02)

- **Livraison et modules.** Après 2, ajouter à l’exécuteur un cache optionnel sur disque pour sources, intermédiaires et résultats encodés, avec index dans le stockage d’état. Clé canonique par ports d’entrée, contenu, version du processeur, options normalisées, versions natives pertinentes, modèle et ressources externes. Séparer lecture du cache et publication du lot.
- **Risque.** Résultat périmé après changement de logo ou de poids, double calcul concurrent, éviction d’un artefact encore lu.
- **Preuve de fin.** Changer la qualité WebP réencode uniquement la branche concernée. Changer les poids ou le logo invalide les descendants correspondants. Deux jobs simultanés mutualisent un calcul et publient chacun leur lot. Tester écriture atomique interrompue, reconstruction d’une entrée corrompue, TTL, quota et lecture protégée de l’éviction. La désactivation globale ou par processeur conserve les sorties. Compter succès et échecs de lecture du cache.

### 5 · Figer la configuration par job, puis recharger le YAML (ENG-03)

- **Livraison et modules.** Après 2, associer à l’admission un snapshot normalisé, versionné et persistant avec ses références de ressources. Étendre `sqlite-journal.ts`, `watch-files.ts`, `watch-config.ts` et `configured-watch.ts`. Préparer le candidat avant bascule, sérialiser les rechargements, gérer écriture lente et remplacement du fichier par renommage. Le cache peut être désactivé.
- **Risque.** Reprendre un job avec la nouvelle recette, publier dans de nouveaux dossiers ou fermer une session BEN2 encore utilisée. Un crash entre admission sur disque et insertion SQLite doit laisser l’association au snapshot récupérable.
- **Preuve de fin.** Un job lent, un job en attente et une relance après crash gardent la recette, les ressources et les sorties prévues lors de l’admission. Un nouveau job utilise la version suivante. Une modification invalide conserve la version active et fournit un diagnostic. Pour la première livraison, les changements de topologie des dossiers, de répertoire d’état ou d’écoute HTTP demandent un redémarrage explicite.

### 6 · Choisir la configuration d’un job HTTP (ENG-04)

- **Livraison et modules.** Après 2 et 5, étendre `job-http.ts` et la validation des options. Proposer le multipart sur la famille de routes de jobs. Un preset seul utilise son snapshot. Un preset avec surcharges applique uniquement les champs autorisés. Une configuration inline est autonome et exclut preset et surcharges. Conserver le reçu asynchrone, le suivi et les téléchargements existants. Évaluer réponse binaire directe et ZIP séparément selon les besoins des clients.
- **Risque.** Accepter depuis le réseau un chemin de filigrane, une destination ou un coût de calcul qu’un opérateur local seul peut autoriser.
- **Preuve de fin.** Deux requêtes concurrentes avec des options différentes obtiennent leurs propres sorties et survivent au redémarrage. Tester l’ancien POST brut, les combinaisons ambiguës, les erreurs structurées, les bornes d’octets, pixels, profondeur, alias, nœuds, sorties et temps. Refuser les tags personnalisés, chemins, URL et processeurs non autorisés avant admission. Les ressources disponibles sont référencées par identifiant administré.

## Migration et décisions à prendre

1. Qualifier v1 sur les fixtures et les exemples existants avant d’activer v2. Le passage de v1 à v2 reste volontaire. Les messages de configuration indiquent la version et le champ. Documenter un exemple v1 et son équivalent v2 dès que le contrat est accepté.
2. Effectuer une migration SQLite additive et sauvegarder le journal. À la première activation des snapshots, drainer les anciens jobs avec leur configuration d’origine ou les associer explicitement à cette configuration avant tout changement de recette. Un job historique dont la recette d’origine est inconnue doit être signalé à l’opérateur. Conserver le suivi HTTP et les téléchargements des jobs déjà publiés.
3. À chaque incrément, rejouer les contrats v1 et le test de reprise. Pour revenir au moteur précédent après activation de v2, arrêter les admissions, terminer les jobs que lui seul sait lire et vérifier la compatibilité du journal avant de redémarrer.

| Décision V0.2                     | Moment et question à trancher                                                                                                                                         |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Graphe, registre et artefacts     | Avant les incréments 1 et 2, valider l’ADR 0014 proposée et les contrats de ports, de propriété des images et de publication du lot.                                  |
| Ressources et concurrence         | Avant d’activer le parallélisme, consigner les mesures du plan 001 dans une nouvelle ADR. Le numéro 0011 appartient déjà au recadrage automatique.                    |
| Cache et invalidation             | Avant 4, décider des versions et ressources incluses dans la clé, de la protection des lecteurs et des rétentions distinctes des jobs, artefacts et entrées de cache. |
| Snapshots et migration du journal | Avant 5, compléter la décision de reprise de l’ADR 0007 pour les jobs anciens, l’admission interrompue et le cycle de vie des modèles et ressources locales.          |
| Configuration reçue par HTTP      | Avant 6, compléter l’ADR 0013 pour le multipart, les champs autorisés, les limites par requête et la résolution des ressources.                                       |

## Référence de validation

Les performances du rendu v1 et la couverture observée figurent dans le [protocole de mesure](../docs/benchmarks.md#référence-avant-la-v02). Comparer les futures versions à charge égale, en isolant le temps en file, le temps de calcul et le délai de publication. Le corpus de régression doit couvrir l’orientation, la transparence, les effets par variante et la perte de l’original ou du lot lors d’un arrêt. Garder les vrais modèles dans les validations dédiées.
