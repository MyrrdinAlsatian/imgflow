---
name: "PixelFlow"
description: "Système de design épuré et technique pour la visualisation et le suivi de pipelines de traitement d'image, inspiré de Linear et Trello."
---

## Overview

PixelFlow est une interface de supervision et d'inspection visuelle pour un service de traitement d'image automatisé piloté par fichier de configuration (`pipeline.config.yaml`). L'esthétique privilégie la clarté immédiate, une hiérarchie typographique nette et des surfaces lumineuses à faible bruit visuel, dans l'esprit de Linear et Trello. Les métriques de latence, les statuts de jobs et les aperçus d'images étape par étape (détourage, recadrage intelligent, redimensionnement, compression, conversion) restent lisibles d'un seul coup d'œil sur ordinateur comme sur mobile.

## Colors

La palette repose sur un fond sauge très pâle (`#F8FAF9`) qui met en valeur les aperçus photographiques sans éblouissement. Le vert forêt (`#00652C` / `#15803D`) ancre les actions principales et les états de succès validés, tandis que le bleu ciel (`#006398`) souligne les étapes actives et les liens techniques.

```yaml
colors:
  success: "#00652C"
  on-success: "#FFFFFF"
  warning: "#9A3412"
  on-warning: "#FFFFFF"
  info: "#006398"
  on-info: "#FFFFFF"
  light:
    primary: "#00652C"
    on-primary: "#FFFFFF"
    primary-container: "#15803D"
    on-primary-container: "#D3FFD5"
    secondary: "#006398"
    on-secondary: "#FFFFFF"
    secondary-container: "#5BB8FE"
    on-secondary-container: "#00476E"
    tertiary: "#97344A"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#B64C62"
    on-tertiary-container: "#FFF1F1"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F8FAF9"
    on-background: "#191C1C"
    surface: "#F8FAF9"
    surface-dim: "#D8DADA"
    surface-bright: "#F8FAF9"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F2F4F3"
    surface-container: "#ECEEED"
    surface-container-high: "#E6E9E8"
    surface-container-highest: "#E1E3E2"
    on-surface: "#191C1C"
    surface-variant: "#DAE6D7"
    on-surface-variant: "#3F493F"
    outline: "#6F7A6E"
    outline-variant: "#BECABC"
    inverse-surface: "#2E3131"
    inverse-on-surface: "#EFF1F0"
    inverse-primary: "#79DB8D"
  dark:
    primary: "#79DB8D"
    on-primary: "#003916"
    primary-container: "#15803D"
    on-primary-container: "#D3FFD5"
    secondary: "#93CCFF"
    on-secondary: "#003351"
    secondary-container: "#3198DC"
    on-secondary-container: "#001221"
    tertiary: "#FFB2BD"
    on-tertiary: "#630A25"
    tertiary-container: "#B64C62"
    on-tertiary-container: "#FFF1F1"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#111414"
    on-background: "#E1E3E2"
    surface: "#111414"
    surface-dim: "#111414"
    surface-bright: "#363A39"
    surface-container-lowest: "#0B0F0F"
    surface-container-low: "#191C1C"
    surface-container: "#1D2020"
    surface-container-high: "#272B2A"
    surface-container-highest: "#323535"
    on-surface: "#E1E3E2"
    surface-variant: "#3F493F"
    on-surface-variant: "#BECABC"
    outline: "#889487"
    outline-variant: "#3F493F"
    inverse-surface: "#E1E3E2"
    inverse-on-surface: "#2E3131"
    inverse-primary: "#006D30"
```

## Typography

La typographie associe **Outfit** pour les titres et indicateurs clés, **Geist** pour l'interface et les libellés d'étapes, et **Geist Mono** pour les extraits de configuration YAML, les dimensions en pixels et les poids de fichiers. Tous les chiffres de métriques utilisent `tabular-nums` pour aligner les colonnes.

```yaml
typography:
  display-md:
    fontFamily: "Outfit"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.5px
  display-md-mobile:
    fontFamily: "Outfit"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Outfit"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Outfit"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Geist"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Geist"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Geist"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Geist"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Geist"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "Geist Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

La mise en page s'appuie sur une grille fluide sur mobile et un conteneur centré (`max-w-7xl`, 1280px) sur desktop, avec une échelle stricte basée sur 4px/8px. Les cartes de jobs et l'inspecteur d'étapes respirent grâce aux espacements `gap` plutôt qu'à des bordures épaisses.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

L'interface adopte une hiérarchie par couches tonales et bordures fines (`1px` `outline-variant`) façon Trello/Linear : les cartes actives utilisent `surface-container-lowest` (`#FFFFFF`) avec une ombre ambiante très discrète (`shadow-sm`), posées sur le fond `surface` (`#F8FAF9`), tandis que les blocs de configuration et vignettes d'étapes secondaires reposent sur `surface-container-low` (`#F2F4F3`).

## Shapes

Les conteneurs et cartes de jobs utilisent un rayon modéré de `10px` (`md`), les boutons et champs de saisie `6px` (`sm`), les badges techniques et tags de format `4px` (`xs`), et les pastilles de statut `9999px` (`full`).

```yaml
rounded:
  xs: 4px
  sm: 6px
  DEFAULT: 8px
  md: 10px
  lg: 14px
  full: 9999px
```

## Motion & Micro-interaction

Les transitions restent brèves et précises : les changements d'état au survol et la sélection d'onglets d'étapes s'exécutent en `100ms`, tandis que l'ouverture d'un inspecteur de job ou d'un panneau de configuration s'anime en `200ms` avec décélération franche.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Ton** : Précis, factuel et direct, orienté efficacité technique sans jargon superflu.
- **Casse** : Casse de phrase (*Sentence case*) pour tous les titres, onglets et boutons.
- **Libellés d'action** : Verbes à l'infinitif ou nominaux courts (*Relancer le job*, *Voir le YAML*, *Comparer avant/après*).
- **Chiffres et unités** : Toujours préciser l'unité (`Mo`, `Ko`, `ms`, `px`, `%`) avec espaces insécables et alignement tabulaire (`tabular-nums`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
