# Aperçus LQIP des variantes responsive

- Statut : accepted
- Date : 2026-12-02
- Périmètre : WEB-02 et WEB-03

## Décision

Une variante avec `widths` peut activer `lqip: true`. Chaque fichier
responsive encodé sert de source à un WebP proportionnel de 24 × 24 pixels
au maximum, à qualité 35. Son nom se termine par `.lqip.webp` après le nom
complet de la variante, ce qui conserve la largeur réelle et le format.

## Conséquences

Le manifeste facultatif relie le fichier source à son aperçu par un champ
`lqip`. Les aperçus sont publiés dans le même lot que les variantes et
figurent dans les sorties HTTP après publication. Le `.srcset` liste les
variantes principales. La limite des sorties des recettes HTTP tient compte
des aperçus demandés, et le budget WebP de la variante s’applique à ses images
principales.
