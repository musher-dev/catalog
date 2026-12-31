# SeaweedFS

A private S3 store in one part, for an app that wants a bucket for uploads or exports.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `chrislusf/seaweedfs:4.53` | 8333 | 10 GiB at `/data` |

<!-- /list -->

## How it fits together

An app gives the store a bucket name and a pair of keys. It takes back six outputs for
the part that connects: the address, the bucket, the region, both keys, and a flag for
path-style addressing. A client has to use path-style, because the private address
cannot carry the bucket's name in front.

## Why it is set up this way

- **All of SeaweedFS runs in one process,** in the mode the image starts by default.
  This mode makes the bucket at each start, so no setup job is needed.
- **The key is an administrator,** read at each start. A new key replaces the old one at
  the next restart.
- **Only the S3 address is declared.** The other servers inside check nobody, and
  nothing routes to them. WebDAV, the admin pages, the Iceberg and Lance services and
  the telemetry are off.
- **A store that browsers reach needs a public address.**
  [`plane`](../../apps/plane/README.md) puts it behind its gateway, and `lobehub` keeps
  a version of its own.

## Upgrading

- Back up the volume. There is one copy of the data and no replication.
- Stay on the plain tag. The `_large_disk` images store data in another format, and
  `_full` and `_rocksdb` add stores that are not used here.
- Apps hold copies of this file. Edit the one here, then run `task components:sync`.
