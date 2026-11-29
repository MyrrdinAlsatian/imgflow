# Planches-contact paginées

- Statut : accepted
- Date : 2026-11-29
- Périmètre : BAT-03

## Décision

L’option `contactSheet` ajoute des pages WebP aux lots normalisés ou
alignés en CLI et par HTTP. Elle réutilise les sorties individuelles
et compose une page à la fois. Les pages gardent la grille et les
dimensions configurées. Les cellules sont attribuées selon le rang
de la source. Un échec laisse sa cellule vide et conserve son diagnostic
dans le manifeste.

Le manifeste relie chaque réussite à une page et à une cellule.
Le service HTTP prédit les noms de toutes les pages à l’admission
et suit leur composition dans `contact-sheet`. Les pages et les
images sont publiées ensemble avec le manifeste.

## Conséquences

La taille de la grille est bornée. Le rendu garde une page active par
lot et partage la file existante. En cas d’interruption avant
publication, la reprise reconstruit les pages depuis les sources
stockées et conserve la même pagination.
