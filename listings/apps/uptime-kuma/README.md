# Uptime Kuma

Uptime Kuma with its admin account already made, behind Musher's sign-in.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `louislam/uptime-kuma:2.5.14` | 3001 (public) | 5 GiB at `/app/data` | general.standard.nano | - |
| `bootstrap-admin` (a job, runs at each rollout) | `louislam/uptime-kuma:2.5.14` | - | - | general.economy.nano | `web` |

<!-- /list -->

## How it fits together

- **`web` is all of Uptime Kuma:** the dashboard, the checks and the status pages. Its
  volume holds a SQLite database, and the logos and screenshots.
- **`bootstrap-admin` runs once at each rollout and stops.** It waits for `web`, then
  creates the admin with the generated password. It also tells Uptime Kuma that it is
  behind a proxy, and turns its login off.
- **Status pages, badges and push addresses are open to the internet.** That is what they
  are for. A push address has a secret in it.

## Why it is set up this way

- **The job exists because a new Uptime Kuma belongs to whoever opens it first.** No
  setting makes the first account in this version. Upstream plans one for 3.0.
- **Uptime Kuma's own login is off,** because it cannot take an account from Musher's
  sign-in, which guards the dashboard already. The account and its password stay, so an
  admin can turn the login on again.
- **A later run changes nothing.** The job stops when it finds an account, so what people
  set stays as it is. For the same reason, a new password on the deployment does not reach
  Uptime Kuma.
- **A status page is public as soon as it exists.** Uptime Kuma does not check whether it
  was marked as published.
- **The metrics page is not open.** With the login off it asks for no password, and it
  lists every monitor.
- **SQLite is named as the database,** or every page would wait behind a question about
  which one to use.
- **The full image,** because monitors that open a real browser need its Chromium. The
  machine has 2 GiB for the same reason.

## Upgrading

- Back up the volume first. Uptime Kuma changes its database when it starts.
- Move the image of the job together with that of `web`. The job uses a library from
  inside it, and follows the steps of that version's setup page.
- When 3.0 arrives, look at whether its own setting for the first account can replace the
  job.
- Keep the volume on a local disk. Upstream does not support NFS.
