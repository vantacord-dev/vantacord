// SPDX-License-Identifier: GPL-3.0-or-later

// The shared package runs in Electron main, preload, renderer and the browser, so it
// compiles without DOM or Node typings. `console` is the one host global it relies on.
declare const console: {
    debug(...data: unknown[]): void;
    info(...data: unknown[]): void;
    warn(...data: unknown[]): void;
    error(...data: unknown[]): void;
};
