# Réplication des sorties vers S3

- Statut : accepted
- Date : 2026-11-29
- Périmètre : INF-01, publication et lecture des sorties

## Décision

Le stockage local garde le journal, les originaux et la publication
atomique des sorties. Quand S3 est activé, le répertoire local d’un lot
contient une intention durable de réplication avec les noms des fichiers
et l’empreinte de la destination. Un seul travailleur parcourt les lots
publiés et reprend les transferts après une erreur réseau ou un arrêt.

Les objets d’un lot sont écrits par clé stable. La condition de
création est facultative avec un endpoint personnalisé. Après la
réussite de tous les fichiers, le travailleur
écrit l’index distant `_publication.json`. La lecture distante vérifie
la présence de cet index et l’appartenance du fichier au lot. L’API
continue à lire les fichiers locaux disponibles.

## Conséquences

La copie distante peut arriver après l’état terminal local du job.
Les lots à répliquer restent associés à la destination configurée lors
de leur publication. La réplication s’applique aux nouvelles publications
et conserve l’intention de transfert sur disque. L’accès au service
continue d’utiliser l’authentification HTTP existante.

L’adaptateur signe les requêtes S3 via SigV4. Un endpoint personnalisé
utilise l’adressage par chemin par défaut. Les identifiants propres à
PixelFlow sont définis dans l’environnement et sont prioritaires sur
la chaîne de résolution du SDK. Les options de signature et de
compatibilité d’écriture réutilisent la même file de réplication.

Les essais hors ligne utilisent un serveur S3 simulé sur la boucle
locale pour exercer le SDK, une interruption au milieu du lot et la
lecture distante après reprise.
