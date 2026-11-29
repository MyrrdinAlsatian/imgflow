# Recettes par requête HTTP

- Statut : accepted
- Date : 2026-11-29
- Périmètre : ENG-04

## Décision

La route `POST /pipelines/{id}/jobs` conserve le corps image binaire et
accepte également un multipart avec `image` et `options`. Le pipeline
dans l’URL définit le stockage et le périmètre du suivi. Le JSON choisit
un preset configuré, ce preset avec des surcharges d’encodeur, ou une
recette v1 inline. Le reçu reste asynchrone et conserve les mêmes liens
de suivi et de téléchargement.

Un preset seul réutilise son instantané actif. Les surcharges modifient
uniquement `quality` ou `compressionLevel` d’une variante existante,
après validation. La recette dérivée conserve les empreintes d’origine
des ressources et des modèles. Une recette inline choisit ses propres
étapes et utilise le moteur actif. Les références d’images sont résolues
dans le registre `resources` avant stockage de la recette.

## Limites par requête

Le parseur multipart de Node opère sur un corps borné et deux champs.
L’image respecte la limite d’envoi existante. Les options sont limitées
à 16 Kio et 12 niveaux JSON, avec 4 Kio pour l’enveloppe. Le JSON exclut
les alias et les tags YAML. Les surcharges et les recettes inline sont
limitées à 12 étapes et 16 fichiers calculés. Les options inline utilisent
une liste de processeurs autorisés, une limite de 4 096 pixels pour les
dimensions demandées et 16 777 216 pixels pour l’entrée. Les chemins et
les URL sont refusés en tant que références client.

La fenêtre d’admission est de 30 secondes. Une seule validation décode
des pixels à la fois et une requête multipart peut attendre son tour.
Les erreurs de validation sont retournées avec un code et un message.
Les erreurs d’infrastructure restent détaillées dans le journal du
service.

## Conséquences

Les instantanés persistés par ENG-03 permettent de reprendre les jobs
après redémarrage, y compris quand un preset ou une ressource a changé.
Les tests vérifient deux admissions multipart concurrentes, les sorties
après redémarrage, les erreurs et la compatibilité avec le POST binaire.
La réponse binaire directe et l’archive ZIP pourront être évaluées
selon les besoins des clients.
