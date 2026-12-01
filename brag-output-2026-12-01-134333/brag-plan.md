# PixelFlow Headless

Présenter PixelFlow comme un moteur de traitement d’images auto-hébergé. Un fichier YAML définit les sorties, une commande démarre le service, puis un client HTTP soumet une image et récupère les deux fichiers. L’affiche originale Équinoxe est le fil conducteur.

| Temps         | Plan                                                                                                             | Geste et son                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 0–3,82 s      | PixelFlow Headless et l’affiche source. Une phrase situe le moteur et ses deux points d’entrée, CLI et API.      | Installation de l’affiche sur un accent musical.              |
| 3,82–8,74 s   | Lancement du service avec un YAML. Le dossier surveillé et l’adresse locale distinguent les deux voies d’entrée. | La commande apparaît, puis les deux entrées restent lisibles. |
| 8,74–13,64 s  | Le client envoie le PNG sur la route du pipeline studio. La réponse 202 confirme la prise en charge.             | Le reçu apparaît après la requête.                            |
| 13,64–17,47 s | Le client lit le statut grâce à l’identifiant du reçu. Le champ status vaut completed.                           | Le changement de plan et la lecture du statut sont ponctués.  |
| 17,47–23,50 s | Les deux fichiers réellement téléchargés apparaissent à leurs tailles relatives, avec leurs dimensions.          | Pose des deux images, puis fondu de la musique.               |

Paysage 1920 × 1080, 30 images/s. Le ton est concret et technique. Les codes et les dimensions restent affichés après chaque apparition. Les temps de montage servent à lire les commandes.

## Son

Business Moves Vol. 12, environ 110 BPM. Les changements majeurs suivent les accents de 8,74 s et 17,47 s. Un filet de l’ouverture varie légèrement avec l’énergie de la bande musicale. Des sons discrets de clic et de réception ponctuent les appels.

## Texte de partage

PixelFlow Headless transforme une image depuis un service auto-hébergé. Une recette YAML, un envoi par HTTP et deux fichiers à télécharger pour la galerie et son aperçu.
