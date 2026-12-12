// SPDX-License-Identifier: GPL-3.0-or-later

import type { WebpackRequire } from "../src/core/webpack";

type Factory = (module: { exports: unknown }, exports: unknown, require: WebpackRequire) => void;

/**
 * A minimal webpack runtime in the shape Discord's has: `m` is assigned first (which the hook on
 * Function.prototype catches), then `c`, the chunk file names `u`, then the public path `p`.
 */
export function makeRuntime(
    modules: Record<string, Factory>,
    publicPath = "/assets/",
    chunkName: (id: unknown) => unknown = id => `${String(id)}.js`,
): WebpackRequire {
    const cache: Record<string, { exports: unknown }> = {};
    const require = function (id: PropertyKey) {
        const key = String(id);
        const cached = cache[key];
        if (cached) return cached.exports;
        const module = { exports: {} as unknown };
        cache[key] = module;
        const factory = require.m[key] as unknown as Factory;
        factory.call(module.exports, module, module.exports, require);
        return module.exports;
    } as WebpackRequire;
    require.m = modules as unknown as WebpackRequire["m"];
    require.c = cache;
    require.u = chunkName;
    require.p = publicPath;
    return require;
}

export function must<T>(value: T | null | undefined): T {
    if (value == null) throw new Error("Expected a value");
    return value;
}
