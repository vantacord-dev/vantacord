// SPDX-License-Identifier: GPL-3.0-or-later

// Stands in for Vencord's @debug/Tracer (a performance tracer in Vencord's development builds).

export function traceFunction<F extends (...args: any[]) => any>(_name: string, fn: F, _mapper?: unknown): F {
    return fn;
}
