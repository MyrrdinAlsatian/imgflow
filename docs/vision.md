# Vision

PixelFlow s’adresse à l’opérateur d’un serveur Linux qui reçoit régulièrement des images à préparer pour le web. Il doit pouvoir déposer un fichier, récupérer les variantes publiées et retrouver l’original, y compris si le traitement échoue.

Chaque dossier d’entrée est associé à un pipeline déclaratif. L’opérateur choisit l’orientation, le redimensionnement, le détourage, le recadrage et les variantes à exporter. Le traitement fonctionne hors ligne une fois les modèles disponibles localement.

Le MVP cible un processus autonome sur CPU, avec un déploiement Docker sous Linux et un développement possible sous Windows. Les dossiers surveillés, la CLI et l’API HTTP de jobs donnent accès au même service local. La trajectoire proposée vers Image Processing Studio commence par les traitements web et de composition sur les recettes YAML actuelles. Le cache et l’exécution des branches précèdent ensuite la supervision et l’éditeur visuel. L’architecture et la documentation doivent permettre une réutilisation open source. La licence du projet devra être choisie avant sa distribution.

Les [jalons](roadmap.md) indiquent quand chaque capacité devient vérifiable.
