# Design system

Direction : **briefing tactique**. Interface sombre, dense mais lisible, inspirée du support de
présentation CS2 de Pika-PPT (référence visuelle uniquement, aucune ressource copiée). Le produit
est un outil de travail : hiérarchie nette, données en chasse fixe, accent ambre réservé à l'action
principale et à l'état actif.

Implémentation : `packages/ui` (`tokens.css` + composants React), consommé par `apps/web` via
Tailwind 4 (`@import '@pika-tactics/ui/tokens.css'`, `@source` sur `packages/ui/src`).

## Tokens

| Token                                    | Valeur                            | Usage                                                                                |
| ---------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| `bg`                                     | `#0B0F14`                         | Fond de page                                                                         |
| `bg-2`                                   | `#151C25`                         | Barre latérale, panneaux                                                             |
| `raised`                                 | `#1C2632`                         | Survol, éléments surélevés, champs actifs                                            |
| `overlay`                                | `#222E3C`                         | Menus, dialogues                                                                     |
| `line` / `line-strong`                   | `#2A3747` / `#3A4B60`             | Bordures, séparateurs, bordures de champs                                            |
| `fg` / `fg-2` / `fg-3`                   | `#F1F5F9` / `#94A3B8` / `#8593A8` | Texte principal, secondaire, tertiaire                                               |
| `accent`                                 | `#F59E0B`                         | Action principale, élément actif, surtitres                                          |
| `side-ct` / `side-t`                     | `#3B82F6` / `#D97706`             | Camps CT / T (préfixe `side-` : un token `t` entrerait en collision avec `border-t`) |
| `success` / `danger` / `info` / `violet` | —                                 | États, rôles in-game                                                                 |
| `leetify`                                | `#F84982`                         | Liens « View on Leetify » et étiquette des données Leetify uniquement (ADR 0019)     |

Contrastes vérifiés (WCAG 2.2) : `fg-2` ≥ 5.9:1 et `fg-3` ≥ 4.9:1 sur `bg`, `bg-2`, `raised` ;
texte `accent-fg` sur `accent` 8.9:1 ; `leetify` 5.7:1 sur `bg`, 5.1:1 sur `bg-2`, 4.6:1 sur
`raised`. Ne pas poser de petit texte `fg-3` sur `overlay` (4.4:1).

Rayons volontairement faibles (2–6 px), ombres sombres, utilitaires : `bevel-br`/`bevel-tl`
(angle coupé), `tactical-grid` (quadrillage discret), `eyebrow` (surtitre en capitales espacées),
`focus-ring`.

## Typographie

| Rôle    | Police           | Graisses | Usage                                                       |
| ------- | ---------------- | -------- | ----------------------------------------------------------- |
| Display | Barlow Condensed | 600–800  | Titres, boutons, libellés de navigation, badges (capitales) |
| Texte   | DM Sans          | 400–700  | Corps de texte, formulaires                                 |
| Mono    | JetBrains Mono   | 400      | SteamID64, versions, horodatages, identifiants              |

Polices servies localement via `@fontsource/*` 5.3.1 — **SIL Open Font License 1.1** (vérifié dans
les paquets) : redistribution autorisée, y compris intégrée à une application. Aucune requête vers
un CDN de polices.

## Composants (`@pika-tactics/ui`)

`Button` (primary, secondary, ghost, outline, danger ; sm/md/lg/icon ; `asChild`, `loading`),
`Panel`/`PanelHeader`/`PanelBody` (option `bevel`), `Badge`/`SideBadge`, `Input`, `Textarea`,
`NativeSelect`, `Label`, `Field` (libellé, aide, erreur reliés par `aria-describedby`), `Switch`,
`Dialog` (titre et libellé de fermeture obligatoires), `DropdownMenu`, `ContextMenu`, `Tooltip`,
`Table`, `Avatar`, `Skeleton`, `EmptyState`, `Callout`, `Stat`, `Kbd`.

Primitives Radix (`radix-ui`, MIT) pour le focus, le clavier et l'ARIA ; icônes `lucide-react`
(ISC), toujours `aria-hidden` à côté d'un texte ou d'un `aria-label`.

## Règles

- **Pas de fausse fonctionnalité** : un module non livré apparaît grisé avec sa version prévue,
  sans lien. Les blocs du tableau de bord sans données expliquent pourquoi (pas de faux KPI).
- **Accessibilité** : navigation clavier complète, lien d'évitement, `aria-current` sur la page
  active, focus visible (`focus-visible`), formulaires étiquetés, messages d'erreur en
  `role="alert"`, confirmations en `role="status"`. `prefers-reduced-motion` et la préférence
  utilisateur « Réduire les animations » (`data-reduced-motion`) coupent les animations.
- **Responsive** : barre latérale fixe ≥ 1024 px, tiroir en dessous ; tableaux qui masquent les
  colonnes secondaires ; vérifié à 1440, 820 et 390 px (captures Playwright, `tests/e2e/visual.spec.ts`
  avec `E2E_VISUAL=1`).
- **Langues** : aucun texte en dur ; FR et EN ont les mêmes clés (`apps/web/messages`).
- **Marque** : bloc « PT » ambre à coin coupé + logotype condensé. Aucun logo Valve ou Steam
  reproduit ; le bouton de connexion nomme Steam en texte.

## À venir

Tactical Board (v0.2) : palette de calques et d'outils, poignées de sélection, tokens de joueurs
CT/T, couleurs d'utilitaires (fumée, flash, molotov, HE) à définir dans ce document avant
implémentation.

## Données Leetify (0.7)

Toute page affichant des données Leetify porte le logo officiel « Data provided by Leetify »
(variante blanche pour fond sombre, `apps/web/public/brand/leetify/`), non modifié, relié à
`https://leetify.com/`, jamais plus visible que la marque Pika Tactics ni utilisé comme icône
(composants `LeetifyAttribution` et `LeetifyBadge`). Les liens « View on Leetify » sont en gras,
soulignés, couleur `leetify`. Les noms de métriques restent ceux de Leetify (identiques en FR et
en EN) ; les données propres à Pika Tactics sont étiquetées « Donnée Pika Tactics ».
