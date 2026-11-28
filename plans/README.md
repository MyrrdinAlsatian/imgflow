# Plans d’implémentation

Chaque plan précise son commit de référence, ses dépendances et ses critères de fin.

## Ordre et statut

| Plan | Titre                                                                         | Priorité                   | Effort        | Dépendances              | Statut                        |
| ---- | ----------------------------------------------------------------------------- | -------------------------- | ------------- | ------------------------ | ----------------------------- |
| 001  | [Borner la concurrence par budget mémoire](001-borner-concurrence-memoire.md) | P2                         | M             | Mesures Linux sous 6 Gio | À mesurer                     |
| 002  | [Moteur de pipelines V0.2](002-moteur-de-pipelines.md)                        | Prochaine version proposée | Par incrément | 001 pour le parallélisme | Audit réalisé, plan à valider |

## Dépendances

La compilation v1 et le premier rendu en graphe peuvent avancer à concurrence un. Les mesures du plan 001 conditionnent l’activation des branches parallèles.

## Constats écartés

- Créer `src/application/steps/` : exige un port abstrayant Sharp sans second
  adaptateur ni besoin concret. `src/domain/` a été extrait à la demande (ADR 0010).
