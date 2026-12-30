---
title: Log Command
editLink: true
---
# Log Command

The `qelos log` command prints platform event logs (the same events shown in the admin panel's Events page) directly in your terminal. You can filter them, tail them live, or fetch a single log with its full metadata.

## Usage

```bash
qelos log [id] [options]
```

| Option | Alias | Default | Description |
|---|---|---|---|
| `--kind <kind>` | | | Only logs of this kind |
| `--source <source>` | | | Only logs from this source |
| `--event-name <name>` | | | Only logs with this event name |
| `--time <duration>` | `-t` | `30m` | How far back to look. A bare number is minutes; units: `s`, `m`, `h`, `d` (e.g. `45s`, `2h`, `1d`) |
| `--follow` | `-f` | `false` | Keep running and print new logs as they arrive |
| `--metadata [paths]` | `-m` | | Print each log's metadata: all of it, or only the given paths |
| `--compact` | | `false` | Print metadata on one line instead of indented |
| `--json` | | `false` | Print each log as a single JSON line |

## List logs

```bash
qelos log --kind ai --source openai --event-name completion --time 2h
```

Logs are printed oldest first, one per line:

```
64f1c2b8e4b0a1a2b3c4d5e6 2026-10-07T10:15:02.114Z [ai] openai completion - Chat completion finished
```

The first column is the log ID. Lines show a short summary only; the full `metadata` is not printed in the list. Use `--json` to get the complete item per line, or fetch a single log by ID (below).

## Metadata

`-m` alone prints all of each log's metadata under its line:

```bash
qelos log --kind proxy -m
```

Add `--compact` to keep each log on one line, metadata included:

```bash
qelos log -f -m --compact
```

Give paths to print only those, on the same line. Separate them with commas or repeat the option, and use dots to reach inside objects and lists:

```bash
qelos log -f -m status,error.code -m items.0.id
```

```
64f1c2b8e4b0a1a2b3c4d5e6 2026-10-07T10:15:02.114Z [proxy] my-endpoint proxy_failure status=502 error.code=no_machine
```

`user` and `workspace` also print the log's own user and workspace, which are stored next to the metadata. A path a log does not have is left out. With `--json`, `metadata` holds only the paths asked for. Because `-m` takes a value, put a log id before it: `qelos log <id> -m status`.

Metadata may hold personal data or secrets, so mind where you paste the output.

## Follow logs

```bash
qelos log --kind ai -f
```

The initial window (`--time`) is printed first. New logs then arrive from the [events stream](/api/events-stream) as they are saved, and the command reconnects and resumes by itself. Nothing is printed twice. Press `Ctrl+C` to stop.

A server can have the stream turned off. Without it, the command says so and checks for new logs every **5 seconds** instead.

## Get a single log

```bash
qelos log 64f1c2b8e4b0a1a2b3c4d5e6
```

Prints the whole log item as formatted JSON, including its full `metadata`.

## Authentication

Like every other command, `qelos log` authenticates using your stored credentials, `QELOS_API_TOKEN`/`QELOS_USERNAME`+`QELOS_PASSWORD` environment variables, or a `--global` environment. See the [CLI Introduction](/cli/) for the full authentication precedence.

## Related

- [Global Environments](/cli/global) — run this command against a registered project from any directory
