# Suivi des nœuds du graphe

- Statut : accepted
- Date : 2026-11-29
- Périmètre : diagnostic par nœud d’ENG-01

## Contexte

Le diagnostic d’un job avec plusieurs variantes doit identifier le nœud
en échec et distinguer une interruption d’un résultat d’encodage.

## Décision

L’application transmet les notifications de début et de fin des nœuds
au journal de la tentative. SQLite enregistre leur état dans une table
additive `job_nodes`, indexée par job, tentative et nœud via sa clé
primaire. La CLI `admin job` présente l’historique dans l’ordre prévu
par le graphe. Les anciens journaux sans cette table restent lisibles.

L’exécuteur conserve son ordre séquentiel et arrête la planification
au premier échec. Si un processus s’arrête brutalement, la résolution
de la tentative marque les nœuds encore actifs comme interrompus. Ces
entrées gardent leur identité de tentative lors d’une relance.

## Conséquences et vérification

Chaque nœud ajoute deux écritures SQLite à une tentative ordinaire. Les
mesures Linux devront inclure ce coût avant de dimensionner le plafond des
nœuds actifs. Le suivi repose sur l’exécution séquentielle existante.

L’annulation explicite demandera un état persistant distinct du constat
d’interruption. L’ordonnanceur devra cesser de lancer des nœuds pour ce
job, attendre les opérations natives en cours, puis nettoyer le staging
avant d’enregistrer l’annulation. Un lot déjà publié suit la reprise vers
l’archivage.

Les tests inspectent le JSON d’un job complet, vérifient le nœud en échec
lorsqu’un encodeur échoue et contrôlent l’historique après l’arrêt brutal
d’un processus de rendu.
