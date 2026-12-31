# Listing copy standard

Every `listings/<kind>/<slug>/.musher/listing.yaml` is public. A `BLUEPRINT` listing becomes a
page titled "{displayName} hosting | Musher", with `summary` as its meta
description and search snippet and `overview` as its body. These rules are the
catalog's editorial bar for that copy. They are not specification rules: a
listing that breaks one is still valid, and the platform accepts it.

Each rule names its source and, where one exists, its check. Checks run in
`task check` and CI: `tests/storefront.test.ts` (`npm test`), Vale
(`task lint:prose`, [`.config/prose/`](../.config/prose/README.md)) and typos
(`task lint:spelling`). A rule with no check is held in review.

## Voice

Listing copy is Musher's public voice, so the marketing site's voice rules
apply. They live in `musher-dev/platform-marketing`, in
`platform-marketing/src/AGENTS.md` (§3, Voice) and
`.claude/rules/positioning.md`, and are not restated here. The ones a listing
meets most often:

- "Calm, not cheerful. No exclamation marks, superlatives or urgency."
- "Specific, not sloganeering. A competitor could not paste the line
  unchanged."
- "Candid, not hedged. Say what ships. What does not ship is left off the
  page, not softened."
- The named actor is "Musher", never "we".

Vale enforces the word lists behind them with platform-marketing's
`MusherVoice` style: banned words (`seamless`, `robust`, `leverage`), generic
adjectives (`powerful`, `scalable`), unproven claims, filler, machine-written
tells and retired positioning vocabulary.

## `displayName`

- **The upstream project's own name, spelled and capitalised as the project
  writes it**: `n8n`, `code-server`, `pgvector`, `SeaweedFS`, `llama.cpp`. Not
  a description, a category or a summary. Source: listing v2 §4 ("it is the
  item's own"); the page title appends "hosting", so the name stays bare.

## `tagline`

- **What someone gets, in at most 45 characters**: "Know when one of your sites
  goes down". It is the one line under the name on a card, where the summary has
  no room. Source: listing v2 §4, which sets the length and refuses a second line.
- **Written for a person who has not heard of the tool.** What it is belongs in
  the summary: "Self-hosted uptime monitor" says less than the line above.
- **Starts with a capital and has no full stop, and does not repeat the name**,
  which stands beside it.
- **Only what the app does today**, and something a neighbour in its category
  could not say.
- **A promise about privacy or safety says no more than the overview backs up.**
  SearXNG hides a person from the search engines, not from the site they open, so
  "without being tracked" was too much.
- Check: `storefront.test.ts` (one on every listing, no name, no full stop, no
  two alike).

## `summary`

- **Plain text, 120 to 160 characters.** No Markdown: the storefront never
  renders it. Source: listing v2 §4 (plain text); the length is the marketing
  site's own description rule, `MIN_DESCRIPTION` and `MAX_DESCRIPTION` in
  `platform-marketing/tests/architecture/page-head-meta.test.ts`: past 160 a
  search result cuts it, under 120 it wastes the one line a result gets.
  Check: `storefront.test.ts`, for `BLUEPRINT` listings (the floor ratchets
  from today's 16 short summaries).
- **Says what the tool is and who it is for**: "Self-hosted workflow
  automation for technical teams, with 400+ integrations and a code node",
  not "Workflow automation".
- **Is more than the display name.** A summary that only restates
  `displayName` ("n8n, hosted") gives the snippet nothing to say.

## `overview`

- **Opens with `## What it is`, and that section's first sentence defines the
  tool**: "n8n is a workflow automation tool for technical teams." `## When to
  use` follows. Check: `storefront.test.ts` (both headings, at least 150
  words, no two overviews more than half alike).
- **`## What you get` on every listing whose form asks for nothing**: two to four
  one-line bullets, plain text, each at most 60 characters. The console's
  Configure page shows them, with a tick, where the questions would be
  ([platform-console#800](https://github.com/musher-dev/platform-console/issues/800)),
  so each is something the person has afterwards, never something missing. Name
  the way in, what we create for them and what is kept. Check:
  `storefront.test.ts`.
- **`##` and deeper headings only, never `#`.** The page renders the display
  name as its one `h1`. Headings are sentence case. Check: Vale
  (`Catalog.HeadingCase`).
- **States the facts a customer decides on**: what they are asked for, how
  sign-in works, how much it keeps, the machine it needs, the licence and the
  limits. An image tag, a port, a mount path or how the parts connect is for an
  engineer, and goes in the item's [README](authoring.md#the-readme). These facts
  make a page specific rather than the same page with the noun swapped (Google's
  [scaled content abuse policy](https://developers.google.com/search/docs/essentials/spam-policies#scaled-content),
  #121).

## `gettingStarted`

- **Numbered steps for after the deployment runs**: where to sign in, which
  account to create, what to open first. Source: listing v2 §4. Check:
  `storefront.test.ts` requires it on every `BLUEPRINT` listing.
- **Holds no credential.** Name a deploy-form field by its label ("the
  **Owner password** from the Deployment tab"), never its value. Source:
  listing v2 §4 ("SHOULD NOT hold a parameter's value or any credential").
- **Bold a password's label only when these steps need it, and write the label
  exactly.** The console's sign-in banner is to name the labels in bold here
  ([platform-console#791](https://github.com/musher-dev/platform-console/issues/791)),
  so a bold database password sends a new person looking for something they
  never type. Say the rest in plain words ("keep the encryption key with your
  backups"). Check: `storefront.test.ts` (a bold name said to be on the
  Deployment tab is a deploy-form label, word for word).
- **Start with "sign in to Musher"** when the deployment's URL asks for it, then
  the tool's own sign-in, if it has one, with "your Musher email".

## `tags` and `category`

- **Lowercase kebab-case, from the shared vocabulary**
  [`tests/data/tags.txt`](../tests/data/tags.txt). A new tag is a deliberate
  addition to that file in the same change, so near-duplicates (`web-scraping`
  and `scraping`) are seen when they are added. Source: listing v2
  `LIST-TAG-001` (grammar). Check: `storefront.test.ts`.
- **Technology goes in tags, not in `category`.** `category` is the shelf a
  person browses (`AUTOMATION`, `DATABASES`); `postgres`, `mcp` and `gguf` are
  tags. Source: listing v2 §4.2, which retired `AI_ML` for naming a technology.

## Screenshots

- **Every screenshot has a caption** that says what is on screen, in sentence
  case, with no full stop: "The workflow canvas with a webhook trigger". Check:
  `storefront.test.ts` (a caption is present); Vale reads every caption.

## Words

- **"Open source" only when the licence is OSI-approved.** Every identifier in
  `license` must be on the [OSI list](https://opensource.org/licenses). n8n's
  Sustainable Use License, Open WebUI's licence and an `…-Enterprise`
  `LicenseRef` are not. Say "source-available" or "fair-code", as the project
  does. Check: `storefront.test.ts` (`OSI_LICENSES` in the test).
- **Never "one-click".** The deploy form asks for review and can refuse.
  Source: `platform-marketing/platform-marketing/docs/wireframe-copy.md`
  ("Never 'one-click'"). Check: `storefront.test.ts`.
- **A listing is a "tool", not an "app"**, in every label and sentence about
  the catalog. Source: the same file ("A listing is a 'tool' in every label
  ... never an 'app'").
- **No superlatives or unverifiable claims**: no "the leading", "the most
  popular", "blazing fast", "always", unless a number or a link proves it.
  Source: platform-marketing `src/AGENTS.md` §3. Check: Vale
  (`MusherVoice.Hyperbole`, `Generic`, `Banned`, `Google.ExcessiveClaims`).
- **Third-party names are used nominatively** and imply no endorsement,
  affiliation or sponsorship: "Musher runs Gitea", never "Gitea's
  recommended host". Source: [`NOTICE`](../NOTICE), [`docs/media.md`](media.md).
  Check: `storefront.test.ts` requires every file under `listings/*/*/.musher/media/` to
  have its item named in both.
- **Spelling**: typos, with product names it would misread allowlisted in
  [`.config/spelling/typos.toml`](../.config/spelling/typos.toml).

## Listing 2.2 fields

Listing 2.2 adds four optional fields. The catalog fills all four; the
platform's importer accepts them from listing 2.2
([platform-api#2329](https://github.com/musher-dev/platform-api/issues/2329)).
Source: listing v2 §4.3, §4.4 and §5 in `musher-dev/specifications`.

- **`faqs`: 3 to 5 questions a person would type into a search engine about
  hosting the tool**: "Does Langfuse need a GPU?", "Where does Gitea keep its
  repositories?", "How do I sign in to Metabase on Musher?", "What licence is
  n8n under?", "Can I use my own model with Open WebUI?". Not marketing
  questions, and nothing that restates the summary. Name the tool in the
  question, and ask what is specific to it: the same question set with the
  noun swapped is the scaled content #121 is about.
  - **Answers come only from the item's own files**: its `blueprint.yaml`,
    `components/*.yaml` and listing (compute profile, volumes and sizes,
    exposure and sign-in, licence, deploy-form fields by their label). One to
    three sentences, at most 1,000 characters of Markdown (the
    specification's bound); a longer answer belongs in the overview. A
    question is plain text of at most 200 characters.
  - The voice and word rules above hold: never "one-click", a listing is a
    "tool", no superlatives, and no promise about uptime, price or support.
  - A `COMPONENT` listing carries FAQs only where there is something specific
    to say.
  - Check: `storefront.test.ts` (3 to 8 on every `BLUEPRINT` listing, the
    specification's eight being the ceiling; no question asked word for word
    by more than eight listings; "one-click" and "open source" read the
    answers too). Vale reads questions as text and answers as Markdown.
- **`alternatives`: what a person compares the tool with, not a ranking.** 2
  to 4 on a `BLUEPRINT` listing, at most six. Prefer a catalog `listingRef` to
  another item that does the same job, plus at most two well-known outside
  products as `name` and `url` (the product's own homepage), the ones people
  search "`<tool>` alternative" for. The order is display order, not a verdict,
  and nothing says which is better. Check: `storefront.test.ts` (at least two
  on every `BLUEPRINT` listing; every `listingRef` names another listing in
  the catalog, never its own).
- **`agentParts`: only the parts a person can choose the tool as**
  (`COMPUTER`, `MEMORY`, `TOOLS`, as listing v2 §4.3 and
  [#108](https://github.com/musher-dev/catalog-content/issues/108) define them):
  a sandbox or browser an agent drives is `COMPUTER`; a memory or vector store
  positioned for agents is `MEMORY`; an MCP server or tool service is `TOOLS`.
  Nothing here is a `HARNESS`: Musher hosts those, from
  [`harnesses/`](../harnesses/README.md). An app that runs agents of its own
  (OpenBot, Langflow, Flowise, Sim, Paperclip) carries none, and neither does
  anything else. Check: `musher-agents.test.ts`.
- **`ogImage`: `media/og.png`, generated, never drawn by hand.** `task
  og:build` renders it at exactly 1200 by 630 pixels from the listing's icon,
  `displayName` and `summary`, well under the 300 KiB bound
  ([`docs/media.md`](media.md#social-preview-cards--generated-not-upstream-art)).
  Change the listing, then rebuild the card. Check: `og-cards.test.ts` fails
  on a card that is missing or stale.
