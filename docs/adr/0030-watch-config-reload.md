# Rechargement à chaud des recettes YAML

- Statut : accepted
- Date : 2026-11-29
- Périmètre : second incrément ENG-03

## Décision

Le service vérifie toutes les 250 ms l’identité, la taille et les horodatages
du fichier YAML. Une révision stable pendant au moins 500 ms peut être
préparée. La préparation est sérialisée. Avant de basculer, le service
vérifie à nouveau la révision du fichier et abandonne un candidat dépassé.
Une erreur de préparation est journalisée pour la révision observée.

Les recettes de tous les pipelines basculent dans la même opération. Le
watcher choisit la recette au moment de journaliser la demande de prise en
charge. L’API HTTP capture la même association avant de stocker l’image et
construit le reçu avec les noms de sortie de cette recette. Les jobs
existants poursuivent leur traitement avec les ressources déjà archivées.
La préparation et l’inférence partagent une file pour coordonner
l’initialisation et la fermeture des générations de modèles.

## Conséquences

La topologie des pipelines et les réglages qui pilotent le service
restent fixés au démarrage. Une écriture lente qui s’interrompt plus
longtemps que le délai de stabilisation peut être lue. Pour publier une
configuration en une seule opération, utiliser un fichier temporaire
suivi d’un renommage dans le même dossier.

Le test d’intégration place un job en cours et d’autres en attente pendant
une édition invalide et un remplacement valide. Il vérifie les reçus HTTP
ainsi que la publication des anciens jobs et des nouveaux dépôts.
