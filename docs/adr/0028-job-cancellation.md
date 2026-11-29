# Annulation explicite des jobs

- Statut : accepted
- Date : 2026-11-29
- Périmètre : annulation coopérative dans ENG-01

## Décision

`admin cancel` enregistre une demande idempotente dans SQLite pour un job
pris en charge. L’état terminal est enregistré après nettoyage du staging
et archivage de l’original. La demande est conservée séparément pour
qu’une reprise après arrêt brutal puisse terminer l’annulation.

Le service vérifie la demande avant le rendu, au démarrage de chaque
nœud du graphe et juste avant le renommage du lot. Les opérations
natives déjà en cours se terminent avant le nettoyage. Si le lot est
présent à sa destination finale, le watcher suit le parcours normal
d’archivage du lot publié. En l’absence de lot, une tentative en cours
reçoit l’issue `cancelled`. Un nœud resté actif après un arrêt brutal
est marqué `interrupted`, et la demande d’annulation empêche une
nouvelle tentative.

## Vérification

Les tests déclenchent la commande CLI pendant un nœud actif et
vérifient la disparition du staging, l’archivage de l’original et
l’historique de la tentative. Un second cas reprend une demande
persistée avec un nœud interrompu. Le plafonnement global des nœuds
actifs reste un chantier distinct qui requiert les mesures Linux
du plan mémoire.
