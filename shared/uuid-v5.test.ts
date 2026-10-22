import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { seededRandom } from "./testing.ts";
import { DNS_NAMESPACE, sha1, uuidV5 } from "./uuid-v5.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const text = (value: string) => new TextEncoder().encode(value);

describe("sha1", () => {
  it("gives the FIPS 180 test digests", () => {
    expect(hex(sha1(text("")))).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    expect(hex(sha1(text("abc")))).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(hex(sha1(text("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")))).toBe(
      "84983e441c3bd26ebaae4aa1f95129e5e54670f1",
    );
  });

  // Every length round the block edges (55/56/64 bytes pad differently).
  it("matches node:crypto on messages of every length up to three blocks", () => {
    for (let length = 0; length <= 200; length++) {
      const bytes = randomBytes(length);
      expect(hex(sha1(bytes)), `length ${length}`).toBe(
        createHash("sha1").update(bytes).digest("hex"),
      );
    }
  });
});

describe("uuidV5", () => {
  it("gives the RFC's example", () => {
    expect(uuidV5("www.example.com", DNS_NAMESPACE)).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("is a version 5, RFC variant UUID, the same for the same name and namespace", () => {
    const next = seededRandom(5);
    for (let i = 0; i < 50; i++) {
      const name = `node-${Math.floor(next() * 1e9)}/легенда`;
      const id = uuidV5(name, DNS_NAMESPACE);
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(uuidV5(name, DNS_NAMESPACE)).toBe(id);
    }
    expect(uuidV5("a", DNS_NAMESPACE)).not.toBe(uuidV5("b", DNS_NAMESPACE));
    expect(uuidV5("a", DNS_NAMESPACE)).not.toBe(uuidV5("a", uuidV5("other", DNS_NAMESPACE)));
  });

  it("refuses a namespace that is not a UUID", () => {
    expect(() => uuidV5("a", "not-a-uuid")).toThrow("not a UUID");
  });
});
