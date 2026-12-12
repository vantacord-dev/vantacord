// SPDX-License-Identifier: GPL-3.0-or-later

import type { ReactNode } from "react";

import type { InstallStatus } from "@vantacord/shared";
import { INSTALL_STATUS_LABELS } from "@vantacord/shared";

import type { Compatibility } from "../types";

const STATUS_TONE: Record<InstallStatus, string> = {
    clean: "neutral",
    installed: "ok",
    outdated: "info",
    "repair-required": "warn",
    corrupt: "bad",
    unsupported: "bad",
};

export function StatusBadge({ status }: { status: InstallStatus }) {
    return <span className={`badge ${STATUS_TONE[status]}`}>{INSTALL_STATUS_LABELS[status]}</span>;
}

const COMPAT: Record<Compatibility, [string, string]> = {
    compatible: ["ok", "Compatible"],
    unknown: ["neutral", "Compatibility unknown"],
    incompatible: ["bad", "Incompatible"],
};

export function CompatBadge({ value }: { value: Compatibility }) {
    const [tone, label] = COMPAT[value];
    return <span className={`badge ${tone}`}>{label}</span>;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "bad" | "ok"; children: ReactNode }) {
    return (
        <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : "status"}>
            {children}
        </div>
    );
}

export function Page({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
    return (
        <>
            <h1>{title}</h1>
            <p className="subtitle">{subtitle}</p>
            {children}
        </>
    );
}

export function Empty({ children }: { children: ReactNode }) {
    return <div className="empty">{children}</div>;
}
