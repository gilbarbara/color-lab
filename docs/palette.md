# Palette System

Technical reference for the multi-color palette system.

## Design Principles

- **URL = Source of Truth**: The palette is never stored anywhere else in the browser. [Drafts](#color-drafts) aren't part of it, and are kept for the session only
- **Stable IDs**: each `ColorEntry` has a UUID, used for active-color tracking and store reconciliation (not surfaced in URLs)
- **Human-readable URLs**: No base64, path-based format
- **Max 10 colors** per palette

---

## URL Format

> Color values in the URL are always OKLCH. See [`color-mode.md`](./color-mode.md) for the full color-format contract (input mode, palette display, URL).

```
/p/{Name}-{Value}[-{Options}]/...?{GlobalOptions}
```

### Delimiters

| Char | Purpose |
| --- | --- |
| `/` | Between colors |
| `-` | Between name, value, options |
| `_` | **Inside** a value only — between L, C, H in OKLCH, and between the components of a curve range/peak |
| `:` | Between key:value in per-color options |
| `,` | Between multiple per-color options |
| `?` | Global options (query params) |
| `+` | Space in color names |

`_` never appears as a top-level separator, which is what keeps it from colliding with the `,`/`:`/`-` option delimiters.

### Color Values

OKLCH is the only format **emitted** by the encoder. Hex is **accepted on parse** for back-compat with shared/saved legacy URLs — converted to OKLCH on load via `urlToColorValue` in `src/utils/url.ts`. Legacy URLs are also canonicalised in the address bar on load — `useUrlSync` calls `window.history.replaceState(null, '', canonicalUrl)` so shared legacy links converge to the OKLCH form for everyone (no back-button pollution). See [Runtime Sync &amp; Identity](#runtime-sync--identity).

| Format       | URL Example    | Parsed Value             | Direction    |
| ------------ | -------------- | ------------------------ | ------------ |
| OKLCH        | `64_0.142_329` | `oklch(64% 0.142 329)`   | emit + parse |
| Hex (legacy) | `FF0044`       | `oklch(...)` (converted) | parse only   |

OKLCH lightness in URLs is a percentage (`64` = `64%`), except at 1% and below, which is written in the legacy `0_1` form (`0.008` = `0.8%`): the parser reads anything up to 1 that way. The legacy `0_1` form (`0.64_0.142_329`) is still accepted by the parser.

### Option Keys

| Short | Full Name          | Type            | Default       |
| ----- | ------------------ | --------------- | ------------- |
| `i`   | steps              | number (3–20)   | 11            |
| `n`   | minLightness       | number (0–1)    | 0.26          |
| `x`   | maxLightness       | number (0–1)    | 0.97          |
| `f`   | lightnessCurve     | curve (0.1–5)   | 1.3           |
| `c`   | chromaCurve        | curve (0–1)     | 0             |
| `h`   | hueShift           | curve (±90)     | 0             |
| `s`   | saturation         | number (0–100)  | (from color)  |
| `o`   | saturationOverride | boolean         | false         |
| `m`   | mode               | `l`/`d`/`r`     | `l` (light)   |
| `k`   | lock               | number          | -             |
| `v`   | variant            | enum            | -             |
| `g`   | group              | `b`/`n`/`s`/`d` | - (ungrouped) |
| `l`   | isLocked           | `1`             | - (unlocked)  |

All keys except `s`, `o`, `g` and `l` are valid in both places they can appear: the query string (global) and a color segment (per-color override). `s`/`o` are query-only — saturation is palette-wide, so `ColorOverrides` has no such key and a `s:` chunk in a color segment is ignored. `g`/`l` are color-only.

**`m` (mode)** — `l` = light, `d` = dark, `r` = reversed. `MODE_SHORT` in `../src/utils/url.ts` is the single source of truth for the codes; `SCALE_MODES` in `../src/config/scale.ts` lists the modes.

**`s` (saturation)** — only emitted when `o=1`, and only then does it survive a parse (`reconcileSaturation`). With the override off it has no effect on the scale, so writing it would let the store hold a value the URL cannot express. Legacy URLs carrying an inert `s=` are silently dropped on load.

**`k` (lock)** — a step key, not a free string. Reconciled against `getScaleStepKeys(steps)` on parse (`reconcileLock`) and dropped if it isn't one of them, so a lock that doesn't exist at the current step count can never reach `scale()`.

**`v` (variant)** — one of `deep`, `neutral`, `pastel`, `subtle`, `vibrant` (`SCALE_VARIANTS` in `../src/config/scale.ts`). Anything else drops.

**Curve values (`f`, `c`, `h`)** — all three accept the same three shapes; the shape carries the UI mode (Simple vs Split / movable peak):

| Shape  | URL form       | Example      | Parses to                        |
| ------ | -------------- | ------------ | -------------------------------- |
| scalar | `NUMBER`       | `f=1.8`      | `number` (Simple)                |
| range  | `LOW_HIGH`     | `h=0.2_0.8`  | `ScaleRange` (Split)             |
| peak   | `pAMOUNT_PEAK` | `c=p0.3_0.5` | `ScaleChromaPeak` (**`c` only**) |

For `h` (hueShift), a scalar means symmetric drift. See `serializeCurveOptionValue` / the curve parser in `../src/utils/url.ts`.

`g` rides in the same chunk but is **not a scale option**: it is organizational metadata (see [Color Groups](#color-groups)), parsed by `parseGroup` and never routed through `OPTION_KEYS` or fed to `scale()`. An unknown code parses as ungrouped. `l` works the same way (see [Locked Colors](#locked-colors)); anything but `1` parses as unlocked.

Out-of-range and unparseable options are dropped silently rather than clamped, so a hand-edited URL can never put type-violating state into the store. Color values are more lenient: hue wraps to 0–360 and chroma clamps to the P3 gamut, while lightness outside 0–100% drops the color.

### URL Examples

**Emitted form** (what `serializePaletteToUrl` produces today):

```
# Simple (2 colors)
/p/Primary-63.269_0.25404_19.902/Secondary-65.133_0.13204_265.764

# Per-color overrides
/p/Primary-63.269_0.25404_19.902-x:0.95,m:d/Secondary-65.133_0.13204_265.764

# Global options
/p/Primary-63.269_0.25404_19.902?f=1.8&i=15

# Spaces in names
/p/Brand+Primary-63.269_0.25404_19.902/Brand+Secondary-65.133_0.13204_265.764

# Color groups (metadata, same chunk as the options)
/p/Primary-63.269_0.25404_19.902-g:b/Gray-37.91_0_0-x:0.96,g:n

# Reversed mode
/p/Primary-63.269_0.25404_19.902?m=r

# Curve options: scalar, range (Split), peak (chromaCurve only)
/p/Primary-63.269_0.25404_19.902?f=1.8&h=0.2_0.8&c=p0.3_0.5

# Locked step + variant
/p/Primary-63.269_0.25404_19.902?k=500&v=vibrant
```

**Legacy input form** (still parsed for back-compat — rewritten to canonical OKLCH in the address bar on load):

```
# Hex value
/p/Primary-FF0044/Secondary-698CE0

# OKLCH lightness as 0-1 (now emitted as percentage)
/p/Primary-0.64_0.142_329

# Mixed value formats
/p/Primary-FF0044-x:0.95/Secondary-0.64_0.142_329?f=1.8&o=1
```

---

## Types

### ColorEntry

```typescript
interface ColorEntry {
  group?: ColorGroup; // 'brand' | 'neutral' | 'semantic' | 'decorative'
  id: string; // UUID, assigned on creation
  isLocked?: boolean; // undefined when unlocked, never false
  name: string;
  overrides?: Partial<ScaleOptions>;
  value: OklchString; // branded; minted only via toOklch()
}
```

### OklchString

Storage invariant is enforced at the type level. `OklchString` is a branded `string` defined in `src/types.ts`:

```typescript
type OklchString = string & { readonly __brand: 'OklchString' };
```

The only constructor is `toOklch(value: string): OklchString` in `src/utils/color.ts`, which validates via `isValidColor` (throws on invalid or out-of-range input), clamps chroma to the P3 gamut, and canonicalises via `formatOklch`. Every write to `ColorEntry.value` flows through `toOklch()` — `addColor`, `createPalette`, the URL parser (`urlToColorValue`), and the in-app color edit handlers all wrap their inputs at the boundary. Direct `as OklchString` casts are a code smell.

### GlobalScaleOptions

Extends `ScaleOptions` (`Omit<ScaleOptionsBase, 'format'>` from colorizr), which contributes `lock`, `variant`, and `mode`.

```typescript
interface GlobalScaleOptions extends ScaleOptions {
  chromaCurve: number;
  lightnessCurve: number;
  maxLightness: number;
  minLightness: number;
  saturation: number;
  saturationOverride: boolean; // If false, use color's natural saturation
  steps: number;
}
```

### GeneratorState

```typescript
interface GeneratorState {
  colors: ColorEntry[]; // 1-10 colors
  globalOptions: GlobalScaleOptions;
}
```

---

## State Flow

`generatorStore` is the hub. URL and components are both bidirectional satellites.

```
                          ┌──────────────────┐
                          │   URL (router)   │
                          └────────┬─────────┘
                                   │
                          parse ↑↓ push
                                   │
                          ┌────────▼─────────┐
                          │   useUrlSync()   │  bidirectional bridge,
                          │  (in Generator)  │  called once at mount
                          └────────┬─────────┘
                                   │
              pure functions       │
              from generator.ts ────►│
              (addColor,           │
               removeColor,        ▼
               updateColor, ...) ┌──────────────────────┐
                                 │    generatorStore      │
                                 │  (Zustand, hub)      │
                                 │  - colors            │
                                 │  - globalOptions     │
                                 │  - activeColorId     │
                                 └────────┬─────────────┘
                                          │
                                  read ↑↓ act
                                          │
                                 ┌────────▼─────────┐
                                 │   useGenerator() │  keyed selector:
                                 │                  │  - store fields + actions
                                 │                  │  - computed values, each
                                 │                  │    subscribing only to the
                                 │                  │    slice it needs
                                 └────────┬─────────┘
                                          │
                                          ▼
                                 ┌────────────────────────────┐
                                 │    Components              │
                                 │  ColorItem, Scale, ... │
                                 └────────────────────────────┘
```

Components never read `generatorStore` directly — always via `useGenerator`.

### Narrowed subscriptions

`colors` gets a new array identity on every edit — including every frame of a slider drag — so a component that selects it re-renders constantly, even when all it needed was a narrow fact about the palette. `useGenerator` (`../src/hooks/useGenerator.ts`) closes that gap by projecting `colors` down to primitives — the seed value, the color count, the used groups — and deriving each computed value back from its projection. A consumer that needs only the fact subscribes to the fact, not the array, and a value-only edit never reaches it.

`generatorUrl` is the exception: it serializes every color, so it genuinely depends on `colors`.

`COLOR_PROJECTIONS` and `COMPUTED_DEPS` in that file are the source of truth for which keys exist and what each subscribes to — read them rather than a list here. A component that needs the colors only _at click time_, never to render, should skip the subscription entirely and read them from `useGeneratorStoreApi().getState()`, as `AddColor` and `ReorderColors` do.

### Active color tracking

`activeColorId: string | null` lives on the store (`../src/stores/generatorStore.ts`). It marks which `ColorEntry` is currently focused in the sidebar — drives highlight, scroll-into-view, and the active-slider panel.

- Initial value: first color's `id`
- Set explicitly by `setActiveColor(id)` action
- Auto-updated by `addColor` (new color becomes active) and `removeColor` (falls back to a neighbor)
- Surfaced through `useGenerator()` for component consumption
- **Not persisted in URL** — ephemeral UI state, reset on reload

---

## Runtime Sync & Identity

How the URL and store stay in sync at runtime. Written from `../src/hooks/useUrlSync.ts`, `../src/hooks/usePaletteIdSync.ts`, and `../src/providers/GeneratorStoreProvider.tsx` — the source is the authority; line refs are anchors, not contracts.

### Routing constraint

`/` and `/p/*` are `force-dynamic` (SSR per request) and the only routes that mount `GeneratorStoreProvider` (`../app/(generator)/layout.tsx`). The provider calls `useSearchParams`, which would force any page in its subtree to client-render — so static pages (`/about`, `/privacy`, …) must stay out of that tree.

### Store seeding

`GeneratorStoreProvider` creates the per-request store once via `useRef`. On `/p/*` it parses the URL (`parsePaletteFromUrl`); elsewhere (or when the URL is unparseable) it reuses the server-generated `fallbackPalette` prop (created once in the generator layout). Both server and first client render run the same branch on the same input, so SSR and hydration match — generating a random palette independently on each side is what previously caused hydration mismatches.

### `useUrlSync` — three effects

Called once in Generator. The store follows the URL; there is no competing persisted copy.

1. **URL → store (hydrate).** Runs on nav / back-forward / address-bar change. Guard: returns early if `decoratePaletteUrl(storeUrl, { id }) === currentUrl`. Otherwise applies URL state, **preserving existing color `id`s by index** to avoid needless re-renders (a restored color gets a new id when its parsed one is already in use). Dropped colors → toast + `history.replaceState` to the cleaned URL; legacy hex / 0–1-OKLCH forms → `history.replaceState` to canonical; unparseable `/p/…` → `replaceState` reflecting the already-seeded store. An `applyingFromUrl` ref marks this write so effect 3 skips it — without it, applying the URL on `popstate` re-commits the same URL and the extra `pushState` clobbers the forward-history entry, breaking the Forward button.
2. **Interaction pause.** A `MutationObserver` watches `data-interacting="true"` (set by ColorPicker / ChannelSliders). While set, URL writes pause; two frames after release, once the gesture's last value has reached the store, it flushes once. Keeps a drag from churning history.
3. **store → URL (commit).** A store subscription fires on `colors`/`globalOptions` change → commit with `push`; on `name`-only change → commit with `replace` (metadata isn't worth a history entry), unless the address bar already shows another palette: right after Back, `usePaletteIdSync` restores a saved name before effect 1 has loaded that palette, and writing then would overwrite it. Skips when paused or `applyingFromUrl`, and when the serialized palette is the one the URL already shows — so a slider dragged out and back, or a draft edit, adds no dead history entry. Also seeds `appStore.sessionPalettePath` for the palette the provider created (no store change fires for it).

### History API, not router

Palette commits use `window.history.pushState`/`replaceState`, **not** `router.push`/`router.replace`. On these force-dynamic routes, router navigation does a server round-trip that re-renders the generator subtree — closing an open popover and desyncing a controlled slider mid-edit. `pushState`/`replaceState` integrate with the Next router (`usePathname`/`useSearchParams` update, back/forward works) without that round-trip. Do not change these to router calls.

`router.replace` (+ `ROUTER_NAVIGATION_OPTIONS`, `{ scroll: false }`) is used **only** for saved-palette identity strips (below) — a genuine navigation correction, not a palette edit.

### Saved-palette identity (`usePaletteIdSync`)

Called once alongside `useUrlSync`; owns the `?id=` query only (colors are `useUrlSync`'s job). Auth-gated:

- Validates the id against the `palettesStore` cache first, then the API.
- On a match owned by the user: canonicalizes the stored URL and fire-and-forget-migrates it in Firestore when the structural form changed (migration write omits `updatedAt`), then `setPalette` writes `appStore` `paletteId`/`paletteName` and seeds the working store's name.
- Ignores the API result if the URL no longer has that id by the time it arrives. While it loads, `useUrlSync` keeps the URL's `id` on every edit, so the edited palette stays attached.
- Strips the id with `router.replace` when unauthenticated, or not-found / forbidden / not-owned, and clears `appStore`.

### Logo restore

`appStore.sessionPalettePath` is an in-memory convenience (written by `useUrlSync`, not persisted) so the Header logo can return to the palette being worked on. Not a source of truth; reload falls back to `/`.

---

## Key Functions

### `../src/utils/generator.ts`

| Function | Purpose |
| --- | --- |
| `createPalette(color?)` | Create fresh palette (random color if none) |
| `filterColorsByGroups(colors, groups)` | Narrow colors to the selected groups (empty selection = all; ungrouped excluded otherwise) |
| `getDraftEntry(original, draft)` | A draft as a full `ColorEntry`, named `<name> draft` |
| `rekeyDrafts(drafts, previous, next)` | Re-attach drafts to their originals after a URL-driven palette change |
| `getUsedGroups(colors)` | Distinct groups present in the palette, in `COLOR_GROUPS` key order |
| `getDefaultGlobalOptions(color)` | Compute defaults from color's saturation |
| `getDefaultColorName(index)` | Default name for new color slots (`Primary`, `Secondary`, …, `Color N`) |
| `getEffectiveOptions(color, global)` | Merge global + per-color overrides; an invalid lock or crossed lightness range falls back to the global one |
| `addColor(state, value, name?)` | Add color (max 10), with the first free default name when none is given |
| `addColorAfter(state, id, color)` | Insert a color after another (max 10) |
| `removeColor(state, id)` | Remove color (min 1) |
| `reorderColors(state, orderedIds)` | Reorder by id — unknown ids skipped, ids missing from the list appended; returns the same ref on a no-op |
| `updateColor(state, id, updates)` | Update color entry |
| `setColorOverride(state, id, updates)` | Merge per-color overrides (strips keys equal to global) |
| `clearColorOverrides(state, id)` | Remove all per-color overrides |
| `updateGlobalOptions(state, updates)` | Update global options |
| `resetGlobalOptions(state)` | Reset to defaults (keeps colors) |
| `resetPalette()` | Full reset (new random color) |

Enforces `MAX_COLORS` (defined in `../src/config/globals.tsx`, imported here — not re-exported).

### `src/utils/url.ts`

| Function | Purpose |
| --- | --- |
| `serializePaletteToUrl(state)` | `GeneratorState` → structural URL path + global-options query (OKLCH-only output) |
| `parsePaletteFromUrl(url)` | URL string → `ParsedPalette \| null` (accepts hex on parse for back-compat) |
| `getPaletteIdFromUrl(search)` | Extract `id` from query string (`null` if absent) |
| `decoratePaletteUrl(url, { name?, id? })` | Add/keep/remove `name` + `id` query params; tri-state per field (`undefined` keeps, `null` removes, string sets). Single source for ordering (name before id, id terminal) |
| `stripPaletteIdentity(url)` | Remove both `name` and `id` — `decoratePaletteUrl(url, { id: null, name: null })` |
| `canonicalizeUrl(url)` | Round-trip parse + serialize to current OKLCH form; returns input unchanged if parse fails or any color dropped; preserves `id` |
| `buildUrl(slug, searchParams)` | Reconstruct `/p/{slug}?{query}` from Next route params (flattens array-valued params) |
| `colorId(segment, index)` | Stable hash-based color id from segment + index (SSR/CSR parity; avoids `uuid()` hydration drift) |

Also exports type `ParsedPalette = { state: PaletteState; dropped: string[] }` — `dropped` lists named slots whose segments failed to parse.

---

## Saturation Behavior

The `saturationOverride` flag controls saturation handling:

- **`saturationOverride: false`** (default): Each color uses its natural saturation. The global `saturation` value is ignored.

- **`saturationOverride: true`**: All colors use the global `saturation` value, overriding their natural saturation.

`saturation` is seeded from the first color's chroma (as a 0–100 percentage) at the moment the override is enabled, and nothing keeps it in sync afterwards. **Treat it as live only while the override is on.** With the override off it is dead state — a remove or reorder re-bases the color-derived default out from under it — so never read it unguarded; derive the baseline from the current first color via `getDefaultGlobalOptions(colors[0].value)`.

The boundaries enforce this so no reader has to: the URL drops `s=` on serialize and on parse unless `o=1` is set, and `ColorOverrides` has no `saturation` key, so a color can never carry one to de-duplicate against.

---

## Color Groups

An optional organizational label on a color — `brand`, `neutral`, `semantic`, or `decorative` (`COLOR_GROUPS` in `../src/config/globals.tsx` owns the labels, descriptions, and URL codes). It has no effect on scale generation.

**Assignment** happens in `ColorGroupMenu`, which renders on two surfaces — the sidebar color card (`ColorList/ColorActions.tsx`) and the palette scale row (`Palette/Scale.tsx`) — discriminated by a `source` prop for analytics. Re-picking the current group, or picking `None`, unassigns. The group is palette state: it lives on `ColorEntry.group` and round-trips through the URL as `g:{code}`.

**Filtering** is a _view lens_, not a selection. `appStore.groupFilter` (a `ColorGroup[]`, in-memory only — never persisted, so a reload starts at "All") is toggled by the chips in `Palette/GroupToolbar.tsx`, which only renders groups actually in use. `useGroupFilteredColors` applies it to `Palette/Grid` and `Palette/List`. Nothing else reads it: **Export All, Share, and the sidebar color list always act on the whole palette.**

The filter drops back to "All" on: a reload, New Palette (`clearPalette`), **adding a color**, and **loading a different palette**. The last two go through `appStore.resetGroupFilter()`:

- **Adding a color** (`Generator/Panel/AddColor.tsx`) — the new color is ungrouped, and an active filter excludes ungrouped colors, so it would land in the sidebar but never appear in the palette view.
- **Loading a different palette** (`useGroupFilterSync`, on mount) — `appStore` is a module singleton, but the generator store is per-palette (created in a ref by `GeneratorStoreProvider`), so a new store instance means a newly loaded palette. Without this, filtering `Brand` on palette A and then opening palette B from `/palettes` (a `next/link` client-side nav, so the store survives) would render B silently filtered if B also uses `Brand`.

`resetGroupFilter` and `pruneGroupFilter` are bookkeeping, not user actions: unlike `setGroupFilter`/`toggleGroupFilter` they must **not** touch `showPreview` (which is persisted), or an unrelated edit would collapse the live preview across sessions.

The filter also self-heals in two layers, because a group can vanish from the palette (its last color was unassigned or removed) while the filter still names it:

- `useGroupFilteredColors` intersects the filter with the used groups, so an all-vanished filter collapses back to "show all" instead of rendering an empty view the user can't recover from (the chip is already gone).
- `useGroupFilterSync` (called in `Generator`, alongside the other sync hooks) then _retires_ the dead group from `appStore` via `pruneGroupFilter`. Without it, re-assigning that group to any color would silently re-apply a filter the user believes they cleared. It lives in `Generator` rather than `GroupToolbar` because the toolbar unmounts in the preview view, which would leave the filter unpruned.

---

## Locked Colors

A locked color (`ColorEntry.isLocked`, `l:1` in the URL) can't have its value or overrides edited, and can't be removed. It can still be renamed, grouped and reordered. Not to be confused with `lock` (`k`), which pins a step of the scale.

The palette-wide options still apply, so they reshape its scale. They can also drop one of its overrides from the URL, as for any color: one that equals the new shared value, a step lock the new step count doesn't have, or lightness bounds that cross the new shared ones.

**The store is the guard**, not the disabled controls: `updateColor`, `setColorOverride`, `clearColorOverrides`, `removeColor` and `replaceWithDraft` return the same state for a locked color, so nothing reaches the URL. `applyPalette` has no guard, because it also builds new palettes: the agent tools check the lock themselves.

Agents can lock and unlock like the user can, but must unlock a color they have read as locked before editing it. A draft of a locked color can be edited and added, but can't replace its original, and it is never locked itself.

Locking is a palette edit, so Back undoes it.

---

## Color Drafts

A draft is a temporary copy of one color, for comparing a tweak with its original. One per color, in `generatorStore.drafts`, keyed by the original's id. It holds only a value and overrides: name and group are read from the original through `getDraftEntry`.

Drafts live outside `colors`, and that is what keeps them out of the URL, saves, shares, exports, the preview, the grid and the `MAX_COLORS` count. The id-based edit actions (`updateColor`, `setColorOverride`, `clearColorOverrides`) accept a draft id, and must then leave the `colors` reference untouched — a new one makes `useUrlSync` write the URL.

A draft ends in one of three ways:

- **Replace** — the original takes the draft's value and overrides, and keeps its id, name, group and position. One history entry. Unavailable while it would change nothing.
- **Add** — it becomes a palette color right after its original, in the same group. Unavailable at `MAX_COLORS`.
- **Discard** — or its original is removed.

**When the URL replaces the palette** (Back, New Palette), `rekeyDrafts` matches each original by name and value, because hydration hands ids out by position. A draft whose original is gone or changed is dropped.

**Across a reload**, `useDraftStorage` saves drafts to `sessionStorage` on the way out, or when the tab is hidden, and restores them only when the palette URL is identical. Restored drafts get new ids: the parser derives ids from text and position, so an untouched draft could otherwise share its original's.

Tweaks to a draft are not undoable with Back, since they never reach the URL.

---

## Agent Tools

`useWebMcp` offers the palette to AI agents (see [Agent tools](./architecture.md#agent-tools)). The rules below are about palette state.

**Edits are validated through the URL codec.** `utils/palette-tools.ts` serializes the edited palette, parses it back, and compares: the parser drops what it rejects without reporting it, and an agent needs to be told. The parsed state is the one applied. Lightness bounds are checked first, because the parser would resolve a conflict with a color's override by dropping the override.

**`applyPalette` commits a whole palette at once**, so any edit is one history entry. Chrome's Back button can still skip the previous one: it ignores entries a page added before the user clicked or typed on it, and a tool call counts as neither. That is why edits return `previousUrl`. It keeps the active, preview and chart selections and the drafts of the colors that are still there.

**An id alone can't be trusted.** Hydration hands ids out by position, so after Back or Forward an id can name a different color. The hook remembers each color as the agent last saw it and refuses to edit one that no longer matches. Replacing the full list checks every color, since a color left out is removed.

**A name being set can't repeat another color's.** Names are compared as exported (`findNameConflict`), and renaming a color in the sidebar follows the same rule. Neither accepts an empty name, which the URL parser would drop along with its color. Repeated names that a URL already holds are left alone, so shared links and saved palettes keep working.

**`create_palette` detaches from the saved palette** (`clearPalette`), as the New Palette button does, so saving makes a new record. `update_palette` stays attached.

**Saved palettes can't be renamed by an agent**: `usePaletteIdSync` restores the record's name on the next color edit.

---

## Constraints

- **Min colors**: 1 (cannot remove last color)
- **Max colors**: 10 (`MAX_COLORS` in `../src/config/globals.tsx`)
- **Steps range**: Determined by colorizr (typically 3-21)
- **Lightness range**: 0-1 (minLightness < maxLightness)
- **Color IDs**: UUIDs assigned by `addColor` / `createPalette`. Not user-facing, not in URLs.
