// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord in place of Nightcord's api/OAuth2 and api/PluginSync, which signed you in to
// Nightcord's server through Discord OAuth and uploaded your custom profile there for other Nightcord users to see.
// Here nothing is signed in or sent: the profile stays visible only to you.

/** Nightcord's core settings for sharing your profile and seeing other users' shared profiles; always off here. */
export const syncFlags = { syncOwnCustomProfile: false, seeAllCustomProfile: false };

/** No Nightcord account: sharing stays off. */
export const getStoredToken = async (): Promise<string | null> => null;

export const getPublicPluginConfig = async (..._args: unknown[]): Promise<any> => null;
export const saveOwnPluginConfig = async (..._args: unknown[]): Promise<void> => {};
