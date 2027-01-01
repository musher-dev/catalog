# Changelog

## [0.6.3](https://github.com/musher-dev/catalog-content/compare/v0.6.2...v0.6.3) (2027-01-01)


### Bug Fixes

* **listings:** start Plane's API after its migrations ([#299](https://github.com/musher-dev/catalog-content/issues/299)) ([3b0044a](https://github.com/musher-dev/catalog-content/commit/3b0044a221dca34332ca11505c01ffc01c797f79))

## [0.6.2](https://github.com/musher-dev/catalog-content/compare/v0.6.1...v0.6.2) (2027-01-01)


### Bug Fixes

* **listings:** give Open WebUI (full stack) its new model when the connection changes ([2219e7b](https://github.com/musher-dev/catalog-content/commit/2219e7bd6bcb70c5fb5ef575af524c064b4ce86b))
* **listings:** give Open WebUI full stack its changed model too ([#297](https://github.com/musher-dev/catalog-content/issues/297)) ([2219e7b](https://github.com/musher-dev/catalog-content/commit/2219e7bd6bcb70c5fb5ef575af524c064b4ce86b))

## [0.6.1](https://github.com/musher-dev/catalog-content/compare/v0.6.0...v0.6.1) (2027-01-01)


### Features

* **harnesses:** start hosted OpenClaw agents from their spec, in our image ([#290](https://github.com/musher-dev/catalog-content/issues/290)) ([5f6de1f](https://github.com/musher-dev/catalog-content/commit/5f6de1f0046090f631a04d9f51ba2f67eaa33ec5))


### Bug Fixes

* **listings:** give Open WebUI its new model when it changes ([#296](https://github.com/musher-dev/catalog-content/issues/296)) ([4a69adf](https://github.com/musher-dev/catalog-content/commit/4a69adfb5e45527d084b5d8dc941a4c9a1d31474))
* **listings:** give Open WebUI its new model when the connection changes ([4a69adf](https://github.com/musher-dev/catalog-content/commit/4a69adfb5e45527d084b5d8dc941a4c9a1d31474))
* **listings:** name the Settings tab, where passwords are ([#293](https://github.com/musher-dev/catalog-content/issues/293)) ([315db46](https://github.com/musher-dev/catalog-content/commit/315db46f95f258446d221d85804e75e47cd34c9e))

## [0.6.0](https://github.com/musher-dev/catalog-content/compare/v0.5.0...v0.6.0) (2027-01-01)


### ⚠ BREAKING CHANGES

* **engines:** the release ZIP no longer holds engines/models.yaml; read models/<slug>/model.yaml. Engines are at engines/<slug>/ in it, and ICONS.md is docs/media.md. No item loses anything a deployment uses.

### Features

* **agents:** add the docs checker to the starter agents ([#285](https://github.com/musher-dev/catalog-content/issues/285)) ([d86ba59](https://github.com/musher-dev/catalog-content/commit/d86ba59df306fbfbde125e7afc84f4b9039822a4))
* **engines:** give each engine a README and one home for models ([#282](https://github.com/musher-dev/catalog-content/issues/282)) ([1fbebc0](https://github.com/musher-dev/catalog-content/commit/1fbebc0b25f53d4b779b188a7512d0f592110f60))
* **harnesses:** write a hosted agent's spec to a file at its start ([#286](https://github.com/musher-dev/catalog-content/issues/286)) ([25a2e6a](https://github.com/musher-dev/catalog-content/commit/25a2e6aca3a64cfef6b20b5c6fbd604de71756ff))


### Bug Fixes

* **listings:** start Temporal's server once and guard URL passwords ([#288](https://github.com/musher-dev/catalog-content/issues/288)) ([d6d1e37](https://github.com/musher-dev/catalog-content/commit/d6d1e37a45d8a48a06b4818b134f5300ec7f0a37))

## [0.5.0](https://github.com/musher-dev/catalog-content/compare/v0.4.0...v0.5.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **listings:** `openclaw`, `hermes-agent`, `zeroclaw`, `agent-zero` and `opencode` are gone. An operator withdraws the five listings. A deployment made from one keeps running.

### Features

* **listings:** retire the agent harnesses sold as apps ([#257](https://github.com/musher-dev/catalog-content/issues/257)) ([b2a4610](https://github.com/musher-dev/catalog-content/commit/b2a4610a37e013867ee651f02e62a68bf9f3fa37))

## [0.4.0](https://github.com/musher-dev/catalog-content/compare/v0.3.0...v0.4.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **listings:** give Langflow a key it can encrypt with ([#268](https://github.com/musher-dev/catalog-content/issues/268))
* **listings:** Graphiti has no default graph group any more, so an agent names one in each call. Memories saved without a group are in `main`. n8n 3 turns the Chat section off, and Gitea 29 refuses a token in a URL.

### Features

* **listings:** connect six more apps to the organization's model ([#272](https://github.com/musher-dev/catalog-content/issues/272)) ([41a4ba5](https://github.com/musher-dev/catalog-content/commit/41a4ba54be1b08c9e98ea0d356d976d0d0cba5e5))
* **listings:** give every app and component a cover ([#264](https://github.com/musher-dev/catalog-content/issues/264)) ([23d9c9e](https://github.com/musher-dev/catalog-content/commit/23d9c9ec1fd49abcf7d8ba5024767028bace123b))
* **listings:** move every app to its current version ([#263](https://github.com/musher-dev/catalog-content/issues/263)) ([5579050](https://github.com/musher-dev/catalog-content/commit/557905089308fc7a2fe45195e7632586c05b2f25))
* **models:** serve both models at 65,536 tokens ([#271](https://github.com/musher-dev/catalog-content/issues/271)) ([29a5f8e](https://github.com/musher-dev/catalog-content/commit/29a5f8ef8c71379d0b9f53bfa7e2c04b73cf494e))
* **models:** serve both models at 65,536 tokens, enough for an agent ([29a5f8e](https://github.com/musher-dev/catalog-content/commit/29a5f8ef8c71379d0b9f53bfa7e2c04b73cf494e))


### Bug Fixes

* **harnesses:** describe the hosted agents for the people who pick them ([#274](https://github.com/musher-dev/catalog-content/issues/274)) ([f20d168](https://github.com/musher-dev/catalog-content/commit/f20d1681dad6caba781f753871ee3c66283b2678))
* **listings:** encrypt MLflow's saved keys with a private passphrase ([#270](https://github.com/musher-dev/catalog-content/issues/270)) ([503ad27](https://github.com/musher-dev/catalog-content/commit/503ad27b93873ebf3b3def3d24389fa0f591b35b))
* **listings:** give five lookalike covers a color of their own ([#273](https://github.com/musher-dev/catalog-content/issues/273)) ([5045075](https://github.com/musher-dev/catalog-content/commit/50450759640324c87c7fd5680af6467b81625625))
* **listings:** give Langflow a key it can encrypt with ([#268](https://github.com/musher-dev/catalog-content/issues/268)) ([16b29b5](https://github.com/musher-dev/catalog-content/commit/16b29b58533f60484f01893541d9e8b034ef65b1))
* **listings:** let Flowise 3.1.4 open its session database ([#277](https://github.com/musher-dev/catalog-content/issues/277)) ([e844326](https://github.com/musher-dev/catalog-content/commit/e844326cd20b45426150a268997c1cc6ce4a7aca))
* **listings:** start each app after the stores it needs ([#275](https://github.com/musher-dev/catalog-content/issues/275)) ([a8ede9e](https://github.com/musher-dev/catalog-content/commit/a8ede9e9efe39202347862af9951e61a0408c17e))

## [0.3.0](https://github.com/musher-dev/catalog-content/compare/v0.2.4...v0.3.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **listings:** `ollama`, `open-webui-vllm` and `llama-cpp` are gone. An operator withdraws the three listings. A deployment made from one keeps running.

### Features

* **agents:** draft five starter agents ([#250](https://github.com/musher-dev/catalog-content/issues/250)) ([3402a88](https://github.com/musher-dev/catalog-content/commit/3402a88e881d1b6915371ad4e470dbfed21f0c75))
* **listings:** retire the apps that bring their own model engine ([#254](https://github.com/musher-dev/catalog-content/issues/254)) ([8fc321b](https://github.com/musher-dev/catalog-content/commit/8fc321b0b886503449dd8bfcf8c460b7af1088cb))
* **repo:** release a list of what changed and what to do about it ([#252](https://github.com/musher-dev/catalog-content/issues/252)) ([bf0e2c8](https://github.com/musher-dev/catalog-content/commit/bf0e2c80095a38f67a2dedcdb1762036672bf654))

## [0.2.4](https://github.com/musher-dev/catalog-content/compare/v0.2.3...v0.2.4) (2026-12-31)


### Features

* **listings:** add Umami, web analytics without cookies ([#242](https://github.com/musher-dev/catalog-content/issues/242)) ([f1a6f8f](https://github.com/musher-dev/catalog-content/commit/f1a6f8f9d3b2d9f37ba044768d9c1cd445ae30ce))
* **models:** offer gpt-oss 20B on vLLM ([#244](https://github.com/musher-dev/catalog-content/issues/244)) ([a5ad90a](https://github.com/musher-dev/catalog-content/commit/a5ad90a7a5cf6b364107bb67a9fee6bb8913cad3))


### Bug Fixes

* **listings:** read Matomo visitors' own addresses ([#243](https://github.com/musher-dev/catalog-content/issues/243)) ([dcfc7b0](https://github.com/musher-dev/catalog-content/commit/dcfc7b0da765f77f5721fd93ebe5d9338856f5a8))

## [0.2.3](https://github.com/musher-dev/catalog-content/compare/v0.2.2...v0.2.3) (2026-12-31)


### Features

* **listings:** check that databases and caches answer before they are ready ([#238](https://github.com/musher-dev/catalog-content/issues/238)) ([c5c0734](https://github.com/musher-dev/catalog-content/commit/c5c07342e2252eed26f6ec727564d44f15324815))
* **listings:** write each shared component once ([#237](https://github.com/musher-dev/catalog-content/issues/237)) ([f54103b](https://github.com/musher-dev/catalog-content/commit/f54103b90deb416598068797e9e28299b18c06ad))

## [0.2.2](https://github.com/musher-dev/catalog-content/compare/v0.2.1...v0.2.2) (2026-12-30)


### Features

* **models:** describe the seven models on offer or served by an engine ([#223](https://github.com/musher-dev/catalog-content/issues/223)) ([52b1005](https://github.com/musher-dev/catalog-content/commit/52b1005095648ffc6bf2138a2e9dfa1fa3c70a20))


### Bug Fixes

* **agents:** end the first chat turn after a restart as it ended ([#219](https://github.com/musher-dev/catalog-content/issues/219)) ([6379f74](https://github.com/musher-dev/catalog-content/commit/6379f748084a485d544f228640f09d2e2e8325b3))

## [0.2.1](https://github.com/musher-dev/catalog-content/compare/v0.2.0...v0.2.1) (2026-12-28)


### Bug Fixes

* **agents:** keep the chat key out of the shells Hermes opens ([#217](https://github.com/musher-dev/catalog-content/issues/217)) ([bf112e2](https://github.com/musher-dev/catalog-content/commit/bf112e2b0b85d0e23dbfe0d0340bf65b24dcf988))

## [0.2.0](https://github.com/musher-dev/catalog-content/compare/v0.1.0...v0.2.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **repo:** the paths of every item change.
* every document is a v2 document; v1 readers reject them.

### Features

* **agents:** add the chat bridge for OpenClaw and Hermes, not yet applied ([#115](https://github.com/musher-dev/catalog-content/issues/115)) ([d4481c4](https://github.com/musher-dev/catalog-content/commit/d4481c436ca82e8f1104390b0b11baa527363e60))
* **agents:** give chat threads and messages the harness's own ids and times, on the bridge's own surface ([#116](https://github.com/musher-dev/catalog-content/issues/116)) ([922aa76](https://github.com/musher-dev/catalog-content/commit/922aa76889e1b49dac1762a38eaf92dfb7128fd7))
* **hermes-agent:** add Hindsight's memory UI and right-size its database ([87fa4b1](https://github.com/musher-dev/catalog-content/commit/87fa4b1514c0347c736d52f3553227bffb50b540))
* **items:** add 25 researched, deploy-tested catalog items ([4525070](https://github.com/musher-dev/catalog-content/commit/4525070b5c4fffbd11f4c25d69e6e11557827c3d))
* **items:** add activepieces, open-source automation with app, worker, Postgres and Valkey ([cab4ef2](https://github.com/musher-dev/catalog-content/commit/cab4ef29fd65325d9b990bfef95f1ae60a87b00a))
* **items:** add agent-zero, an autonomous agent paired with an AIO Sandbox ([9d38f49](https://github.com/musher-dev/catalog-content/commit/9d38f49c94605541c6c93578d13fe0a32f38a17c))
* **items:** add aio-sandbox, an all-in-one agent sandbox: browser, shell, files, MCP and VS Code ([bb650a0](https://github.com/musher-dev/catalog-content/commit/bb650a0a2c160eb7d8e0661f8430252c226fe089))
* **items:** add anythingllm, an all-in-one RAG workspace on your model connection ([14477d1](https://github.com/musher-dev/catalog-content/commit/14477d1ec984fd0b67c373ddeb254ef84707c5d5))
* **items:** add coder ([7807fe5](https://github.com/musher-dev/catalog-content/commit/7807fe537a7f66a2b18cb2a32b3a5130b0046b56))
* **items:** add coder ([87a2638](https://github.com/musher-dev/catalog-content/commit/87a26383be1cc5a0fd169d12f8ac6cd6bf9fcd3a))
* **items:** add Cognee ([#129](https://github.com/musher-dev/catalog-content/issues/129)) ([d916681](https://github.com/musher-dev/catalog-content/commit/d916681e84104e95c2dd1503dcb785ff55ff4f5f))
* **items:** add contextforge, an MCP gateway and registry with Postgres and Valkey ([9349f27](https://github.com/musher-dev/catalog-content/commit/9349f274214d97bff1856327df876aaa4b7adb55))
* **items:** add crawl4ai, an LLM-friendly web crawler API ([d421eef](https://github.com/musher-dev/catalog-content/commit/d421eef8cb40a3800242cbea951dd36e52e97ee4))
* **items:** add Dify ([#140](https://github.com/musher-dev/catalog-content/issues/140)) ([574c45d](https://github.com/musher-dev/catalog-content/commit/574c45d241a3c4cea030901342e625242b1c91f8))
* **items:** add docling-serve, document conversion for RAG pipelines ([6215089](https://github.com/musher-dev/catalog-content/commit/6215089a98e944794c41f25d89aae8590db5a277))
* **items:** add doom ([fef4e28](https://github.com/musher-dev/catalog-content/commit/fef4e281d8e70bb8da2937516c1b9daca1c7f4fe))
* **items:** add doom ([46d6d81](https://github.com/musher-dev/catalog-content/commit/46d6d81997e03b9d8429756fdc0e2220f9a7fdcc))
* **items:** add firecrawl, web scraping and crawling for agents, behind a keyed gateway ([7de7058](https://github.com/musher-dev/catalog-content/commit/7de7058e5d60a8850cfaba24ddcedc09c0df3c17))
* **items:** add first screenshots for openclaw and langflow ([#124](https://github.com/musher-dev/catalog-content/issues/124)) ([3bf8e70](https://github.com/musher-dev/catalog-content/commit/3bf8e70ede12ad9c835d39c493425f19e56e3415)), refs [#18](https://github.com/musher-dev/catalog-content/issues/18)
* **items:** add getting-started copy to the listings ([1520e95](https://github.com/musher-dev/catalog-content/commit/1520e9509e359655c5159690293be6f53b618233))
* **items:** add gitea, a private Git forge on its own Postgres ([69171e5](https://github.com/musher-dev/catalog-content/commit/69171e508a8578a6f9b1073ca6f5ebb65c3f14bf))
* **items:** add Grafana ([#179](https://github.com/musher-dev/catalog-content/issues/179)) ([26f0533](https://github.com/musher-dev/catalog-content/commit/26f0533af6b1624cb220fe3eefdae8a0a80e1d23))
* **items:** add graphiti, temporal knowledge-graph memory for agents over MCP ([2e98c2d](https://github.com/musher-dev/catalog-content/commit/2e98c2dd48ef3e72c7e5ddad2b791889b7ecd6fc))
* **items:** add Hermes and OpenClaw with a computer (phase 0) ([#105](https://github.com/musher-dev/catalog-content/issues/105)) ([a02464b](https://github.com/musher-dev/catalog-content/commit/a02464b9f73e0f95dfca5246ce6e70928b3b0426))
* **items:** add hermes-agent ([56ea497](https://github.com/musher-dev/catalog-content/commit/56ea4976ea7c3c2680a18fbbcd91d5bb75fac4a4))
* **items:** add hermes-agent, zeroclaw, openhands-agent-canvas, opencode ([8772e6a](https://github.com/musher-dev/catalog-content/commit/8772e6aa6b6aada8e3fc45e544a2953c9252b329))
* **items:** add hindsight, long-term memory for AI agents ([606090a](https://github.com/musher-dev/catalog-content/commit/606090a284bd115de7a2f1168bccf585eeba75f4))
* **items:** add langfuse, LLM observability with its full self-hosted stack ([cad20cb](https://github.com/musher-dev/catalog-content/commit/cad20cbd3da0b028f0a917a22b6da6b25681551a))
* **items:** add librechat, LibreChat on FerretDB, Postgres and Meilisearch ([80c5239](https://github.com/musher-dev/catalog-content/commit/80c523946de58477b1516393da74a6c54f218df6))
* **items:** add llama-cpp, a self-hosted OpenAI-compatible model on CPU ([171310d](https://github.com/musher-dev/catalog-content/commit/171310d425f356cbe2ef086d9c780919e5d8d7fc))
* **items:** add LobeHub ([#137](https://github.com/musher-dev/catalog-content/issues/137)) ([5c9baa5](https://github.com/musher-dev/catalog-content/commit/5c9baa56ad46037658f198dac226e5168bfd9f2d))
* **items:** add Matomo ([#118](https://github.com/musher-dev/catalog-content/issues/118)) ([c9d588a](https://github.com/musher-dev/catalog-content/commit/c9d588a49b6db1b57aaf02ddbbf932906fd685fb))
* **items:** add metabase, business intelligence dashboards on their own Postgres ([5c710ea](https://github.com/musher-dev/catalog-content/commit/5c710ea95bd89cd89f302a199286c7d85f1de4e1))
* **items:** add n8n in queue mode ([#130](https://github.com/musher-dev/catalog-content/issues/130)) ([5b4498c](https://github.com/musher-dev/catalog-content/commit/5b4498cbf22eb0a6d65a05f8a42f3ab91023a338))
* **items:** add ollama, Ollama on CPU with Open WebUI in front ([2f8d35a](https://github.com/musher-dev/catalog-content/commit/2f8d35ac6bbb6b512a6cabf151b271d77645f29e))
* **items:** add open-webui-stack, Open WebUI with pgvector, Valkey and SearXNG ([54d014e](https://github.com/musher-dev/catalog-content/commit/54d014e6aac2b676b9bcf44c7cbefbb0f2c5ce06))
* **items:** add open-webui-vllm, Open WebUI with vLLM on its own GPU ([e6199fc](https://github.com/musher-dev/catalog-content/commit/e6199fc3a9c90f9697f928a4c9ce0d0f5fbf5b57))
* **items:** add open-webui-vllm, Open WebUI with vLLM on its own GPU ([12c91e8](https://github.com/musher-dev/catalog-content/commit/12c91e82f273233249daa2788b66285d9db274d2))
* **items:** add OpenBot ([#131](https://github.com/musher-dev/catalog-content/issues/131)) ([74adb65](https://github.com/musher-dev/catalog-content/commit/74adb657c6dfb97fc22bb7b8f754eb23d85359df))
* **items:** add opencode ([c09393a](https://github.com/musher-dev/catalog-content/commit/c09393a54716f0cb08931d2722cff2a298d701d7))
* **items:** add openhands-agent-canvas ([18b8af1](https://github.com/musher-dev/catalog-content/commit/18b8af195dfd3f6b029879e2b8fb81004329b8cb))
* **items:** add paperclip ([40e4faa](https://github.com/musher-dev/catalog-content/commit/40e4faafe9911f66af767df8b3f8c33732d3d8ca))
* **items:** add paperclip and voicestudio ([132efa5](https://github.com/musher-dev/catalog-content/commit/132efa5c8b89802223210e8968984183240515df))
* **items:** add pgvector, PostgreSQL 17 with pgvector and a real readiness probe ([db3b300](https://github.com/musher-dev/catalog-content/commit/db3b3008185dc3f6c257c2a003a5c631aca8bd57))
* **items:** add Plane ([#178](https://github.com/musher-dev/catalog-content/issues/178)) ([a647e93](https://github.com/musher-dev/catalog-content/commit/a647e933fbc7791126cd334e01dbe1a384536a0c))
* **items:** add playwright-mcp, a remote browser MCP server for agents ([230ee00](https://github.com/musher-dev/catalog-content/commit/230ee00a9a1cc8d40815942187192be81e7bb56a))
* **items:** add postiz, social media scheduling on Temporal ([#90](https://github.com/musher-dev/catalog-content/issues/90)) ([bcb0a6b](https://github.com/musher-dev/catalog-content/commit/bcb0a6bc4af349f81d617abc92ca506f787fd632))
* **items:** add searxng, private metasearch with a JSON API for agents ([40a4013](https://github.com/musher-dev/catalog-content/commit/40a4013e7689a2f0bbe080c5cf4c68f991e7efbd))
* **items:** add seaweedfs, an in-stack S3 object store ([af8f14e](https://github.com/musher-dev/catalog-content/commit/af8f14e0c816afa5899a54610c249c3108a10872))
* **items:** add sim, Sim's agent workflow builder with realtime, pgvector and Valkey ([7537286](https://github.com/musher-dev/catalog-content/commit/7537286b74db02593d734a4a0c0edf09995e2ce7))
* **items:** add Steel Browser ([#138](https://github.com/musher-dev/catalog-content/issues/138)) ([d98d8ec](https://github.com/musher-dev/catalog-content/commit/d98d8ec34c493069f88182f431fb450ed424a36c)), refs [#123](https://github.com/musher-dev/catalog-content/issues/123)
* **items:** add temporal, durable workflow execution with its UI and Postgres ([f8bac17](https://github.com/musher-dev/catalog-content/commit/f8bac17b78b84674e297847c6fb17a56f1cf7583))
* **items:** add text-embeddings-inference, CPU embeddings behind an OpenAI-compatible API ([bd45124](https://github.com/musher-dev/catalog-content/commit/bd4512410c289a578a8399566b0ce17446e15140))
* **items:** add upstream screenshots where the licence allows ([#128](https://github.com/musher-dev/catalog-content/issues/128)) ([d4f31c7](https://github.com/musher-dev/catalog-content/commit/d4f31c72dec8ec0a92943aeb1a86ade720bbeace)), refs [#18](https://github.com/musher-dev/catalog-content/issues/18)
* **items:** add uptime-kuma, uptime monitoring and status pages ([3395d7a](https://github.com/musher-dev/catalog-content/commit/3395d7a7606d21a1980bae5e4201ed9beff5feaa))
* **items:** add valkey, a password-protected, persistent Redis-compatible cache ([75ebd96](https://github.com/musher-dev/catalog-content/commit/75ebd96c03112ec7808f87b2e34949de5ed9c669))
* **items:** add Vane ([#136](https://github.com/musher-dev/catalog-content/issues/136)) ([478d498](https://github.com/musher-dev/catalog-content/commit/478d4988e301e6c34f788e107b6724fd44311e3a))
* **items:** add voicestudio ([865df96](https://github.com/musher-dev/catalog-content/commit/865df96037e9bfcacb45e39b42a910d96e0c0642))
* **items:** add zeroclaw ([4d3d3ea](https://github.com/musher-dev/catalog-content/commit/4d3d3eae6ee8112c3c11675969de8a79d36cef20))
* **items:** adopt component 1.2.0 and blueprint 1.3.0 — inputs are the only way in ([6b254cd](https://github.com/musher-dev/catalog-content/commit/6b254cda0e71a4f5b7c583419034e510ee6516c3))
* **items:** cache-friendly model settings for OpenClaw and Hermes ([#110](https://github.com/musher-dev/catalog-content/issues/110)) ([a4bfd2c](https://github.com/musher-dev/catalog-content/commit/a4bfd2c07d9ad8137a541a6d473234f039d49319))
* **items:** cache-friendly model settings for the -computer harnesses ([#111](https://github.com/musher-dev/catalog-content/issues/111)) ([ee968f3](https://github.com/musher-dev/catalog-content/commit/ee968f3a1d71a7ce6c82ebed0d77847230a01d05))
* **items:** choose the model Open WebUI + vLLM runs ([#185](https://github.com/musher-dev/catalog-content/issues/185)) ([253ec5b](https://github.com/musher-dev/catalog-content/commit/253ec5b962761497122bbe9dbbe2fe09771d3568))
* **items:** code-server 4.139.1 behind platform sign-in, own password off ([69790af](https://github.com/musher-dev/catalog-content/commit/69790afe09d6d42e62be744c57091789b08f08fc))
* **items:** deploy litellm with its own postgres and redis ([8a631d0](https://github.com/musher-dev/catalog-content/commit/8a631d027848112192cb9f3fe41b75ee108e4f0b))
* **items:** deploy litellm with its own postgres and redis, and put redis behind a password ([3c8c8f8](https://github.com/musher-dev/catalog-content/commit/3c8c8f80d548a3c775325480ca1f9ed51da4d46b))
* **items:** doom 1.19.0 behind platform sign-in ([6778cd0](https://github.com/musher-dev/catalog-content/commit/6778cd0addad96b03c2e08ae7576cf5a98f87656))
* **items:** doom low-lag streaming and honest sound copy ([28d55fc](https://github.com/musher-dev/catalog-content/commit/28d55fc79e5b584c97545f483c8d823856cc58bc))
* **items:** doom low-lag streaming; build: yamllint + markdownlint ([d8c4c12](https://github.com/musher-dev/catalog-content/commit/d8c4c1242d07ada8ac29becc97d04c02f0893558))
* **items:** fill the listing 2.2 fields (held for platform-api[#2329](https://github.com/musher-dev/catalog-content/issues/2329)) ([#139](https://github.com/musher-dev/catalog-content/issues/139)) ([b35211d](https://github.com/musher-dev/catalog-content/commit/b35211d731a7e5e3c72ad874973984d5352f7aec))
* **items:** flowise behind platform sign-in, chat and flow APIs exempt ([6f8f376](https://github.com/musher-dev/catalog-content/commit/6f8f376bf6abc9261df7a4f27a78b5fd79bc78e1))
* **items:** give the Hermes Agent harness an access input ([#148](https://github.com/musher-dev/catalog-content/issues/148)) ([e3575a8](https://github.com/musher-dev/catalog-content/commit/e3575a8684b0bcd844810fa05650d24c1e89dac3))
* **items:** give the OpenClaw harness an access input ([#147](https://github.com/musher-dev/catalog-content/issues/147)) ([0129de2](https://github.com/musher-dev/catalog-content/commit/0129de2c2c738d0f89fee75aff051bcb842e9dc1))
* **items:** label-studio behind platform sign-in, admin from the installer ([6997113](https://github.com/musher-dev/catalog-content/commit/6997113432c16aaf583d318db064526eed8aa73f))
* **items:** langflow signs viewers in from the platform's assertion ([8f3c9f3](https://github.com/musher-dev/catalog-content/commit/8f3c9f3b79c6c547823bdfdc0f2b513e1373033e))
* **items:** mint the postgres password instead of asking for it ([52f355a](https://github.com/musher-dev/catalog-content/commit/52f355afa424e2f9d92fe3e0cb0ed846b72eec67))
* **items:** mlflow behind platform sign-in and its own basic auth ([4108330](https://github.com/musher-dev/catalog-content/commit/41083303626d17ba89f892e93adcc53fd340a62a))
* **items:** move every workload constant to a defaulted input ([86f5fbe](https://github.com/musher-dev/catalog-content/commit/86f5fbe399448cb6b3e171fe05acdee58d52a942))
* **items:** move open-webui-vllm to the v2 document specifications ([d945b72](https://github.com/musher-dev/catalog-content/commit/d945b72e59ff7ac375db88e247d2032e909c3083))
* **items:** move the catalog to current releases and add Hindsight memory ([57c5df7](https://github.com/musher-dev/catalog-content/commit/57c5df7eac9ddb859f93c436ab2573040455482d))
* **items:** move the catalog to current upstream releases ([0cef406](https://github.com/musher-dev/catalog-content/commit/0cef40675f22fb64331fab6af38ac59a0276abf5))
* **items:** move the OpenClaw apps to OpenClaw 2026.12.20 ([#194](https://github.com/musher-dev/catalog-content/issues/194)) ([ecc5dd8](https://github.com/musher-dev/catalog-content/commit/ecc5dd8d356c1cba88bbe2ff35cf9793a3e789f7)), refs [#193](https://github.com/musher-dev/catalog-content/issues/193)
* **items:** n8n behind platform sign-in, owned by its installer ([fc3bbf5](https://github.com/musher-dev/catalog-content/commit/fc3bbf5517038a67108a91640351a39885293cfd))
* **items:** name mlflow's store URIs as what they are, with the shapes beside them ([ccc63ad](https://github.com/musher-dev/catalog-content/commit/ccc63addddb544d470e70c3853e12bd84919bd08))
* **items:** name open-webui's Ollama endpoint and keep it in the open ([b9a92d3](https://github.com/musher-dev/catalog-content/commit/b9a92d3a463d691229823d5dc7c78ed3252913a8))
* **items:** open-webui signs viewers in through the platform's OIDC provider ([105479f](https://github.com/musher-dev/catalog-content/commit/105479f061ddad354688cb00e48ec7bf303fa587))
* **items:** platform sign-in for browser-only items, and bump every image to latest stable ([d19d5c7](https://github.com/musher-dev/catalog-content/commit/d19d5c7f44f929c5fa58a402b0fe07043cfa9159))
* **items:** publish an llm-endpoint building block with no blueprint ([68b798e](https://github.com/musher-dev/catalog-content/commit/68b798e769069bb7213e645ac5dc4aa9d3359ebc))
* **items:** put litellm-stack's redis behind a generated password ([650a896](https://github.com/musher-dev/catalog-content/commit/650a89643717b19662ab7210f6bd73a64bd59866))
* **items:** require a password on redis ([72f703d](https://github.com/musher-dev/catalog-content/commit/72f703dd9e37e267666e4f4035dd88ff09d9e08b))
* **items:** run hermes-agent v0.23.0 with Hindsight memory ([dfb489a](https://github.com/musher-dev/catalog-content/commit/dfb489aaa0468c5546de688752e8d07b512e6b27))
* **items:** run openclaw 2026.11.1 and fix what its Doctor reports ([404f006](https://github.com/musher-dev/catalog-content/commit/404f006b33058c29201314adfa1759165ddad44e))
* **items:** run openclaw 2026.11.1 and fix what its Doctor reports ([03d6fdb](https://github.com/musher-dev/catalog-content/commit/03d6fdbd58a9c1f3b001632fa59cab59890f916b))
* **items:** run openclaw 2026.9.6 behind platform edge identity ([7549882](https://github.com/musher-dev/catalog-content/commit/7549882e07009e4d9a21efcd84d9abfe229f74d4))
* **items:** run openclaw on the organization's language-model connection ([f22763a](https://github.com/musher-dev/catalog-content/commit/f22763a12700a036e0ba4162f683817c96ca6ec0)), refs [#32](https://github.com/musher-dev/catalog-content/issues/32)
* **items:** run the chat bridge in the OpenClaw and Hermes Agent items ([#120](https://github.com/musher-dev/catalog-content/issues/120)) ([01fbe7c](https://github.com/musher-dev/catalog-content/commit/01fbe7cf111effa2a6eddf37637e41abb11a1c12))
* **items:** shelve openclaw under the new AGENTS category ([71b46c7](https://github.com/musher-dev/catalog-content/commit/71b46c70d8dbf9aa525dccef15241dbd5883e207))
* **items:** shelve openclaw under the new AGENTS category ([a7fce3f](https://github.com/musher-dev/catalog-content/commit/a7fce3f4633a192633fca77a54df2312703d0e28))
* **items:** show each app's settings as choices a person can read ([#186](https://github.com/musher-dev/catalog-content/issues/186)) ([835398c](https://github.com/musher-dev/catalog-content/commit/835398c06cef6884fdc30ccc97292e63c7fd22d5))
* **items:** take MCP servers on the Hermes and OpenClaw harnesses ([#102](https://github.com/musher-dev/catalog-content/issues/102)) ([003379d](https://github.com/musher-dev/catalog-content/commit/003379d98f820d5a7c6c53b7ff7c8a6f6a29cc74))
* **items:** take openclaw's viewer identity from the platform allocation ([6405c57](https://github.com/musher-dev/catalog-content/commit/6405c5743835d4915e990b8a33f59d2e9e8ab90c))
* **items:** take the language model from an external node ([8a4da6e](https://github.com/musher-dev/catalog-content/commit/8a4da6e667b3556953460b2d6a77adea97a6b57a))
* **items:** wire open-webui to an LLM endpoint node instead of a sibling that is not there ([6526966](https://github.com/musher-dev/catalog-content/commit/65269664575691dee9ed1cb01f9cbcf24a636153))
* **mealie-meal-planner:** add Mealie with the Basil meal-planner agent ([#85](https://github.com/musher-dev/catalog-content/issues/85)) ([7121edb](https://github.com/musher-dev/catalog-content/commit/7121edb81ff17681a2a93e56567f2e3863b87412))
* migrate the catalog to the v2 document specifications ([bad462e](https://github.com/musher-dev/catalog-content/commit/bad462e0ae952487928f9e2a1f48eb9d7e4a3a55)), refs [#67](https://github.com/musher-dev/catalog-content/issues/67)
* **musher-agents:** add musher-agent-hermes, the plain Hermes Agent ([#158](https://github.com/musher-dev/catalog-content/issues/158)) ([6d9526e](https://github.com/musher-dev/catalog-content/commit/6d9526eaee83a3d61c1091644c79ac686d84e639))
* **musher-agents:** add musher-agent-openclaw for the agent template ([#156](https://github.com/musher-dev/catalog-content/issues/156)) ([9d38097](https://github.com/musher-dev/catalog-content/commit/9d380977edf436acb37d16a085323a51b6a66f55))
* **musher-agents:** compress hosted Hermes below Haiku 5.5's 100k price step ([#174](https://github.com/musher-dev/catalog-content/issues/174)) ([6c65b18](https://github.com/musher-dev/catalog-content/commit/6c65b187fddc4d4d50bef3a16a3bb78d94ec0fec))
* **musher-agents:** give musher-agent-hermes an AIO Sandbox computer ([#160](https://github.com/musher-dev/catalog-content/issues/160)) ([79d8eb6](https://github.com/musher-dev/catalog-content/commit/79d8eb6e141b235ac9ffa683a747c85f1abfeafd))
* **musher-agents:** give musher-agent-openclaw an AIO Sandbox computer ([#159](https://github.com/musher-dev/catalog-content/issues/159)) ([c46bbf0](https://github.com/musher-dev/catalog-content/commit/c46bbf074bb33278f4c59ef3249acb9c7a7d2293))
* **musher-agents:** move musher-agent-hermes to Hermes Agent v1.0.4 ([8f69303](https://github.com/musher-dev/catalog-content/commit/8f693034f42d4557fd3d7f065f8119fbdd509c19))
* **musher-agents:** move musher-agent-hermes to Hermes Agent v1.1.0 ([#162](https://github.com/musher-dev/catalog-content/issues/162)) ([8f69303](https://github.com/musher-dev/catalog-content/commit/8f693034f42d4557fd3d7f065f8119fbdd509c19))
* **musher-agents:** move musher-agent-openclaw to OpenClaw 2026.12.12 ([99e144e](https://github.com/musher-dev/catalog-content/commit/99e144e4789403a619fc2df67abecc5a6a0382f9))
* **musher-agents:** move musher-agent-openclaw to OpenClaw 2026.12.19 ([#161](https://github.com/musher-dev/catalog-content/issues/161)) ([99e144e](https://github.com/musher-dev/catalog-content/commit/99e144e4789403a619fc2df67abecc5a6a0382f9))
* **musher-agents:** run musher-agent-openclaw's web node on small compute ([#168](https://github.com/musher-dev/catalog-content/issues/168)) ([b3334ff](https://github.com/musher-dev/catalog-content/commit/b3334ff20e273319acabab76067ae0bd3bd4de15))
* **musher-engines:** add the engines behind a model someone runs ([#189](https://github.com/musher-dev/catalog-content/issues/189)) ([7985585](https://github.com/musher-dev/catalog-content/commit/7985585a82385ddf0632860e74f70cc02343a231))
* **openclaw:** offer every model on the connection's gateway ([7bc99e9](https://github.com/musher-dev/catalog-content/commit/7bc99e9bdbaf53c2d357df9b77ad31645d203df6))
* **openclaw:** offer every model on the connection's gateway ([83582b5](https://github.com/musher-dev/catalog-content/commit/83582b525c62797a5bab5f6c2d836ee77fffc7d4))
* **postiz:** take LinkedIn app keys and state which networks connect ([#117](https://github.com/musher-dev/catalog-content/issues/117)) ([5ca3de5](https://github.com/musher-dev/catalog-content/commit/5ca3de5ddf14d771d1feb5f99cb59562974a48ca))
* **repo:** publish the content as a versioned release ([#204](https://github.com/musher-dev/catalog-content/issues/204)) ([559de93](https://github.com/musher-dev/catalog-content/commit/559de93c985ed862b4efa87d782d8f19eee958a0))
* **tests:** hold the corpus to the published spec contracts ([b4bf1ce](https://github.com/musher-dev/catalog-content/commit/b4bf1ceb8e403d1751733385417ded46787f906e))
* **tests:** validate the catalog corpus against musher-dev/spec ([e606ef3](https://github.com/musher-dev/catalog-content/commit/e606ef3d378a5d8f17633cf0bf4824e2cd1dd79e))


### Bug Fixes

* **agents:** answer a chat command whose result is over 256 KiB ([#215](https://github.com/musher-dev/catalog-content/issues/215)) ([977428a](https://github.com/musher-dev/catalog-content/commit/977428a14fc89881f1dae04392ee559869ebd622))
* **agents:** keep hosted chats usable across a restart ([#192](https://github.com/musher-dev/catalog-content/issues/192)) ([091aa52](https://github.com/musher-dev/catalog-content/commit/091aa525d7b2607d71a33a4f68d6882308b1f6c1))
* **agents:** keep OpenClaw's harness origin on chat history rows ([#164](https://github.com/musher-dev/catalog-content/issues/164)) ([8ec7774](https://github.com/musher-dev/catalog-content/commit/8ec77747ff7373e619cb656ae645db998ccce202))
* **code-server:** run on general.standard.nano ([afb5665](https://github.com/musher-dev/catalog-content/commit/afb5665e359670e74ff12131864b9a06463899f5))
* **coder:** run on the smallest compute that fits one user ([0df4002](https://github.com/musher-dev/catalog-content/commit/0df400243497e8db5987ba292ccfddee3e8101be))
* **coder:** v2.38.10 with sign-in and relay fixes; bump postgres to 17.12 ([#83](https://github.com/musher-dev/catalog-content/issues/83)) ([39658e5](https://github.com/musher-dev/catalog-content/commit/39658e5031ddc1d3c691d11870bb3f1d54cbb20e))
* **devcontainer:** pin the editor's schemas to the suite's releases ([9686bcb](https://github.com/musher-dev/catalog-content/commit/9686bcb49da49490b25febf3725fc9ca00b16e5d))
* **devcontainer:** pin the editor's schemas to the suite's releases ([497f695](https://github.com/musher-dev/catalog-content/commit/497f6951f2e0de7002bf7c40f31ed1f3041f7343))
* **flowise:** run on general.standard.nano ([280b53c](https://github.com/musher-dev/catalog-content/commit/280b53cee791f6c445bd9f2999bf186d272d2109))
* **hermes-agent:** run Hermes Agent v0.23.3 ([#91](https://github.com/musher-dev/catalog-content/issues/91)) ([4dda61e](https://github.com/musher-dev/catalog-content/commit/4dda61eab3c7c7de2c799c637e19181c89ef768c))
* **hindsight:** make the database and model base URLs optional ([#144](https://github.com/musher-dev/catalog-content/issues/144)) ([bf36030](https://github.com/musher-dev/catalog-content/commit/bf360306fc499433436cafad0b4a748dd790d3d2))
* **items:** admit any token-holding browser to openclaw, drop the pairing watcher ([42e54bc](https://github.com/musher-dev/catalog-content/commit/42e54bc725177fbd595860bb9a7c174875467f1e))
* **items:** adopt spec [#79](https://github.com/musher-dev/catalog-content/issues/79) — tag the platform defaults, and give the install form a vocabulary ([a057da4](https://github.com/musher-dev/catalog-content/commit/a057da41b706f8cf6d63b3370c4e80a1e2d49bd2))
* **items:** adopt the org LLM connection where images allow it, and fix every item's review findings ([0b4bdce](https://github.com/musher-dev/catalog-content/commit/0b4bdce2f0f75c6bd0e2f53d78b9593e8803a911))
* **items:** align the catalog with spec [#80](https://github.com/musher-dev/catalog-content/issues/80) — renames, resourceType, and the external LLM node ([a4f4ba3](https://github.com/musher-dev/catalog-content/commit/a4f4ba3e2cef33bbd2c31b3e5043ca549ed98a28))
* **items:** approve openclaw device pairing in-container ([9a65054](https://github.com/musher-dev/catalog-content/commit/9a650542ab37f11bc2cdb7db5709e4616aac64b0))
* **items:** approve openclaw device pairing in-container ([d9a882e](https://github.com/musher-dev/catalog-content/commit/d9a882e69c7d538d24e747969c6987315dec9dfc)), refs [#6](https://github.com/musher-dev/catalog-content/issues/6)
* **items:** bind label-studio's own origin so its login form is accepted ([dc00d3f](https://github.com/musher-dev/catalog-content/commit/dc00d3fa2f36712569a84db9eb8a6229abee7a5b))
* **items:** bind label-studio's own origin so its login form is accepted ([a2bf352](https://github.com/musher-dev/catalog-content/commit/a2bf3522bfa880d51763645336ca1581afcdde18)), refs [#14](https://github.com/musher-dev/catalog-content/issues/14)
* **items:** bump openclaw to 2026.8.1 and correct the gateway probe and bind ([af8a753](https://github.com/musher-dev/catalog-content/commit/af8a7533a84b52383ef90067aeb3bd3be05515e9))
* **items:** bump openclaw to 2026.8.1 and correct the gateway probe and bind ([8735910](https://github.com/musher-dev/catalog-content/commit/8735910f57555b3aef15ca224097c83f31ce97ea))
* **items:** feed n8n's webhook base through N8N_WEBHOOK_URL, not the deprecated name ([409772e](https://github.com/musher-dev/catalog-content/commit/409772ef0712650f0b9c01be3fbe372570619cbd))
* **items:** give open-webui's first boot room to finish before the gate closes ([ab913a4](https://github.com/musher-dev/catalog-content/commit/ab913a4246a129ef938d626dfa0f999899a29d38))
* **items:** give open-webui's first boot room to finish before the gate closes ([acc69a8](https://github.com/musher-dev/catalog-content/commit/acc69a85d4fa6e0d1387b0d505d8c4b67bd7edf9)), refs [#12](https://github.com/musher-dev/catalog-content/issues/12)
* **items:** keep AGENTS for agents, and file agent tools by what they are ([#96](https://github.com/musher-dev/catalog-content/issues/96)) ([8118da1](https://github.com/musher-dev/catalog-content/commit/8118da1224462dcfdf07e49badc0f37885f2bcf0))
* **items:** keep qdrant's snapshots on its volume, and turn its telemetry off ([857b0e3](https://github.com/musher-dev/catalog-content/commit/857b0e33ef75c0ef5aee3580c17be64e6b5eacf4))
* **items:** keep the anti-expansion patterns inside the platform screen ([#107](https://github.com/musher-dev/catalog-content/issues/107)) ([1349dff](https://github.com/musher-dev/catalog-content/commit/1349dff83c373f9122612459811d869c49cf2a98))
* **items:** label hermes-agent's model provider custom:musher ([#87](https://github.com/musher-dev/catalog-content/issues/87)) ([42a6dd3](https://github.com/musher-dev/catalog-content/commit/42a6dd379818697ecdaa95e3a11aea9665ece16b))
* **items:** label mealie-meal-planner's model provider custom:musher ([#88](https://github.com/musher-dev/catalog-content/issues/88)) ([07f0936](https://github.com/musher-dev/catalog-content/commit/07f09361ebf0c6d982bbc8b39b50a6f2f47e4c38))
* **items:** let mlflow's UI write, and ship the drivers its store options need ([3e50556](https://github.com/musher-dev/catalog-content/commit/3e505566d3a1058242f76f1831dadd9442d50016))
* **items:** let n8n and openclaw import into API v2 ([2556daf](https://github.com/musher-dev/catalog-content/commit/2556daf7b2888dc8047a1db060d6dc537755fcd1))
* **items:** let n8n and openclaw import into API v2 ([67a91df](https://github.com/musher-dev/catalog-content/commit/67a91df738638cef6e7e23b3587fe95aa7d67a9e))
* **items:** make llm-endpoint's model required, since an output forwards it ([b2f75d0](https://github.com/musher-dev/catalog-content/commit/b2f75d0359a3b7e27299e0449eca15cb40c67d02)), refs [#32](https://github.com/musher-dev/catalog-content/issues/32)
* **items:** match Hermes's context window after the gateway's provider prefix ([#173](https://github.com/musher-dev/catalog-content/issues/173)) ([87eba63](https://github.com/musher-dev/catalog-content/commit/87eba635cb0f9cd7b798cb5d987547bf1b11f783))
* **items:** name opencode's model provider "Musher LLM connection" ([#89](https://github.com/musher-dev/catalog-content/issues/89)) ([2738f53](https://github.com/musher-dev/catalog-content/commit/2738f53a2bef691f621224f7640926207fa9e90e))
* **items:** name the Deployment tab in component and blueprint text ([#177](https://github.com/musher-dev/catalog-content/issues/177)) ([7456b78](https://github.com/musher-dev/catalog-content/commit/7456b787884f35edd4cc58c6a857aae6a4b3d393))
* **items:** name the Deployment tab in component descriptions and blueprint comments ([7456b78](https://github.com/musher-dev/catalog-content/commit/7456b787884f35edd4cc58c6a857aae6a4b3d393)), refs [#175](https://github.com/musher-dev/catalog-content/issues/175)
* **items:** pin the AIO Sandbox image by its index digest ([#119](https://github.com/musher-dev/catalog-content/issues/119)) ([f325977](https://github.com/musher-dev/catalog-content/commit/f32597744d8c4b7619af4d2f477136057d6af1bd))
* **items:** point qdrant users at /dashboard, size mlflow for its server ([894fa0e](https://github.com/musher-dev/catalog-content/commit/894fa0eb795ffe8d9dc6cc4cff3dc8bd56b9eccc))
* **items:** point qdrant users at /dashboard, size mlflow for its server ([7613630](https://github.com/musher-dev/catalog-content/commit/7613630d4b0eab90bf62953c8ee4259c9f6218a8)), refs [#10](https://github.com/musher-dev/catalog-content/issues/10)
* **items:** probe openclaw readiness on /healthz and run 2026.10.2 ([ca21af2](https://github.com/musher-dev/catalog-content/commit/ca21af2d1296f9b5492c3250fd9c8d9006a3858d))
* **items:** probe openclaw readiness on /healthz and run 2026.10.2 ([93f1b35](https://github.com/musher-dev/catalog-content/commit/93f1b35fe171b956fe699658b34c4651d43a166a))
* **items:** raise every revision the v2 migration rewrote ([10ef7a7](https://github.com/musher-dev/catalog-content/commit/10ef7a77fcfa19ddb17ae35af618b0d915c90d23))
* **items:** raise every revision the v2 migration rewrote ([d8ff910](https://github.com/musher-dev/catalog-content/commit/d8ff91004acb728b9677421d5a708b8c481777e6))
* **items:** raise hermes-agent's llm component to revision 4, and fail a same-revision text change ([#92](https://github.com/musher-dev/catalog-content/issues/92)) ([5d7a55f](https://github.com/musher-dev/catalog-content/commit/5d7a55f8f2701e6b3be0ca4b10c0cb80633eb1d8))
* **items:** re-spell the corpus for spec [#80](https://github.com/musher-dev/catalog-content/issues/80) and enforce its new rules ([1e24643](https://github.com/musher-dev/catalog-content/commit/1e24643f1360c07bc00ed5752062c6304f0da7f7))
* **items:** re-spell the corpus for spec [#93](https://github.com/musher-dev/catalog-content/issues/93) and enforce LIST-ITEM-001 ([aa2ef2e](https://github.com/musher-dev/catalog-content/commit/aa2ef2e461e681068f066311262a45963fddc461))
* **items:** re-spell the corpus for spec [#93](https://github.com/musher-dev/catalog-content/issues/93) and enforce LIST-ITEM-001 ([0d8abb5](https://github.com/musher-dev/catalog-content/commit/0d8abb57842c8cf4c768628d8efbfae2a243b9ee))
* **items:** re-spell the corpus for spec [#94](https://github.com/musher-dev/catalog-content/issues/94) and author every install form ([72b9999](https://github.com/musher-dev/catalog-content/commit/72b9999afba645f64a0d39a6174825742d9f244d))
* **items:** re-spell the corpus for spec [#94](https://github.com/musher-dev/catalog-content/issues/94) and author every install form ([7c91879](https://github.com/musher-dev/catalog-content/commit/7c91879c2465d4dd3fda7581c61897093ce4be8c))
* **items:** re-spell the corpus for the v1 grammar and take the LLM as one connection ([0614ca5](https://github.com/musher-dev/catalog-content/commit/0614ca5712892dc2237fd12ffcf7f3f73c20ca18))
* **items:** re-spell the corpus for the v1 grammar and take the LLM as one connection ([7cf8ff4](https://github.com/musher-dev/catalog-content/commit/7cf8ff43ee57cf2123b39bfdc36f73bbfb044b18))
* **items:** refuse model settings that the harness config would expand ([#106](https://github.com/musher-dev/catalog-content/issues/106)) ([f039084](https://github.com/musher-dev/catalog-content/commit/f03908422bd513f6c25085b7229ba24965078ca1))
* **items:** restore hermes-agent-computer in openclaw-computer ([#154](https://github.com/musher-dev/catalog-content/issues/154)) ([20be107](https://github.com/musher-dev/catalog-content/commit/20be107ab13e3ddfe1adc95551c28f799ed1ccfb))
* **items:** restore openclaw-computer in hermes-agent-computer ([#153](https://github.com/musher-dev/catalog-content/issues/153)) ([479c6d3](https://github.com/musher-dev/catalog-content/commit/479c6d3a9bdf3d06af8af3b1811b55e28bb286db))
* **items:** run every node on the smallest compute that fits one user ([c868c54](https://github.com/musher-dev/catalog-content/commit/c868c546658e9147c560956785747ddfc3249757))
* **items:** run open-webui-vllm on the plain vLLM image, 45 min to start ([ae0cc7b](https://github.com/musher-dev/catalog-content/commit/ae0cc7b3df75084819a59c4a5a110413f9784bfb))
* **items:** say there is no root under no-new-privileges ([#82](https://github.com/musher-dev/catalog-content/issues/82)) ([42b6e34](https://github.com/musher-dev/catalog-content/commit/42b6e34bc8028c5110b03b1062876e0e71d046cd))
* **items:** send Hindsight's model calls without a sampling temperature ([#150](https://github.com/musher-dev/catalog-content/issues/150)) ([670c881](https://github.com/musher-dev/catalog-content/commit/670c88133c384ee67456542b79d01a64a4f1a41e))
* **items:** stop holding a started Open WebUI back for 180 s ([#183](https://github.com/musher-dev/catalog-content/issues/183)) ([e84144b](https://github.com/musher-dev/catalog-content/commit/e84144b7c0dd0f71b4ac26132eec37ca19b92a72))
* **items:** stop offering Doom's VNC password as a sign-in detail ([#181](https://github.com/musher-dev/catalog-content/issues/181)) ([3e34a5f](https://github.com/musher-dev/catalog-content/commit/3e34a5f5d3feb7895f48ad7881b6a67fe4d1d298))
* **items:** stop promising label-studio admin rotation the image never performs ([d6ff8a9](https://github.com/musher-dev/catalog-content/commit/d6ff8a94cd57fd778478f33788f9249dfd084459))
* **items:** stop promising langflow admin rotation the image never performs ([6f1bbc0](https://github.com/musher-dev/catalog-content/commit/6f1bbc0aa48306fafe14c3df899994597d3fb63f))
* **items:** stop telling litellm users to configure upstreams it cannot store ([754c48e](https://github.com/musher-dev/catalog-content/commit/754c48e831fcd9ce2febbf4587a55220abb8ab46))
* **items:** stop telling postgres users its password is generated ([4074d6b](https://github.com/musher-dev/catalog-content/commit/4074d6b61a5bfce400c2534bd85165f01d2dcb5d))
* **items:** stop treating mlflow's backend store URI as a secret ([1b7ce6a](https://github.com/musher-dev/catalog-content/commit/1b7ce6a7ddb22fc075d07a84a0be8e119c741041))
* **items:** stop treating mlflow's backend store URI as a secret ([7d5ea56](https://github.com/musher-dev/catalog-content/commit/7d5ea567a0cc0825edeba3e06e5129b1f53eb52e))
* **items:** tag label-studio's platform defaults and lead its form with the email ([54157f3](https://github.com/musher-dev/catalog-content/commit/54157f371a57d147180e796b1fe7c63e115b3b8d))
* **items:** tag n8n's platform defaults and lead its form with the timezone ([a3377cf](https://github.com/musher-dev/catalog-content/commit/a3377cf2de0adf54891d66f62167a003729b1498))
* **items:** tag openclaw's public origin and name its timezone ([b72027c](https://github.com/musher-dev/catalog-content/commit/b72027c5340f6adedadf39368c0aa5650261bfb5))
* **items:** tell Hermes the model facts the inference gateway does not publish ([#171](https://github.com/musher-dev/catalog-content/issues/171)) ([8467833](https://github.com/musher-dev/catalog-content/commit/8467833caa63f91b6f6fae4ede4422f5bc7662c0))
* **items:** tell open-webui's connection truth: it needs tool calls and is saved at first boot ([97401a4](https://github.com/musher-dev/catalog-content/commit/97401a40d80fa76ce518c03d1036fe1a4ab0ae4a)), refs [#32](https://github.com/musher-dev/catalog-content/issues/32)
* **items:** unlink hermes-agent-computer from openclaw-computer ([#152](https://github.com/musher-dev/catalog-content/issues/152)) ([5320733](https://github.com/musher-dev/catalog-content/commit/53207333d8c23e8092d3145d4c865effb2fd9807))
* **items:** unlink openclaw-computer from hermes-agent-computer ([#151](https://github.com/musher-dev/catalog-content/issues/151)) ([b89684d](https://github.com/musher-dev/catalog-content/commit/b89684d99cf2f0519da8456653bd9e21fea0385f))
* **items:** widen flowise's first-boot gate and correct its listing ([20712d4](https://github.com/musher-dev/catalog-content/commit/20712d4a40bd0c20f0e448c1fae86165c56f791e))
* **label-studio:** run on general.standard.nano ([5a920b8](https://github.com/musher-dev/catalog-content/commit/5a920b8a566cd9bce92d01e516e8ff93111bae71))
* **langflow:** run on general.standard.nano ([315ba5c](https://github.com/musher-dev/catalog-content/commit/315ba5c6282c75d6b9b1b4ead2623e359fbff20c))
* **listings:** stop holding six started apps back ([#213](https://github.com/musher-dev/catalog-content/issues/213)) ([aa74378](https://github.com/musher-dev/catalog-content/commit/aa743782f84418797468c3b6886446cd464d9453))
* **litellm-stack:** run each node on the smallest compute that fits ([1169621](https://github.com/musher-dev/catalog-content/commit/116962144462d4743fa5627b1bd6d2ea8f688534))
* **mealie-meal-planner:** Mealie v3.31.0 and Hermes Agent v0.23.3 ([#86](https://github.com/musher-dev/catalog-content/issues/86)) ([f611684](https://github.com/musher-dev/catalog-content/commit/f6116843f60b05486c7c7588010dc7db33f121b6))
* **mealie-meal-planner:** pull the MCP server image from Musher's registry ([#104](https://github.com/musher-dev/catalog-content/issues/104)) ([0ee49e1](https://github.com/musher-dev/catalog-content/commit/0ee49e11d0e1ed5f467f058e01e857a6c8908746))
* **meilisearch:** run on general.economy.nano ([00c782b](https://github.com/musher-dev/catalog-content/commit/00c782b61e88efcabe5e04b025ae410408b5d4c4))
* **mlflow:** run on general.standard.nano ([b03cbc0](https://github.com/musher-dev/catalog-content/commit/b03cbc0c146bff99b0df9fda8965a4dd1e3dcdee))
* **musher-agents:** drive Hermes's browser tool on the computer's Chromium ([#167](https://github.com/musher-dev/catalog-content/issues/167)) ([1501b43](https://github.com/musher-dev/catalog-content/commit/1501b43300f8ab6b1f02f045ebc9a2616f0cef80))
* **musher-agents:** drive OpenClaw's browser tool on the computer's Chromium ([#166](https://github.com/musher-dev/catalog-content/issues/166)) ([2f2d516](https://github.com/musher-dev/catalog-content/commit/2f2d5168065d50854047b380e8af06c52894533d))
* **musher-agents:** raise musher-agent-openclaw past staging's revisions ([#165](https://github.com/musher-dev/catalog-content/issues/165)) ([623bb55](https://github.com/musher-dev/catalog-content/commit/623bb552e9a71d28082c955f1e468cc0f56eb9aa))
* **musher-agents:** raise musher-agent-openclaw past the revisions staging holds ([623bb55](https://github.com/musher-dev/catalog-content/commit/623bb552e9a71d28082c955f1e468cc0f56eb9aa))
* **open-webui-vllm:** follow the open-webui item to v0.13.3 on nano ([4d4a7ea](https://github.com/musher-dev/catalog-content/commit/4d4a7ea3d80e72cee5c3e4179e0e2adfc8a3f943))
* **open-webui:** run on general.standard.nano ([03e7edb](https://github.com/musher-dev/catalog-content/commit/03e7edbf41ba77f9f39a450f6c5af845fbc645e8))
* **open-webui:** stop holding a started app back for 180 seconds ([e84144b](https://github.com/musher-dev/catalog-content/commit/e84144b7c0dd0f71b4ac26132eec37ca19b92a72))
* **openclaw:** publish revision 13, and follow a moved connection's model ([27784e3](https://github.com/musher-dev/catalog-content/commit/27784e3da5c695170445207c4edeed427efc2e87))
* **openclaw:** publish revision 13, and follow a moved connection's model ([3210bb1](https://github.com/musher-dev/catalog-content/commit/3210bb1c2edbdece436de79bee4dec56118fe578))
* **openclaw:** run on general.standard.nano ([7732e6a](https://github.com/musher-dev/catalog-content/commit/7732e6acb725f62436edfd9cb613b63fb9a68d40))
* **opencode:** run on general.standard.nano ([2314b91](https://github.com/musher-dev/catalog-content/commit/2314b91656a8cd647d668040b0be3b811b4cd39a))
* **openhands-agent-canvas:** run on upstream's single-user size ([e3c9fc5](https://github.com/musher-dev/catalog-content/commit/e3c9fc5f5dab0ac72eca19e317801eb740cd511c))
* **paperclip:** run on upstream's own server size ([bb40fb0](https://github.com/musher-dev/catalog-content/commit/bb40fb0033e5dd31259ba2415d274ba2b3454917))
* **qdrant:** run on general.economy.nano ([d348f7f](https://github.com/musher-dev/catalog-content/commit/d348f7f1423ecd230ba4a97d44ce324f02f4a8ba))
* **tests:** decide ERR_SECRET_LITERAL, and drop mlflow's authored secret ([3149afb](https://github.com/musher-dev/catalog-content/commit/3149afb1f47faf3d34b71b0e38801b32b714250e))
* **tests:** decide ERR_SECRET_LITERAL, and drop mlflow's authored secret ([74e0038](https://github.com/musher-dev/catalog-content/commit/74e00384a2220db5b1c8965d926171e1955bb82c))
* **tests:** hold the corpus to the stable v1.0.0 specifications ([c938888](https://github.com/musher-dev/catalog-content/commit/c93888828ab45f51e0fc67e00cd2088e63ab3d8d))
* **tests:** hold the corpus to the stable v1.0.0 specifications ([fe47b36](https://github.com/musher-dev/catalog-content/commit/fe47b36761bf4d8b8ffe822c7aa0e6aec4a54d62))


### Code Refactoring

* **repo:** hold every item in a project directory ([#203](https://github.com/musher-dev/catalog-content/issues/203)) ([9dcf97c](https://github.com/musher-dev/catalog-content/commit/9dcf97c8c11727e02158f8a04f627266ea6fe897))
