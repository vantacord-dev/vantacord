// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Equicord (https://github.com/Equicord/Equicord, src/equicordplugins/normalizeMessageLinks @96c4bc8),
// Copyright (c) 2023 Vendicated and contributors, GPL-3.0-or-later.
// Changes: imports adapted to Vantacord's API.
// FRAGILE: the patch depends on Discord's "Copy Message Link" code.

import { definePlugin } from "../../api";

export default definePlugin({
    name: "NormalizeMessageLinks",
    description: "Strip canary/ptb from message links.",
    authors: ["bb010g"],
    dependencies: [],
    required: false,
    patches: [
        {
            find: "#{intl::COPY_MESSAGE_LINK}",
            replacement: {
                match: /(?<=\/\/\$\{)location\.host/,
                replace: "$self.normalizeHost(location.host)",
            },
        },
    ],
    normalizeHost(host: string): string {
        return host.replace(/(^|\b)(canary\.|ptb\.)(discord.com)$/, "$1$3");
    },
    start() {},
    stop() {},
});
