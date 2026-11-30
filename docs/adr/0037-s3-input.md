# Import des entrées depuis S3

- Statut : accepted
- Date : 2026-11-30
- Périmètre : INF-01, admission des objets S3 dans les pipelines

### Contexte

PixelFlow surveille des dossiers locaux et peut répliquer ses sorties vers S3.
Les pipelines n’ont pas encore de source objet. L’import doit rester compatible
avec l’admission durable, les recettes figées par job et la reprise locale.
Une activation ne doit ni supprimer des objets distants ni imposer le miroir
des sorties.

### Décision

Déclarer la connexion d’entrée dans `settings.s3Input` et le préfixe de chaque
pipeline dans `pipelines.<id>.s3Input.prefix`. Le préfixe est interrogé par
`ListObjectsV2` au démarrage et selon `scanIntervalSeconds`. Les dossiers
locaux restent surveillés par le même pipeline.

Chaque génération d’objet reçoit un identifiant déterministe dérivé du bucket,
de l’endpoint, du pipeline, de la clé, de l’ETag, de la date de modification et
de la taille. Le journal SQLite existant empêche de réimporter une génération
déjà admise, y compris après redémarrage. Une condition `If-Match` protège le
téléchargement lorsque le listing fournit un ETag.

Le corps est transféré en flux dans le répertoire local `processing`. PixelFlow
conserve la source distante; les échecs réseau sont retentés au prochain scan,
et les erreurs de rendu suivent le cycle habituel du job.

### Alternatives écartées

- **Notifications S3** : elles ajoutent une dépendance à un système de
  notifications et à ses règles de livraison, sans supprimer le besoin de
  réconcilier les événements après interruption.
- **Suppression ou déplacement de l’objet après traitement** : ce serait une
  mutation distante irréversible non demandée. La source reste disponible pour
  audit et retraitement explicite.
- **Réutilisation de `settings.s3`** : ce réglage active déjà la réplication
  des sorties. Une connexion distincte évite ce transfert de données implicite.

### Conséquences

La première activation importe tous les objets du préfixe; l’opérateur doit
choisir un périmètre et un volume maîtrisés. Les nouvelles générations d’une
clé sont des jobs distincts, tandis qu’une génération inchangée est ignorée.
Le téléchargement et le traitement dépendent du réseau, mais le rendu et les
reprises utilisent les mêmes fichiers locaux et le même journal SQLite que les
autres sources.

Les identifiants S3, la région et l’endpoint d’entrée sont indépendants des
réglages de réplication. Les identifiants d’accès utilisent les variables
`PIXELFLOW_S3_*` puis la chaîne standard du SDK.

### Vérification et retour arrière

Des tests hors ligne avec un serveur S3 local vérifient la pagination,
le téléchargement conditionnel, le traitement des objets existants et
nouveaux, le retraitement d’une génération modifiée, l’absence de doublons
après redémarrage et la conservation des objets distants.

Pour revenir aux seules entrées locales, retirer `s3Input` des pipelines et
`settings.s3Input` si aucun pipeline ne l’utilise. Les jobs déjà admis restent
dans leur état local et peuvent être terminés ou relancés normalement.
