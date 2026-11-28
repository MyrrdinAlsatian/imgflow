# ADR 0014 · Représentation commune des pipelines

- Statut : proposed
- Date : 2026-11-29
- Périmètre : validation, exécution et publication des pipelines déclaratifs en V0.2.

## Contexte

Le YAML v1 décrit une suite d’étapes terminée par un export. L’export clone l’image finale pour chaque variante. Un catalogue peut ainsi utiliser BEN2 une seule fois pour produire un PNG, un JPEG et une miniature. En revanche, appliquer deux cadrages indépendants puis deux filigranes différents exige aujourd’hui de décrire des pipelines séparés. Le dossier surveillé et le POST HTTP utilisent déjà le même contrat de rendu. [Pipelines déclaratifs](0006-declarative-pipelines.md) · [API des jobs](0013-http-jobs.md)

## Décision proposée

Compiler les étapes v1 et une future syntaxe v2 vers le même graphe orienté acyclique. Représenter les dépendances par des ports nommés. Le domaine vérifie identifiants, ports, types et cycles avant l’admission. L’application exécute les nœuds prêts. Sharp et BEN2 restent dans leurs adaptateurs. Le registre associe les identifiants à leurs contrats versionnés et le point de composition fournit les implémentations. Les schémas de configuration et les métadonnées du registre alimenteront la validation et, à terme, l’éditeur.

Chaque consommateur reçoit une référence en lecture à l’artefact produit. L’adaptateur garde la propriété des pixels et ouvre une vue indépendante pour chaque transformation. Le copyright suit sa branche jusqu’à l’encodeur. Le moteur libère l’artefact après le dernier consommateur, y compris lors d’un échec. Une sortie déclarée correspond à un nom de fichier unique dans le staging du job. Un échec peut laisser les branches indépendantes terminer pour le diagnostic. La publication exige la réussite de toutes les sorties déclarées.

## Alternatives étudiées

Étendre les options de chaque variante prendrait peu de code pour un deuxième cadrage. Dès qu’une sous-chaîne devient commune à deux des trois variantes, il faudrait aussi représenter son partage et sa durée de vie. Exploiter deux moteurs séparés simplifierait le premier prototype v2 mais imposerait de maintenir deux comportements pour l’orientation, les effets et les reprises.

## Conséquences et vérification

Le chargeur v1 doit préserver les valeurs par défaut, l’ordre, le XMP et les noms de fichiers. Le journal et le port de publication restent les points de reprise du lot. L’exécution parallèle ajoute un coût mémoire à mesurer sur Linux. Les premiers essais doivent comparer l’ancien rendu au nouveau à concurrence un, y compris une erreur au deuxième encodeur et un arrêt après publication. La syntaxe v2 s’ouvre lorsque les exemples v1 passent cette comparaison et qu’une inférence factice alimente trois branches isolées.

## Retour arrière

Pendant la qualification, conserver le rendu linéaire comme référence et garder le YAML v1 exploitable. Avant d’activer v2 en production, documenter le drainage des jobs v2 et la sauvegarde du journal. Un ancien binaire ne peut reprendre un graphe ou un snapshot qu’il ne sait pas lire. [Incréments et stratégie de reprise](../../plans/002-moteur-de-pipelines.md)
