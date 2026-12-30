// SPDX-License-Identifier: GPL-3.0-or-later

// Ambient declarations for the copied Vencord code: stylesheet imports (turned into code by the
// build), and the few names it takes from type-only packages Vantacord does not install. Discord
// ships its own moment, lodash and ts-pattern; Vencord's common modules find them at run time.

declare module "*.css" {}
// Bundled file contents (scripts/build.ts, assetImportsPlugin).
declare module "*?raw" {
    const text: string;
    export default text;
}
declare module "*?binary" {
    const bytes: Uint8Array;
    export default bytes;
}
declare module "*?dataurl" {
    const url: string;
    export default url;
}
declare module "*.css?managed" {
    const name: string;
    export default name;
}

declare module "type-fest" {
    export type Promisable<T> = T | PromiseLike<T>;
    export type LiteralUnion<Literal extends Base, Base> = Literal | (Base & Record<never, never>);
    export type Except<T, K extends keyof T> = Omit<T, K>;
    export type PartialDeep<T, _Options = unknown> = T extends object ? { [K in keyof T]?: PartialDeep<T[K]> } : T;
    export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
}

declare module "moment" {
    namespace moment {
        interface Moment {
            [key: string]: any;
        }
    }
    const moment: any;
    export = moment;
}

declare module "lodash" {
    const lodash: Record<string, any>;
    export = lodash;
}

declare module "ts-pattern" {
    interface Matcher {
        returnType<T>(): Matcher;
        with(...args: any[]): Matcher;
        when(...args: any[]): Matcher;
        otherwise(...args: any[]): any;
        exhaustive(): any;
        run(): any;
    }
    export const match: (value: any) => Matcher;
    export const P: Record<string, any>;
}

// gifenc (MIT) ships no types; these cover what the ported plugins call.
declare module "gifenc" {
    export type Palette = number[][];
    export interface GIFEncoderInstance {
        writeFrame(index: Uint8Array, width: number, height: number, options?: Record<string, any>): void;
        finish(): void;
        bytes(): Uint8Array;
        bytesView(): Uint8Array;
        reset(): void;
    }
    export function GIFEncoder(options?: Record<string, any>): GIFEncoderInstance;
    export function quantize(
        rgba: Uint8Array | Uint8ClampedArray,
        maxColors: number,
        options?: Record<string, any>,
    ): Palette;
    export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: Palette, format?: string): Uint8Array;
    export function nearestColorIndex(palette: Palette, pixel: number[]): number;
}
