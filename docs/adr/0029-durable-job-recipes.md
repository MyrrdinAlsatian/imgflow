# Recettes persistantes des jobs

- Statut : accepted
- Date : 2026-11-29
- Périmètre : premier incrément ENG-03

## Décision

Le service prépare une recette v1 pour chaque pipeline YAML au démarrage.
La recette contient les options validées avec leurs valeurs par défaut,
le moteur et des références aux copies des ressources locales. Les
définitions et les groupes de fichiers sont adressés par SHA-256 dans
`settings.stateDirectory/recipes/`. Le service vérifie leurs empreintes
à l’ouverture. Les recettes identiques et les groupes de fichiers
identiques partagent leurs copies sur disque.

SQLite associe la recette et le job dans la même transaction. Pour
l’admission HTTP, la référence accompagne l’original lors du renommage du
dossier temporaire. Si le processus s’arrête avant l’insertion SQLite, la
réconciliation reprend cette référence avec l’original. La relance
manuelle hérite de la même association.

Le service garde une session par famille de modèle. Un job repris qui
requiert une autre génération remplace la session dans la file d’inférence,
une fois l’inférence précédente terminée.

## Conséquences

L’ajout de la table SQLite laisse l’historique accessible. Les jobs sans
association restent identifiables par un avertissement lors du rendu.
Une recette associée mais illisible est traitée comme un échec de rendu.
Les ressources copiées occupent de l’espace supplémentaire dès la première
utilisation et à chaque nouvelle version du fichier. La sauvegarde doit
inclure les recettes avec le journal.

Les modifications de configuration prennent effet au redémarrage.
Le rechargement à chaud et les mesures de concurrence restent couverts
par leurs étapes respectives.
