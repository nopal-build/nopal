# Architecture Decision Records

This directory holds Nopal's ADRs: short, permanent records of decisions
that look like tuning parameters or inefficiencies to a future reader —
human or AI agent — but are actually brakes on a real feedback loop.
Removing one is silent: nothing errors, the system just slowly stops doing
the thing it was built to do.

They're public and versioned with the rest of the repo on purpose. Hiding
the reasoning from contributors (human or agent) would recreate the exact
blind spot these records exist to close — someone making an "obviously
fine" cleanup because they can't see why it isn't. Code that depends on one
of these decisions points at it directly, without restating the reasoning
inline:

```rust
// brake, not a default — see ADR-002
```

## Format

Each ADR is short and follows the same five parts:

- **Status** — Proposed / Accepted / Superseded (with a pointer to the one
  that replaced it).
- **Context** — the pressure that produced the decision.
- **Decision** — what was decided, stated as a rule, not a suggestion.
- **Why it looks removable** — the reasonable-sounding argument for undoing
  it. This is the part aimed squarely at a future refactor, human or agent.
- **How you'd know** — what the slow, silent failure looks like in
  practice, since nothing errors.
- **Test** — a concrete, checkable assertion that the decision still holds.

New ADRs are numbered `NNNN-slug.md`, sequential, never renumbered.
Superseding a decision means writing a new ADR and marking the old one's
status `Superseded by ADR-0NN`, not editing or deleting it — the record is
append-only, same as the graph it protects.

## Index

| ADR | Decision |
| --- | --- |
| [0001](0001-nodes-are-permanent-and-verbatim.md) | Nodes are permanent and verbatim. Every view is disposable. |
| [0002](0002-three-link-cap-per-node.md) | A node may link to at most three others. |
| [0003](0003-rank-by-distinct-authors.md) | Rank by distinct people before raw link count. |
| [0004](0004-quiet-threads-stay-in-candidate-list.md) | Quiet threads stay in the link-candidate list. |
| [0005](0005-citations-and-counts-are-computed.md) | Citations and counts are computed. The model never writes them. |
| [0006](0006-view-stage-reads-node-text.md) | The view stage reads node text, not only glosses. |
| [0007](0007-blocking-names-a-consequence.md) | `Blocking` names a consequence. It is never a rating. |
| [0008](0008-structure-order-serves-downstream-stages.md) | The structure file's order serves the next stages, not a human reader. |
| [0009](0009-silence-drops-project-not-personal.md) | Silence drops a project thread. Only speech closes a personal claim. |
| [0010](0010-no-stage-reads-only-another-stages-output.md) | No stage may read only another stage's output. |
| [0011](0011-budget-bounds-lateness-never-what-is-kept.md) | A budget bounds how late the derived layer runs, never what is kept. |
| [0012](0012-highlight-means-a-person-wrote-this.md) | `==` means a person wrote this. Code decides it, not the model. |
| [0013](0013-turn-limit-never-the-content-limit.md) | The runaway-loop guard must never be the content limit. |
| [0014](0014-status-lives-on-the-weight-line.md) | The three judged fields live on the `Weight:` line. The line is never optional. |
| [0015](0015-a-node-must-name-its-author.md) | A node names its author. Counting people keys on the id, never the name. |
| [0016](0016-a-measurement-without-a-reader-is-a-bug.md) | A measurement without a named reader is a bug. |
| [0017](0017-a-skill-is-written-for-the-model-that-reads-it.md) | A skill is written for the model that reads it. |
| [0018](0018-the-janitor-reports-a-person-decides.md) | The Janitor reports. A person decides. |
| [0019](0019-a-folder-is-a-projection-a-file-never-moves.md) | A folder is a projection. A file never moves. |
| [0020](0020-nothing-reaches-a-budget-unconfirmed.md) | Nothing reaches a budget unconfirmed. |
| [0021](0021-the-web-server-never-processes-media.md) | The web server never processes media. |
| [0022](0022-a-seat-is-not-a-permission.md) | A seat is not a permission. (Superseded by 0023.) |
| [0023](0023-a-client-is-not-in-the-cache.md) | A role on the project is the only answer, and a Client is not in the cache. |
| [0024](0024-a-features-list-decides-what-a-group-reaches.md) | A features list decides what each group reaches, and the server reads it. |
| [0025](0025-observers-suggest-guides-decide-websites-are-not-projects.md) | Observers suggest and Guides decide; a website is not a GraphLog project. |
| [0026](0026-the-maker-is-the-one-place-for-projects-and-people.md) | The Maker is the one place a project starts and its people are run. |
| [0027](0027-seeded-history-is-its-own-kind-of-entry.md) | Seeded history is its own kind of entry, built by the same stages. |
| [0028](0028-a-budget-line-is-a-history-of-estimates.md) | A budget line is a history of estimates, and it is the guides'. |
| [0029](0029-a-seed-packet-is-rows-and-sowing-asks-before-it-names.md) | A seed packet is rows, not a folder, and sowing asks before it names anyone. |
| [0030](0030-the-graph-is-nightly-the-page-is-printed.md) | The graph is nightly; the Efforts page is printed. |
| [0031](0031-a-photo-is-its-own-node-and-never-re-reads-its-day.md) | A photo is its own node, linked to the words it belongs to, and never re-reads its day. |
| [0032](0032-dictated-words-land-where-typing-would.md) | Dictated words land where typing would. The button draws nothing but itself. |
| [0033](0033-the-budget-is-one-sheet-everyone-reads-and-guides-write.md) | The budget is one sheet everyone on the project reads, and guides write. Amends 0028. |
| [0034](0034-paid-is-what-the-payments-come-to-and-a-line-is-closed-out.md) | Paid is what the payments come to, and a line is closed out. Amends 0033. |
| [0035](0035-a-cost-goes-on-a-line-phases-and-closing-out-under.md) | A cost goes only on a line; every line has a phase; closing out asks about what is unpaid. Amends 0033 and 0034. |
| [0036](0036-the-standard-list-divides-and-tpt-is-worked-out.md) | The standard list divides its combined lines (13 groups, 48 lines); TPT is worked out from the lines through the GC at a rate a guide types. Amends 0033 and 0034. |

0001 to 0017, 0019 and 0020 are GraphLog decisions (`graphlog` skill);
0018 and 0021 to 0036 cover the whole repo. This directory isn't GraphLog-specific and future ADRs from
other parts of Nopal belong here too, continuing the same numbering.
