# Covers

Every app and component has a cover: the picture its card is drawn on. Because all
of them have one, any of them can be put forward in the Console or on the site
without new artwork.

| ![n8n](../listings/apps/n8n/.musher/media/cover.png) | ![Uptime Kuma](../listings/apps/uptime-kuma/.musher/media/cover.png) | ![Paperclip](../listings/apps/paperclip/.musher/media/cover.png) |
| --- | --- | --- |
| **n8n**: one step passes work to two more, and both feed the last | **Uptime Kuma**: three sites watched, and the hour one had trouble | **Paperclip**: one agent leads two, and each of those leads two more |

A cover is written, not painted. `listings/<kind>/<slug>/cover.yaml` says what stands
where, and `task covers:build` draws `media/cover.png` from it. `npm test` fails while a
picture is missing or older than its design.

## Design one

1. **Say what the app does for someone, in one sentence.** That sentence is `shows`. If
   it would fit another app in the same category, make it more specific.
2. **Find the one arrangement that shows it.** Steps in a line, a stack, a board, a
   ring around a table, one thing feeding three. One idea, not a tour of the features.
3. **Draw it with 5 to 15 parts.** A card is about 280 pixels wide.
4. **Make one thing stand out**: the tallest, or the only `light` one. It is what the
   app gives you.
5. **Build it and look**: `task covers:build -- my-app`. Shrink it to 280 pixels wide.
   If you have to explain it, go back to step 2.

## The file

```yaml
# Drawn into cover.png by `task covers:build`. How to design one: docs/covers.md
color: pink
shows: One step passes work to two more, and both feed the last.
draw:
  - wire: [[2, 3], [3.6, 1.6]]     # a line between two places
  - block: [0.7, 2.3]              # where its near corner stands
    size: [1.4, 1.4, 0.75]         # how far it runs along a, along b, and up
    of: bright
  - block: [0.8, 0.7]
    size: [1.3, 0.8, 0.6]
    of: light
    repeat: 4                      # four of them,
    step: [0, 1.25]                # each this far from the last
  - ink: [1.1, 1.15, 0.36]         # a stroke of writing, on top of a block
    length: 3.3
```

Everything stands on one slab, 8 steps along `a` and 6 along `b`. `a` runs down to the
right and `b` down to the left, so `[0, 0]` is the far corner. A third number is how high
off the slab a part starts. Nothing may leave the slab or rise above 2.6.

**Parts are drawn in order, so write the far ones first.** A near block has to come after
what it stands in front of.

| `of`, for a block | Use it for |
| --- | --- |
| `bright` | The app's own parts. The default |
| `light` | The one that matters most |
| `deep` | Trays, panels and anything in the background |
| `white` | What goes in or comes out: pages, documents, messages |
| `grey` | Something switched off, raw or not chosen |
| `alert` | Trouble. At most one or two |
| `outside` | Something we do not run, such as a model provider. A dashed outline |

A wire that leaves for an outside service takes `dashed: true`. Ink is `dark` on a white
or bright block, and `soft` or `colour` on a deep one.

`color` is one of `blue`, `orange`, `teal`, `gold`, `pink`, `green`, `violet` and `red`. The
whole picture is mixed from it. Pick one that the app's neighbours in its category do not
use, rather than the one in its logo.

## Rules

- **Only what the app does today.** A cover is a claim, like the summary.
- **No text, no logo, no mascot and nothing from the app's own artwork.** The icon beside
  the name does that job, and its owner allows it only there.
- **No faces, robots or brains**, for an agent or a model either. Draw the work.
- **Nothing important in the lower part.** The card puts its words there. The slab is
  already placed for this, so stay on it.
- **No two alike.** `npm test` refuses a second copy of a drawing.

The picture is 1200 by 900 pixels and at most 300 KiB, the size the
[listing specification](https://github.com/musher-dev/specifications/pull/475) sets. The
drawing itself is in [`tests/lib/cover.ts`](../tests/lib/cover.ts).
