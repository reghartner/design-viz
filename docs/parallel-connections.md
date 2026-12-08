# Parallel connections

One pair of nodes can carry more than one connection in the same direction, each
with its own label and its own steps. For example, a doorbell publishes an event
to the cloud in one step and fetches its config from the cloud in another:

```json
"edges": [
  {"from": "door", "to": "cloud", "label": "publish event"},
  {"from": "door", "to": "cloud", "id": "fetch", "label": "fetch config"}
],
"steps": [
  {"id": "publish", "edge": "door->cloud", "text": "The doorbell publishes the press."},
  {"id": "fetch", "edge": "door->cloud#fetch", "text": "It fetches its new config."}
]
```

## Rules

- **The first connection keeps its name.** The first connection on a pair has no
  `id` and is `from->to` everywhere, as before.
- **Later connections are tagged.** A second or later connection on the same pair
  carries an `id`: letters, digits, `_` or `-`, unique among the connections with
  the same `from` and `to`. It is referenced as `from->to#id`, for example
  `door->cloud#fetch`.
- **A plain `from->to`** names the pair's connection without an id.
- Every step field that names a connection accepts `from->to#id`: `edge`, `edges`,
  `failures`, `coinOffsets`, `contracts` and `packets[].edge`.

## Validation

On a pair where at least one connection has an `id`, these are errors:

- two connections without an id (`a second "door->cloud" connection without an id`);
- two connections with the same id (`duplicate id "fetch" on door->cloud`);
- a reference to an id the pair does not have (`"door->cloud#nope" names no connection`).

A malformed `id` is an error on any connection. A plain `from->to` reference to a
pair whose connections all have ids matches no connection and warns, like any
other unknown connection.

Pairs where no connection has an id behave exactly as before: a repeated
`from->to` still gets the "duplicate edge" warning, and the engine still keys both
declarations by `from->to`.

## In the reader

Each connection is drawn, lit, animated and labelled on its own path, and its step
circles sit on that path. The engine already spreads connections that share a
node, so the two arrows run side by side. The Sequence view draws each step's
connection as its own arrow with its own label, and the Steps view and "Copy as
text" name that label. The [text view](text-view.md) names a tagged connection
`from->to#id`; the `#2`, `#3` ordinals stay for repeated connections on pairs
without ids.

## Compatibility

A spec with a connection `id` declares the `flow.edge-ids` capability, so an older
viewer shows its usual "requires Flowview" warning.

## Not yet supported (later phases of #1501)

Phase 1 covers the spec field, validation, the reader, Sequence, Steps and the text
view. A tagged connection is not yet handled by:

- the Workbench: Connect, the Inspector, step hop toggles, delete and tracking
  writes, board-edit operations and conflict replay;
- data on connections: wire contract previews, ticket tracking and live status,
  per-step metrics, trace spans, the compare view highlight and board-sync;
- shared topology: Canon exports, `edgeTracking`, `edgeOverrides` and hidden
  edges on imports.

Until then, keep tickets, metrics, trace spans and wire contracts on a pair's
first (untagged) connection.
