// SPDX-License-Identifier: GPL-3.0-or-later

// Discord's bundle refers to its translation strings by a short hash of the message key, not by
// the key. `#{intl::KEY}` in a patch's find or match stands for that hash. The hash is xxHash64
// (seed 0) of the key's UTF-8 bytes; its first 36 bits, little-endian, are written as 6 base64
// characters. This is how Discord's open-source discord-intl library (MIT) hashes keys at run time;
// the xxHash64 code here is written from the published algorithm.

const MASK = (1n << 64n) - 1n;
const P1 = 0x9e3779b185ebca87n;
const P2 = 0xc2b2ae3d27d4eb4fn;
const P3 = 0x165667b19e3779f9n;
const P4 = 0x85ebca77c2b2ae63n;
const P5 = 0x27d4eb2f165667c5n;

const rotl = (x: bigint, r: bigint) => ((x << r) | (x >> (64n - r))) & MASK;
const mul = (a: bigint, b: bigint) => (a * b) & MASK;
const round = (acc: bigint, input: bigint) => mul(rotl((acc + mul(input, P2)) & MASK, 31n), P1);
const merge = (acc: bigint, value: bigint) => (mul(acc ^ round(0n, value), P1) + P4) & MASK;

/** xxHash64 of `bytes` with seed 0. */
export function xxhash64(bytes: Uint8Array): bigint {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u64 = (i: number) => view.getBigUint64(i, true);
    const len = bytes.length;
    let i = 0;
    let h: bigint;
    if (len >= 32) {
        let v1 = (P1 + P2) & MASK;
        let v2 = P2;
        let v3 = 0n;
        let v4 = (MASK + 1n - P1) & MASK;
        for (; i + 32 <= len; i += 32) {
            v1 = round(v1, u64(i));
            v2 = round(v2, u64(i + 8));
            v3 = round(v3, u64(i + 16));
            v4 = round(v4, u64(i + 24));
        }
        h = (rotl(v1, 1n) + rotl(v2, 7n) + rotl(v3, 12n) + rotl(v4, 18n)) & MASK;
        h = merge(merge(merge(merge(h, v1), v2), v3), v4);
    } else {
        h = P5;
    }
    h = (h + BigInt(len)) & MASK;
    for (; i + 8 <= len; i += 8) h = (mul(rotl(h ^ round(0n, u64(i)), 27n), P1) + P4) & MASK;
    if (i + 4 <= len) {
        h = (mul(rotl(h ^ mul(BigInt(view.getUint32(i, true)), P1), 23n), P2) + P3) & MASK;
        i += 4;
    }
    for (; i < len; i++) h = mul(rotl(h ^ mul(BigInt(bytes[i] as number), P5), 11n), P1);
    h = mul(h ^ (h >> 33n), P2);
    h = mul(h ^ (h >> 29n), P3);
    return h ^ (h >> 32n);
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The hash Discord's bundle uses for a translation message key. */
export function intlHash(key: string): string {
    const h = xxhash64(new TextEncoder().encode(key));
    const b = Array.from({ length: 5 }, (_, k) => Number((h >> BigInt(8 * k)) & 0xffn));
    const [b0, b1, b2, b3, b4] = b as [number, number, number, number, number];
    return [
        b0 >> 2,
        ((b0 & 3) << 4) | (b1 >> 4),
        ((b1 & 15) << 2) | (b2 >> 6),
        b2 & 63,
        b3 >> 2,
        ((b3 & 3) << 4) | (b4 >> 4),
    ]
        .map(n => BASE64[n])
        .join("");
}

const PLACEHOLDER = /#\{intl::([\w$+/]+)(?:::(raw|hash))?\}/g;

/**
 * Replaces `#{intl::KEY}` with how the bundle reads that message: `.HASH`, or `["HASH"]` when the
 * hash is not a valid identifier. `#{intl::HASH::raw}` uses HASH as already hashed and
 * `#{intl::KEY::hash}` gives the bare hash. In a regex source the result is escaped.
 */
export function expandIntl(text: string, inRegex: boolean): string {
    return text.replace(PLACEHOLDER, (_, key: string, modifier?: string) => {
        const hash = modifier === "raw" ? key : intlHash(key);
        if (modifier === "hash") return inRegex ? hash.replaceAll("+", "\\+") : hash;
        const bracket = /^\d/.test(hash) || /[+/]/.test(hash);
        if (!inRegex) return bracket ? `["${hash}"]` : `.${hash}`;
        return bracket ? `(?:\\["${hash.replaceAll("+", "\\+")}"\\])` : `(?:\\.${hash})`;
    });
}
