# Vues de service et de stockage en lecture seule

- Statut : accepted
- Date : 2026-11-30
- Périmètre : variante avec interface
- Complète : [0038](0038-job-monitor.md) et [0041](0041-edge-fsd.md)

## Décision

Le point d’entrée avec interface injecte un port de présentation dans le
serveur commun. Les vues Edge des couches `pages` affichent les paramètres
effectifs, les modèles configurés et chargés, les dossiers et les préfixes
S3. Le serveur headless ne sert ni ces vues ni leurs ressources. Le document
initial ne contient pas les données de configuration ; les fragments
réutilisent l’authentification Bearer du serveur.
Les chemins locaux sont relatifs au dossier du fichier de configuration ; un
chemin sur un autre volume est masqué. Chaque source et destination présente
son adresse et son état, avec la région et le volume en plus pour S3. Pour un
dossier local, l’état vérifie sa présence, pas les permissions.

Le navigateur charge htmx et la feuille Tailwind depuis le serveur local.
Pour ne pas modifier la présentation du tableau de bord existant, cette feuille
inclut le thème et les utilitaires mais pas le preflight Tailwind. Le jeton
reste en mémoire et n’est ajouté qu’aux requêtes de ces vues. Les réponses
erronées ne remplacent pas le contenu de la page.

La vérification S3 est un POST explicite protégé par des en-têtes non simples
et l’authentification configurée. Elle énumère les objets courants des
préfixes utilisés, sans double comptage des préfixes d’ingestion imbriqués.
Les requêtes concurrentes partagent une vérification bornée à 60 secondes.
L’échec est journalisé et ne retourne jamais un volume partiel ; le résultat
n’est pas conservé après la visite.

## Conséquences

La liste S3 peut être longue et facturable. Son succès indique seulement que
les préfixes sont lisibles, sans prouver que les publications sont autorisées.
Le volume ne comprend pas les versions historiques. Les dossiers locaux et
S3 peuvent être configurés simultanément. En développement, le lancement de
la variante avec interface construit d’abord les ressources locales.
