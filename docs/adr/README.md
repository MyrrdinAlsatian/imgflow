# Architecture Decision Records

Ce dossier contient les décisions durables de PixelFlow. Une ADR est utile
lorsqu’une décision affecte plusieurs applications, une frontière de confiance,
un contrat public, un stockage, une permission ou une opération difficilement
réversible.

Ne pas créer d’ADR pour un renommage local, une correction évidente ou une
préférence qui ne contraint pas la suite du projet.

## Décisions

- [ADR 0001 · Runtime et outillage](0001-runtime-and-tooling.md)
- [ADR 0002 · Frontières des dépendances](0002-dependency-boundaries.md)
- [ADR 0003 · Conversion WebP et publication](0003-webp-conversion.md)
- [ADR 0004 · Prise en charge dans un dossier surveillé](0004-watch-folder.md)
- [ADR 0005 · Détourage local avec BEN2](0005-local-ben2.md)
- [ADR 0006 · Pipelines déclaratives et publication par lot](0006-declarative-pipelines.md)
- [ADR 0007 · Journal et reprise des jobs](0007-durable-watch-jobs.md)
- [ADR 0008 · Image Docker et contrôle de fonctionnement](0008-container-runtime.md)
- [ADR 0009 · Administration du journal](0009-journal-administration.md)
- [ADR 0010 · Extraction de la couche domaine](0010-domain-layer.md)
- [ADR 0011 · Recadrage automatique du sujet](0011-auto-crop.md)
- [ADR 0012 · Copyright et filigrane](0012-image-branding.md)
- [ADR 0013 · API HTTP des jobs](0013-http-jobs.md)
- [ADR 0014 · Représentation commune des pipelines (proposition)](0014-graphe-de-pipeline.md)
- [ADR 0015 · Budget WebP et variantes responsive](0015-web-variants.md)
- [ADR 0016 · Manifeste d’export](0016-export-manifest.md)
- [ADR 0017 · Aperçus ThumbHash](0017-thumbhash-previews.md)
- [ADR 0018 · Palette des couleurs dominantes](0018-export-color-palette.md)
- [ADR 0019 · Métadonnées des variantes](0019-export-metadata.md)
- [ADR 0020 · Ombre portée sur le canal alpha](0020-drop-shadow.md)
- [ADR 0021 · Composition du fond](0021-compose-background.md)
- [ADR 0022 · Correction colorimétrique bornée](0022-color-correction.md)
- [ADR 0023 · Cadrage guidé par un visage](0023-face-crop.md)
- [ADR 0024 · Zone réservée au texte](0024-reserve-text-area.md)
- [ADR 0025 · Cache des masques BEN2](0025-ben2-mask-cache.md)
- [ADR 0026 · Exécution séquentielle du graphe v1](0026-sequential-pipeline-graph.md)
- [ADR 0027 · Suivi des nœuds du graphe](0027-graph-node-history.md)
- [ADR 0028 · Annulation explicite des jobs](0028-job-cancellation.md)
- [ADR 0032 · Normalisation d’une série](0032-series-normalization.md)
- [ADR 0033 · Alignement d’un catalogue](0033-catalog-alignment.md)
- [ADR 0034 · Dépôt HTTP des séries](0034-http-batches.md)
- [ADR 0035 · Planches-contact paginées](0035-contact-sheets.md)
- [ADR 0036 · Réplication des sorties vers S3](0036-s3-output-mirror.md)
- [ADR 0037 · Import des entrées depuis S3](0037-s3-input.md)
- [ADR 0038 · Supervision HTTP des jobs](0038-job-monitor.md)
- [ADR 0039 · Variantes avec interface et headless](0039-ui-and-headless.md)
- [ADR 0040 · Interface de supervision avec HTMX et Tailwind CSS](0040-htmx-tailwind-dashboard.md)
- [ADR 0041 · Vues Edge.js et Feature-Sliced Design](0041-edge-and-feature-sliced-design.md)

## Format

Nommer les fichiers avec un numéro et un sujet court, puis utiliser ce modèle :

## Titre

- Statut : proposed, accepted, superseded ou rejected
- Date :
- Périmètre :

### Contexte

Décrire le problème, les invariants, les contraintes et le negative space.

### Décision

Décrire le choix et ses frontières.

### Alternatives écartées

Expliquer les options importantes non retenues.

### Conséquences

Décrire les bénéfices, coûts, risques, migrations et effets sur les tests.

### Vérification et retour arrière

Décrire les preuves attendues et le plan de rollback si nécessaire.

Préserver l’historique : une nouvelle décision remplace l’ancienne par son
statut, sans réécrire son contenu.
