# Variantes avec interface et headless

- Statut : accepted
- Date : 2026-11-30
- Périmètre : points d’entrée, compilation Node et images Docker

### Contexte

Le tableau de bord de supervision livré pour INF-02 consomme l’API HTTP de
PixelFlow. Un intégrateur doit pouvoir distribuer une autre interface et
utiliser le même moteur et les mêmes contrats.

### Décision

Les deux points d’entrée invoquent la même CLI. Celui de la variante avec
interface injecte le document de supervision au démarrage du serveur HTTP.
Le point d’entrée headless compose les mêmes commandes avec le serveur API
seul. Dans les deux cas, `settings.http` active le serveur et porte ses
paramètres.

La compilation suit le graphe d’imports de chaque point d’entrée. Le tableau
de bord est absent de `dist-headless/` et de la cible Docker `headless`.
Un réglage au démarrage qui masquerait la page laisserait le fichier
d’interface dans les livrables.

### Conséquences

La variante avec interface reste la valeur par défaut des commandes
historiques et de l’image Docker. Le YAML, l’API de jobs et l’authentification
sont communs. Les deux chaînes de compilation et les deux points d’entrée
sont exécutés par `pnpm check`. La couverture HTTP vérifie que le tableau de
bord est servi dans la variante avec interface et que l’API répond sans lui.
