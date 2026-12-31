# Jobs

A job has a name and a payload. A job that fails runs again, up to five times,
which `max_retries` in [Configuration](configuration.md) changes.

- `lanternfish add <name>` adds a job.
- `lanternfish list` shows the jobs that wait.
- `lanternfish cancel <id>` cancels one.

For a list of apps that can run beside a queue, see the
[catalog](https://musher.dev/catalog).
