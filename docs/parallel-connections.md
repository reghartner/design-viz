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

## In the Workbench

- **Connect** from A to B when A→B already has its plain connection adds a second
  connection with an automatic id: "2", then "3", and so on. Connect's placeholder label
  does not count as a label. A pair whose connections all have ids gets its plain
  connection first. A pair whose connection is imported from a provider still refuses
  (imports are phase 4).
- **Label and id.** While a connection's id is the one its label gives (the label reduced to
  letters, digits, `_` and `-`, made unique on the pair with `-2`, `-3`, …, or a number with
  no label), editing the label renames the id. The Inspector's **Connection id** field
  (shown on a tagged connection, or on a pair with more than one connection) sets the id
  yourself; after that a label change keeps it. The field refuses a malformed id, an id the
  pair already uses, and removing the id while the pair has another connection without one.
- **Step references follow** every change: a new id, a renamed node, a re-pointed or a
  deleted connection rewrite step `edge`, `edges`, `failures`, `contracts`, `coinOffsets`
  and `traceScope.skip` for that connection only. Step hop toggles and delivery outcomes
  address `from->to#id`.
- **Re-pointing** a tagged connection to a pair without a plain connection makes it that
  pair's plain connection; to a pair that has one, it keeps its id (or gets an automatic one
  when the id is taken). A plain connection re-pointed onto a pair that already has ids gets
  an automatic id; onto a pair without ids it stays a plain duplicate, as before.
- **Imports:** draw.io and Mermaid flowchart import keep parallel connections: the first is
  plain, later ones get an id by the label rule. Mermaid sequence import still draws one
  connection per pair. Catalog sync adds one connection per pair, because a catalog names a
  relationship only by its two ends.
- **Board Edit mode** and `tools/board-sync.js` name a tagged connection `[from, to, id]` in
  `page.editHistory` (a plain one stays `[from, to]`), and the board's identity for an edge
  includes its id, so a ticket added to one of two parallel connections lands on it.

## Compatibility

A spec with a connection `id` declares the `flow.edge-ids` capability, so an older
viewer shows its usual "requires Flowview" warning.

## Data on connections

Each connection carries its own data, keyed `from->to` or `from->to#id` (#1506):

- **Tickets and live status.** A connection's `tickets` and `missingWork` colour its own line
  and label, open its own ticket popover, and colour its own arrow and Steps line in the
  Sequence and Steps views. A step on `door->cloud#fetch` reads the tagged connection's
  tickets only, and a `ticketFilter` names them.
- **Metrics.** A connection's `telemetry` binding gets its own card, canvas cue, per-step
  verdict and Sequence value. A telemetry provider returns a tagged connection's samples under
  `from->to#id`.
- **Wire contracts.** A connection's JSON `contract` shows on the steps that deliver it. Step
  `contracts` overrides and section contract `wires` name a tagged connection as
  `from->to#id`. Repeated connections on a pair without ids still show no payload, because
  their ownership is ambiguous.
- **Trace spans.** A connection's `trace.spans` are its own; a step on it inherits them, and
  a step's `traceScope.skip` names it `from->to#id`. A step's `traceMatch.nodeId` is checked
  against the connection's receiving node. Validation messages name a tagged connection's
  spans `edges.from->to#id.trace.spans.<name>`.
- **Compare.** The compare view highlights a changed tagged connection's own arrow in the
  Sequence and Steps views.

Trace import keeps one connection per pair of services (Chuck, 2026-12-08): a trace names a
call only by its two services, so two calls between them share one connection.

## Not yet supported (later phases of #1501)

Phases 1 to 3 cover the spec field, validation, the reader, Sequence, Steps, the text view,
the Workbench, board editing and the data on connections. A tagged connection is not yet
handled by shared topology (#1507): Canon exports, `edgeTracking`, `edgeOverrides` and hidden
edges on imports.

Until then, give an imported pair's tickets, metrics and trace spans to its first (untagged)
connection.
