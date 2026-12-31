# Label Studio

The open-source edition of Label Studio in one container, with its database and its
files on one volume.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `heartexlabs/label-studio:1.23.2` | 8080 (public) | 10 GiB at `/label-studio/data` | general.standard.nano | - |

<!-- /list -->

## How it fits together

- **One Django process serves everything:** the interface, the REST API and uploads. Its
  database is SQLite.
- **There are two sign-ins.** Musher admits a person to the deployment, and Label Studio
  then asks for its own account.
- **The first start creates the admin,** from the email of the person who deploys and a
  generated password. Everyone else joins by invite link.
- **The REST API skips Musher's sign-in,** because SDKs and scripts call it. Label Studio
  asks each request for a token.

## Why it is set up this way

- **The public address goes in twice.** Label Studio builds its links from one setting,
  and accepts its sign-in form from the origins in another. Without the second, sign-in
  answers 403, because the container sees plain HTTP behind Musher's HTTPS. Every page
  still loads and the health check still passes, so the deployment looks fine.
- **That origin is the exact address.** A trailing slash matches nothing, and a wildcard
  would trust the deployments of everyone else on Musher.
- **The admin password counts once.** Label Studio reads it when it creates the account.
  Later it changes only in Label Studio.
- **The session key is generated here,** so sessions survive a new container, and two
  replicas would agree.
- **The first start takes a few minutes.** All the migrations run on one vCPU before
  anything listens, so the startup check waits up to 15 minutes.
- **It calls no language model.** This edition has no setting for one. A model joins as an
  ML backend, a service of its own that a person connects in each project. Label Studio
  refuses private addresses, so that service needs a public one. Prompts, which calls
  language models directly, is part of the Enterprise edition.

## Upgrading

- Label Studio changes its database when it starts. Back up the volume first.
- The admin's email comes from whoever created the deployment. A deployment from before
  that change, set up with another email, gets a second admin when it upgrades.
- Both settings for the public address have to survive a new version. Test the sign-in
  form itself. The health check does not notice when it breaks.
