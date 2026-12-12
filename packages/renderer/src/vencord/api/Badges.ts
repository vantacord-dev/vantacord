// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's version of Vencord's @api/Badges. Image badges map onto Vantacord's badge API;
// component badges (Vencord renders React components as badges) are not supported yet and are
// skipped with a warning.

import type { ComponentType, HTMLProps, MouseEvent } from "react";

import * as core from "../../core/badges";
import { logger } from "../../core/logger";

const log = logger.child("VencordBadges");

export const enum BadgePosition {
    START,
    END,
}

export interface BadgeUserArgs {
    userId: string;
    guildId: string;
}

export interface ProfileBadge {
    id?: string;
    description?: string;
    component?: ComponentType<ProfileBadge & BadgeUserArgs>;
    iconSrc?: string;
    link?: string;
    onClick?(event: MouseEvent, props: ProfileBadge & BadgeUserArgs): void;
    onContextMenu?(event: MouseEvent, props: ProfileBadge & BadgeUserArgs): void;
    shouldShow?(userInfo: BadgeUserArgs): boolean;
    props?: HTMLProps<HTMLImageElement>;
    position?: BadgePosition;
    key?: string;
    getBadges?(userInfo: BadgeUserArgs): ProfileBadge[];
}

const added = new Map<ProfileBadge, () => void>();

export function addProfileBadge(badge: ProfileBadge): void {
    if (!badge.iconSrc || badge.getBadges) {
        log.warn(`Badge ${badge.key ?? badge.id ?? "(unnamed)"} is a component or dynamic badge; not supported yet`);
        return;
    }
    added.set(
        badge,
        core.addProfileBadge({
            id: badge.id ?? badge.key ?? badge.iconSrc,
            description: badge.description ?? "",
            iconSrc: badge.iconSrc,
            ...(badge.link ? { link: badge.link } : {}),
            shouldShow: userId => badge.shouldShow?.({ userId, guildId: "" }) ?? true,
        }),
    );
}

export function removeProfileBadge(badge: ProfileBadge): void {
    added.get(badge)?.();
    added.delete(badge);
}
