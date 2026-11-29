# Aperçus ThumbHash dans le manifeste

- Statut : accepted
- Date : 2026-11-29
- Périmètre : aperçus des variantes d’un export YAML v1

## Contexte

WEB-03 ajoute un aperçu compact que le client peut afficher pendant le
chargement d’une image. Une variante peut redimensionner, filtrer ou
aplatir l’image et donc différer du résultat des étapes communes.

## Décision

`preview: thumbhash` active le calcul dans un export avec `manifest: true`.
L’adaptateur Sharp échantillonne en RGBA le fichier déjà encodé en limitant
son grand côté à 100 pixels. La bibliothèque officielle ThumbHash, épinglée
en version 0.1.1, calcule l’empreinte. Elle fournit une implémentation
JavaScript et ses déclarations TypeScript, sans dépendance ni binaire natif.
[Bibliothèque ThumbHash](https://github.com/evanw/thumbhash)

Chaque entrée image du manifeste v1 peut recevoir l’objet `preview` avec
l’algorithme et sa valeur Base64. Ce champ facultatif conserve le schéma v1.
Les aperçus sont calculés dans le staging. Une erreur identifie la variante
et suit les règles de nouvelle tentative de l’export.

## Alternatives et conséquences

Un aperçu issu des étapes communes serait moins coûteux, mais ignorerait les
effets et la transparence propres à chaque fichier. Le décodage des fichiers
encodés ajoute un coût par sortie quand l’option est activée. ThumbHash
encode la transparence et donne un rapport largeur-hauteur approximatif.
[Format ThumbHash](https://evanw.github.io/thumbhash/)

## Vérification et retour arrière

Le test HTTP décode les empreintes du manifeste et contrôle la transparence du
WebP ainsi que l’opacité du JPEG. Le chargeur refuse l’option sans manifeste.
Retirer `preview: thumbhash` désactive le calcul pour les prochains jobs.
