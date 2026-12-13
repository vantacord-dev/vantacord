// SPDX-License-Identifier: GPL-3.0-or-later

// Bundled file contents (scripts/build.ts, assetImportsPlugin). A script file: wildcard modules cannot be declared in a module.
declare module "*?raw" {
    const text: string;
    export default text;
}
