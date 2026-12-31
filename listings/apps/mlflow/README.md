# MLflow

An MLflow tracking server with its own login, in one container. Runs and files start on
its volume, and can go to a database and a bucket you already have.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `ghcr.io/mlflow/mlflow:v3.19.0-full` | 5000 (public) | 20 GiB at `/mlflow` | general.standard.nano | - |

<!-- /list -->

## How it fits together

- **One server does everything:** the interface, the tracking API, the model registry and
  the files. Clients send files through the server, so they never need the bucket's own
  credentials.
- **There are two sign-ins.** Musher admits a person to the pages, and MLflow then asks
  for a name and password of its own.
- **The routes that MLflow's client calls skip Musher's sign-in,** as do those that
  receive traces. MLflow checks the login on each. It leaves one open on purpose, which
  reports on the server and holds no secrets.
- **The deploy form can point MLflow elsewhere:** the runs to PostgreSQL or MySQL, the
  files to S3 or Google Cloud Storage. The logins stay on the volume.

## Why it is set up this way

- **The `-full` image.** The plain one has no drivers for PostgreSQL, S3 or Google Cloud
  Storage, so those choices on the form would fail.
- **The start command writes the login's settings each time.** By default MLflow keeps its
  accounts outside the volume, and only a settings file can move them.
- **One worker, and no background jobs.** By default MLflow starts four workers and about
  nine job processes, each a whole Python program. The jobs run evaluations that need a
  model, and none is set up here.
- **The database address is not treated as a secret.** Its default holds none, and the
  platform allows no default on a secret. An address with a password in it can therefore
  appear in previews and logs. The form says so.
- **MLflow is told its own public address,** or it refuses every search and edit made in a
  browser. Its check on the host name is off, because Musher's proxy is the only way in.
- **Saved provider keys have a passphrase of their own.** Without one, MLflow encrypts them
  with a passphrase that is printed in its source.
- **The admin password counts once,** when the first start creates the account. Later it
  changes only in MLflow.

## Model access

Nothing is wired. Tracking and the registry use no model.

MLflow's AI gateway keeps providers and keys in the MLflow database. A person adds them on
screen or a script through the API, and no setting fills them before the first start.
Settings can name a default model for judges, with its address and key. On the server,
though, judges run as background jobs, which are off here.

## Upgrading

- Revisions of the component before 17 had no passphrase for provider keys. The first start
  after that moves the saved keys to the deployment's own, once, and leaves
  `/mlflow/.keys-moved` behind. Someone who could read the database or a copy of it before
  could read those keys, so replace them if that may have happened.
- Never change the passphrase afterwards. The saved keys cannot be read without it.
- The first start on a newer version migrates the database before the server answers.
  Upstream says this can be slow, and that a migration cut short may be left half done.
  The startup check allows half an hour, so let it finish.
- Upstream asks for a backup first. This item has no way to make one of its own SQLite
  files, so runs that matter belong in a PostgreSQL or MySQL with backups.
