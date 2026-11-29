# Plans d’implémentation

Chaque plan précise son commit de référence, ses dépendances et ses critères de fin.

## Ordre et statut

| Plan | Titre                                                                         | Priorité                                | Effort        | Dépendances              | Statut                            |
| ---- | ----------------------------------------------------------------------------- | --------------------------------------- | ------------- | ------------------------ | --------------------------------- |
| 001  | [Borner la concurrence par budget mémoire](001-borner-concurrence-memoire.md) | P2                                      | M             | Mesures Linux sous 6 Gio | À mesurer                         |
| 002  | [Étapes linéaires, cache et branches](002-moteur-de-pipelines.md)             | Premier lot : poids cible et responsive | Par incrément | 001 pour le parallélisme | Ordre retenu, réalisation à venir |

## Dépendances

Les traitements web et de composition utilisent le moteur v1. Le cache s’intègre d’abord au rendu linéaire, puis le moteur à branches est comparé à cette référence. Les mesures du plan 001 conditionnent l’activation des branches parallèles.

## Constats écartés

- Créer `src/application/steps/` : exige un port abstrayant Sharp sans second
  adaptateur ni besoin concret. `src/domain/` a été extrait à la demande (ADR 0010).
