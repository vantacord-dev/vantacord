// SPDX-License-Identifier: GPL-3.0-or-later

export const APP_NAME = "Vantacord";
export const APP_SLUG = "vantacord";
export const PACKAGE_SCOPE = "@vantacord";
export const LICENSE = "GPL-3.0-or-later";
export const GITHUB_REPO_URL = "https://github.com/vantacord-dev/vantacord";

/** Must equal the root package.json version; `pnpm validate` enforces this. */
export const VERSION = "0.1.4";

/** Minimum Node.js for development tooling; must match "engines" in the root package.json. */
export const MIN_NODE_VERSION = "22.12.0";

/** Discord desktop release channels Vantacord supports. */
export const RELEASE_CHANNELS = ["stable", "ptb", "canary"] as const;

export const RELEASE_CHANNEL_LABELS = {
    stable: "Stable",
    ptb: "PTB",
    canary: "Canary",
} as const satisfies Record<(typeof RELEASE_CHANNELS)[number], string>;

/** States the injector reports for a detected Discord installation. */
export const INSTALL_STATUSES = [
    "clean",
    "installed",
    "outdated",
    "repair-required",
    "corrupt",
    "unsupported",
] as const;

export const INSTALL_STATUS_LABELS = {
    clean: "Clean",
    installed: "Installed",
    outdated: "Outdated",
    "repair-required": "Repair Required",
    corrupt: "Corrupt",
    unsupported: "Unsupported",
} as const satisfies Record<(typeof INSTALL_STATUSES)[number], string>;

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
