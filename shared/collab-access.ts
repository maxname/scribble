// How the collab server turns a client away (server/collab.ts): it closes
// the socket with one of these codes, or answers its authentication with the
// reason. The client tells them apart (src/collab/access-retry.ts).

// The access is gone or changed (removed, another role, the document
// deleted): the client reconnects and is authorized as it is now — or
// refused («unauthorized»).
export const ACCESS_CHANGED = { code: 4403, reason: "access changed" } as const;

// The access could not be confirmed: the database does not answer. Not a
// refusal: the client authenticates again, later each time, until the
// database answers.
export const ACCESS_UNVERIFIED = { code: 4503, reason: "access not verified" } as const;

// Hocuspocus' own code for authentication problems. Like any close, it makes
// the provider reconnect, and the reconnect authenticates with the current
// (renewed) token.
export const TOKEN_EXPIRED = { code: 4401, reason: "token expired" } as const;
