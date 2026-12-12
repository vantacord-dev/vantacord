// SPDX-License-Identifier: GPL-3.0-or-later

// Profile badge API. The BadgeAPI plugin patches Discord's user profile so its badge list starts
// with the badges registered here. Discord's badge renderer shows `iconSrc` when a badge has one.

import { logger } from "../logger";

const log = logger.child("Badges");

export interface ProfileBadge {
    /** Unique id; also used as the React key. */
    id: string;
    /** Tooltip text. */
    description: string;
    /** Image URL. Must be allowed by Discord's Content-Security-Policy (img-src). */
    iconSrc: string;
    /** Opened when the badge is clicked. */
    link?: string;
    /** Whether a user gets the badge. Called for every profile Discord renders. */
    shouldShow(userId: string): boolean;
}

/** The shape Discord's badge list uses, plus iconSrc for ours. FRAGILE. */
export interface DiscordBadge {
    id: string;
    description: string;
    icon: string;
    iconSrc?: string;
    link?: string;
}

const badges = new Set<ProfileBadge>();

/** Registers a badge. Returns a function that removes it. */
export function addProfileBadge(badge: ProfileBadge): () => void {
    badges.add(badge);
    return () => removeProfileBadge(badge);
}

export function removeProfileBadge(badge: ProfileBadge): void {
    badges.delete(badge);
}

/** Called from the patched profile code: the badges to show for this user, in registration order. */
export function badgesFor(userId: string): DiscordBadge[] {
    const out: DiscordBadge[] = [];
    for (const badge of badges) {
        let show = false;
        try {
            show = badge.shouldShow(userId);
        } catch (error) {
            log.error(`Badge ${badge.id} failed to decide`, error);
        }
        if (!show) continue;
        out.push({
            id: `vantacord-${badge.id}`,
            description: badge.description,
            // Discord builds a CDN URL from `icon`; ours carry a full URL in iconSrc instead.
            icon: "",
            iconSrc: badge.iconSrc,
            ...(badge.link ? { link: badge.link } : {}),
        });
    }
    return out;
}
