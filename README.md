# Musher catalog content

What [Musher](https://musher.dev) offers to deploy: the apps and components in its
catalog, the harnesses it hosts agents on, and the models it runs.

Dependencies: [![engineering-conventions](https://github.com/musher-dev/catalog-content/raw/badges/engineering-conventions.svg)](https://github.com/musher-dev/catalog-content/tree/badges)

| Folder | What it holds |
| --- | --- |
| [`listings/apps/`](listings/apps/README.md) | The apps in the marketplace, each with all that it needs |
| [`listings/components/`](listings/components/README.md) | Single building blocks, such as a database |
| [`listings/agents/`](listings/agents/README.md) | Starter agents, each ready for one job. Drafts, not offered yet |
| [`harnesses/`](harnesses/README.md) | The harnesses Musher hosts agents on, their images and their scripts. **Live configuration** |
| [`engines/`](engines/README.md) | The engines behind **Run a model** |
| [`models/`](models/README.md) | The facts about each AI model. A record, not an offer |
| [`contracts/`](contracts/README.md) | What a release promises, and the specifications every item is held to |
| [`docs/`](docs/README.md) | The guides and the rules |

An item is a folder with everything it needs in `.musher/`: a **listing** (its page
in the marketplace), a **blueprint** (its parts and how they connect) and its
**components** (the parts). [What an item holds](docs/item-format.md) shows one of
each.

## Set up

You need git and [mise](https://mise.jdx.dev). At the repository root, in a
shell where
[mise is activated](https://mise.jdx.dev/getting-started.html#activate-mise):

```sh
mise trust
mise install   # every tool, at the version .config/mise/config.toml pins
task setup     # npm dependencies and git hooks
task check     # the checks CI runs
```

## Add an app

```sh
task listing:new -- my-app --image ghcr.io/example/my-app:1.2.3 --port 3000 --with postgres,redis
```

It writes `listings/apps/<slug>/` with the database and the cache connected, and
marks with `TODO` what only a person can write. Then:

1. Fill in each `TODO`, and add an icon, with its lines in [docs/media.md](docs/media.md) and
   [NOTICE](NOTICE).
2. Design its [cover](docs/covers.md) in `cover.yaml`, and run `task covers:build -- my-app`.
3. Run `task og:build`, then `task test:item -- my-app` until it passes.
4. Run `task sync`, then `task check`, and open a pull request with this one item.

## Change an item

| To change | Do this |
| --- | --- |
| A listing's words, icon or cover | Edit it, then run `task sync` |
| A blueprint, or a component of one app | Edit it, raise its `metadata.revision` and the blueprint's, then run `task sync` |
| A database or cache that apps share | Edit it in [`listings/components/`](listings/components/README.md), then run `task sync`. It updates each app and raises the revisions |

`task sync` writes the covers, the preview cards, the lists in the READMEs, the copies of
shared components and `tests/data/revisions.json`. Before you change a released item, read
[what breaks a running deployment](docs/authoring.md#changing-a-released-item).

## What this repository publishes

| What | Where | Made by |
| --- | --- | --- |
| The content, as one versioned ZIP | [Releases](https://github.com/musher-dev/catalog-content/releases) | Merging the open `chore(release)` pull request |
| `musher-agent-openclaw`, the image a hosted OpenClaw is to run in | [Packages](https://github.com/orgs/musher-dev/packages?repo_name=catalog-content) | [`harnesses/images/`](harnesses/images/README.md) |
| `mealie-mcp-server`, an image for the Mealie app | Packages, as above | [`docker/`](listings/apps/mealie-meal-planner/docker) in the app's folder |

**Merging changes nothing on Musher.** An operator imports the items in Backstage,
under **Catalog Sync**, and publishes them there.

[Checks, revisions and releases](docs/revisions-and-releases.md#releases) says what is
in a release.

## Contributing

This repository holds the **platform-curated** catalog — the items Musher
maintains directly. It is public so the corpus is a browsable worked example
for anyone authoring against
[`musher-dev/specifications`](https://github.com/musher-dev/specifications).

Community-authored catalog items are **not** submitted here. They are created
and managed directly on the Musher platform. Pull requests adding new
third-party listings to this repository will be closed with a pointer to that
flow.

Corrections to existing items — a stale image tag, a broken link, an upstream
rebrand, a clearer summary — are welcome as pull requests.

## License

[`LICENSE`](./LICENSE) covers the YAML and prose in this repository. It does not
cover the icons under `listings/*/*/.musher/media/`. Those are the marks of the
upstream projects, which remain their owners' property and are here only to
identify them. See [`NOTICE`](./NOTICE) and [`docs/media.md`](docs/media.md).
