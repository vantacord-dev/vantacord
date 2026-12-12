// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord does not use Vencord's webpack patcher (it has its own); these symbols, from Vencord's
// src/webpack/patchWebpack.ts (GPL-3.0-or-later), are kept because webpack/types.ts refers to them.

export const SYM_ORIGINAL_MODULE_FACTORIES = Symbol("WebpackPatcher.originalModuleFactories");
export const SYM_IS_PROXIED_FACTORY = Symbol("WebpackPatcher.isProxiedFactory");
export const SYM_ORIGINAL_FACTORY = Symbol("WebpackPatcher.originalFactory");
export const SYM_PATCHED_SOURCE = Symbol("WebpackPatcher.patchedSource");
export const SYM_PATCHED_BY = Symbol("WebpackPatcher.patchedBy");
