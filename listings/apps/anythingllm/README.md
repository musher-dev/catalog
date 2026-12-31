# AnythingLLM

AnythingLLM for one team: chat over documents, agents and a developer API, in one
container, on the organization's model connection.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `anythingllm` | `mintplexlabs/anythingllm:1.19.0` | 3001 (public) | 10 GiB at `/app/server/storage` | general.standard.small | - |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection, and hands
  its address, key and model name to `anythingllm`.
- **`anythingllm` does all the work.** The server holds the interface, the API, the
  embedding model and the LanceDB vector store. A document collector runs beside it. It
  parses files, and starts Chromium to read web pages.
- **Documents are indexed inside the container.** Only the question and the passages
  found for it go to the language model.
- **Everything worth keeping is on the one volume:** the SQLite database, documents,
  vectors, uploads and the embedding model.
- **The developer API skips Musher's sign-in,** because programs call it. AnythingLLM
  checks an API key there. One route needs none: it takes no input, returns nothing, and
  only rewrites the container's `.env` file.

## Why it is set up this way

- **AnythingLLM has no password of its own here,** so Musher's sign-in is the only one.
  An admin can turn on its multi-user mode, which is kept in the database.
- **Provider settings changed in the interface are lost at a restart.** AnythingLLM
  writes them to a `.env` file beside its code, not to the volume. The values from the
  blueprint win at every start.
- **The encryption key and its salt are generated here** for the same reason.
  AnythingLLM would keep its own only in that file, and a restart would make what it had
  encrypted unreadable.
- **The website chat widget stays behind the sign-in.** Its routes share a prefix with the
  ones that manage widgets, and those check no credential in this mode.
- **A bearer token does not skip the sign-in either.** The interface's own routes check
  none, so any token at all would open the workspace.
- **Chromium runs without its sandbox.** With it, the container would need extra
  privileges.
- **4 GiB of memory.** Upstream asks for at least 2 GB, which leaves no room for the
  embedding model and Chromium together.

## Model access

The address, key and model name of any OpenAI-compatible API are settings that
AnythingLLM reads at every start, so a changed connection arrives with a restart. The
model needs streaming and tool calls, but no embeddings. AnythingLLM cannot ask for the
size of the context window, so the deploy form does.

## Upgrading

- AnythingLLM changes its database when it starts. Back up the volume first, and keep the
  encryption key and its salt with the backup.
- Pin a release number. Upstream rebuilds `latest` between releases.
- After a new version, check again that every route under `/api/v1` asks for a key.
