// SPDX-License-Identifier: GPL-3.0-or-later

// Ambient declarations for the copied Vencord code: stylesheet imports (turned into code by the
// build), and the few names it takes from type-only packages Vantacord does not install. Discord
// ships its own moment, lodash and ts-pattern; Vencord's common modules find them at run time.

declare module "*.css" {}
declare module "*.css?managed" {
    const name: string;
    export default name;
}

declare module "type-fest" {
    export type Promisable<T> = T | PromiseLike<T>;
    export type LiteralUnion<Literal extends Base, Base> = Literal | (Base & Record<never, never>);
    export type Except<T, K extends keyof T> = Omit<T, K>;
    export type PartialDeep<T> = T extends object ? { [K in keyof T]?: PartialDeep<T[K]> } : T;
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
