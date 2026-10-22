// Bounds on what clients send over the collab WebSocket and on how big a
// shared document may grow. The server refuses past them (server/collab.ts)
// by closing the socket with one of the codes below; the client then drops
// its copy of the document and loads the server's again
// (src/collab/refusal.ts), so the refused change is not sent once more on
// reconnect. A change whose size cannot be checked for now
// (BUDGET_UNAVAILABLE) is not refused: the client keeps it and sends it
// again later.

// One message from a client. A Yjs update takes about 1 KB per element (a
// block or line carries its whole style), measured: a Mermaid diagram of
// 1,000 blocks and 1,000 links put on a page is 2 MB, a paste (≤ 500
// elements) at most 0.5 MB, an agent answer (≤ 300 edits) about 0.3 MB. So
// this is a diagram of some 16,000 elements put on a page at once — more than
// a draw.io import of thousands of shapes — and a sixth of the WebSocket
// library's default (100 MB).
export const MAX_COLLAB_MESSAGE_BYTES = 16 * 1024 * 1024;

// A document as stored (its encoded Yjs state). No change may grow it past
// this — on any replica, nor all replicas' changes together once merged
// (MAX_UNSHARED_GROWTH_BYTES) —, counted by what applying it may add
// (server/update-growth.ts: deletions that split runs grow a document too);
// a deletion that frees more than it adds always goes through, so a page
// that is full can be cleaned up. A change that also adds something has
// what it adds counted against the replicas' shared total whatever it frees
// (others may free the same; what is freed counts once stored), so on a full
// page it goes through once deletions made room. The same bound as a page
// in a project file (MAX_PAGE_FILE_BYTES).
export const MAX_DOCUMENT_BYTES = 32 * 1024 * 1024;

// Changes a document holds without having applied them: Yjs keeps an update
// whose causal dependencies it does not have yet aside (pending) until they
// come. They count towards MAX_DOCUMENT_BYTES and, on their own, may not pass
// this. A client sends its changes in order, so on the server something only
// waits when a change overtakes the one it builds on in a race (a reconnect
// after a server lost its last changes) — one change, at most a couple of MB
// as measured above. More is a client sending changes that will never apply:
// the server drops what waits and closes that connection (DOCUMENT_TOO_LARGE).
// What waits is also merged anew with every change that joins it, so this
// keeps that work small too.
export const MAX_PENDING_BYTES = 4 * 1024 * 1024;

// The document limit holds for the document as the server's replicas merge
// it: each growing change is reserved first in a total they share in Redis
// (server/collab-budget.ts). While Redis is unavailable a replica can only
// check its own copy; it then accepts at most this much growth per document
// (refusing more for now: BUDGET_UNAVAILABLE) until Redis answers again and
// it hands that over — kept by
// the document's name, so unloading and loading the page again does not
// renew it, and a replica that has not reached Redis since it started
// accepts none (a restart does not renew it either). So with N replicas a
// document can end up at most (N − 1) × this over the limit once their
// copies merge after an outage.
export const MAX_UNSHARED_GROWTH_BYTES = 4 * 1024 * 1024;

// Stored documents above this are logged as a warning.
export const DOCUMENT_WARN_BYTES = 16 * 1024 * 1024;

// The close codes of a refusal.
export const UPDATE_TOO_LARGE = { code: 4413, reason: "update too large" } as const;
export const DOCUMENT_TOO_LARGE = { code: 4507, reason: "document too large" } as const;
// Not a refusal: a growing change the server cannot check against the limit
// now — Redis, where the replicas share the document's total, does not
// answer, and this replica may accept no more growth without it
// (MAX_UNSHARED_GROWTH_BYTES). It may well fit, so the client keeps its copy
// with the change and connects again, later each time
// (src/collab/budget-retry.ts): its sync sends the change once more, taken
// once Redis answers. Deletions that free what they add are never refused.
export const BUDGET_UNAVAILABLE = { code: 4504, reason: "size budget unavailable" } as const;
// What the WebSocket server closes with when a frame is over its maxPayload
// (set a little above MAX_COLLAB_MESSAGE_BYTES).
export const MESSAGE_TOO_BIG = 1009;
