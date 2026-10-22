// Bounds on what clients send over the collab WebSocket and on how big a
// shared document may grow. The server refuses past them (server/collab.ts)
// by closing the socket with one of the codes below; the client then drops
// its copy of the document and loads the server's again
// (src/collab/refusal.ts), so the refused change is not sent once more on
// reconnect.

// One message from a client. A Yjs update takes about 1 KB per element (a
// block or line carries its whole style), measured: a Mermaid diagram of
// 1,000 blocks and 1,000 links put on a page is 2 MB, a paste (≤ 500
// elements) at most 0.5 MB, an agent answer (≤ 300 edits) about 0.3 MB. So
// this is a diagram of some 16,000 elements put on a page at once — more than
// a draw.io import of thousands of shapes — and a sixth of the WebSocket
// library's default (100 MB).
export const MAX_COLLAB_MESSAGE_BYTES = 16 * 1024 * 1024;

// A document as stored (its encoded Yjs state). No change may grow it past
// this; deletions always go through, so a page that is full can be cleaned
// up. The same bound as a page in a project file (MAX_PAGE_FILE_BYTES).
export const MAX_DOCUMENT_BYTES = 32 * 1024 * 1024;

// Stored documents above this are logged as a warning.
export const DOCUMENT_WARN_BYTES = 16 * 1024 * 1024;

// The close codes of a refusal.
export const UPDATE_TOO_LARGE = { code: 4413, reason: "update too large" } as const;
export const DOCUMENT_TOO_LARGE = { code: 4507, reason: "document too large" } as const;
// What the WebSocket server closes with when a frame is over its maxPayload
// (set a little above MAX_COLLAB_MESSAGE_BYTES).
export const MESSAGE_TOO_BIG = 1009;
