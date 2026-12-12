// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ArchiveError, extractArchive, readArchive, readArchiveText, writeArchive } from "../src/asar";
import { loaderFiles } from "../src/loader";
import { makeDiscordArchive, makeForeignLoader, rawArchive, tempDir } from "./helpers";

let dir: string;
let cleanup: () => Promise<void>;

beforeEach(async () => {
    ({ dir, cleanup } = await tempDir());
});
afterEach(() => cleanup());

describe("readArchive", () => {
    it("recognizes an original Discord archive", async () => {
        const file = join(dir, "app.asar");
        await makeDiscordArchive(file);
        const info = await readArchive(file);
        expect(info.kind).toBe("discord");
        expect(info.files).toContain("data/strings.json");
        expect(info.packageJson?.["main"]).toBe("bundle.js");
    });

    it("recognizes the Vantacord loader", async () => {
        const file = join(dir, "app.asar");
        await writeArchive(
            file,
            loaderFiles({ version: "0.1.0", patcherFile: "/x/patcher.js", loaderLog: "/x/loader.log" }),
        );
        expect((await readArchive(file)).kind).toBe("vantacord-loader");
    });

    it("recognizes another mod's loader and its name", async () => {
        const file = join(dir, "app.asar");
        await makeForeignLoader(
            file,
            'require("C:\\\\Users\\\\me\\\\AppData\\\\Roaming\\\\Vencord\\\\dist\\\\patcher.js")',
        );
        expect((await readArchive(file)).kind).toBe("foreign-loader");
        expect(await readArchiveText(file, "index.js")).toContain("Vencord");
    });

    it("rejects missing, tiny, garbage and truncated files", async () => {
        await expect(readArchive(join(dir, "missing.asar"))).rejects.toThrow(/not found/);
        await writeFile(join(dir, "tiny.asar"), "x");
        await expect(readArchive(join(dir, "tiny.asar"))).rejects.toThrow(/too small/);
        await writeFile(join(dir, "garbage.asar"), Buffer.alloc(4096, 0xff));
        await expect(readArchive(join(dir, "garbage.asar"))).rejects.toThrow(ArchiveError);

        const good = join(dir, "good.asar");
        await makeDiscordArchive(good);
        const bytes = await readFile(good);
        await writeFile(join(dir, "truncated.asar"), bytes.subarray(0, bytes.length - 10));
        await expect(readArchive(join(dir, "truncated.asar"))).rejects.toThrow(/outside the archive data/);
    });

    it("parses a hand-built archive, so the hostile cases below are meaningful", async () => {
        const file = join(dir, "raw.asar");
        await writeFile(file, rawArchive({ files: { "a.txt": { size: 2, offset: "0" } } }, Buffer.from("hi")));
        expect((await readArchive(file)).files).toEqual(["a.txt"]);
    });

    // @electron/asar 4.3+ validates headers too; either layer rejecting is a pass, as long as it is rejected.
    it.each([
        ["path traversal names", { files: { "..": { files: { "evil.js": { size: 0, offset: "0" } } } } }],
        ["separators in names", { files: { "a/../../evil.js": { size: 0, offset: "0" } } }],
        ["ranges past the end", { files: { "a.txt": { size: 999, offset: "0" } } }],
        ["negative offsets", { files: { "a.txt": { size: 1, offset: "-1" } } }],
        ["links leaving the archive", { files: { l: { link: "../../etc/passwd" } } }],
        ["bad sizes", { files: { "a.txt": { size: "1", offset: "0" } } }],
    ])("rejects %s", async (_name, header) => {
        const file = join(dir, "hostile.asar");
        await writeFile(file, rawArchive(header, Buffer.from("hi")));
        await expect(readArchive(file)).rejects.toThrow(ArchiveError);
    });
});

describe("writeArchive / extractArchive", () => {
    it("round-trips files and replaces the target atomically", async () => {
        const file = join(dir, "out.asar");
        await writeArchive(file, { "index.js": "1", "package.json": "{}" });
        await writeArchive(file, { "index.js": "2", "package.json": "{}" });
        expect(await readArchiveText(file, "index.js")).toBe("2");
        const out = join(dir, "extracted");
        await mkdir(out);
        await extractArchive(file, out);
        expect(await readFile(join(out, "index.js"), "utf8")).toBe("2");
        expect(existsSync(join(dir, ".out.asar"))).toBe(false);
    });

    it("refuses unsafe entry names when writing", async () => {
        await expect(writeArchive(join(dir, "x.asar"), { "../x.js": "" })).rejects.toThrow(/Unsafe/);
    });
});
