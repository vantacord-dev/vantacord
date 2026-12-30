// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Sqaaakoi/vc-junkCleanup (https://github.com/Sqaaakoi/vc-junkCleanup) patches.ts at 2a3b173
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
// Vantacord: finds and matches updated for Discord build 700817; the merch link, social links and voice gradient
// settings are gone because Discord removed those things.
import { Patch } from "@utils/types";

type StockPatch = Omit<Patch, "plugin">;

interface ConfigurablePatchDefinition {
    /** Description of your patch, shown as the settings description */
    description: string;
    /** Default enable state of the patch. Defaults to true */
    default?: boolean;
    /** Patch or patches. Same as any patch defined within the `patches` array of a plugin definition */
    patches: StockPatch | StockPatch[];
}

// Record key is the setting name for the patch
const Patches: Record<string, ConfigurablePatchDefinition> = {
    removeChatboxGiftButton: {
        description: "Remove the nitro gifting button in the chatbox",
        patches: {
            find: '"sticker")',
            replacement: {
                match: /\i\.gifts\?\.button!=null/,
                replace: "!1"
            }
        }
    },
    removeChatboxGifsButton: {
        description: "Remove the GIFs button in the chatbox",
        patches: {
            find: '"sticker")',
            replacement: {
                match: /\i\.gifs\?\.button!=null/,
                replace: "!1"
            }
        },
        default: false
    },
    removeChatboxStickerButton: {
        description: "Remove the sticker button in the chatbox",
        patches: {
            find: '"sticker")',
            replacement: {
                match: /\i\.stickers\?\.button!=null/,
                replace: "!1"
            }
        },
        default: false
    },

    nitroAndShopPages: {
        description: "Hide the Nitro and Shop pages in DMs",
        patches: [
            {
                find: "hasLibraryApplication()&&",
                replacement: [
                    {
                        match: /\i\.\i\.APPLICATION_STORE,/,
                        replace: "null,"
                    },
                    {
                        match: /\i\.\i\.COLLECTIBLES_SHOP,/,
                        replace: "null,"
                    }
                ]
            },
            {
                find: "#{intl::PRIVATE_CHANNELS_A11Y_LABEL}",
                replacement: [
                    {
                        match: /\i(?=\?\(0,\i\.jsxs\)\("div",\{children:.{0,400}?\},"nitro-tab-group"\):null,)/,
                        replace: "!1"
                    },
                    {
                        match: /\(0,\i\.\i\)\(.{0,250}?\},"discord-shop"\),/,
                        replace: ""
                    },
                ]
            }
        ]
    },

    profileEditorShopUpsell: {
        description: "Hide the collectibles upsell banner in the Profiles settings",
        patches: {
            find: "COLLECTIBLES_PROFILE_SETTINGS_UPSELL,",
            replacement: {
                match: /COLLECTIBLES_PROFILE_SETTINGS_UPSELL\)\)\},\[\i,\i\]\),(?=\(0,\i\.jsxs\)\("div")/,
                replace: "$&null&&"
            }
        }
    },

    updateReadyButton: {
        description: "Hide the Update Ready! button",
        patches: {
            find: '"UPDATE_DOWNLOADED"===this.props.mode',
            replacement: {
                match: /(?<=render\(\)\{)(?=let \i="UPDATE_AVAILABLE"===this\.props\.mode)/,
                replace: "return null;"
            }
        },
        default: false
    },

    familyCenterInSettings: {
        description: "Hide the Family Center page in settings. Does not hide the tab in DMs",
        patches: [
            {
                find: ".ACCOUNT_FAMILY_CENTER_CATEGORY,{",
                replacement: {
                    match: /\.ACCOUNT_FAMILY_CENTER_CATEGORY,\{/,
                    replace: "$&usePredicate:()=>!1,"
                }
            }
        ]
    },
    paymentSettings: {
        description: "Hide the Payment Settings section. May cause side effects.",
        patches: [
            {
                find: ".BILLING_SECTION,{",
                replacement: {
                    match: /\.BILLING_SECTION,\{/,
                    replace: "$&usePredicate:()=>!1,"
                }
            }
        ],
        default: false
    },

    downloadApps: {
        description: "Hide the Download Apps button in the sidebar",
        patches: {
            find: "app-download-button",
            replacement: {
                match: /(function\s\i\(\){)(?=.{0,100}?id:"app-download-button")/,
                replace: "$1return null;"
            }
        }
    },

    contentInventory: {
        description: "Hide the Activity Feed in the members list",
        patches: {
            find: ".MEMBERLIST_CONTENT_FEED_TOGGLED,",
            replacement: {
                match: /\(0,\i\.\i\)\(\i\)\?\?!1(?=\)&&\i\?\.isForumChannel\(\)===!1)/,
                replace: "!1"
            }
        },
        default: false
    },

    activeNow: {
        description: "Hide the Active Now sidebar in the Friends page",
        patches: {
            find: /;return \i=\i===\i\.\i\.ADD_FRIEND\?/,
            replacement: {
                match: /(\i)=\(0,\i\.jsx\)\("div",\{className:\i\.\i,children:\(0,\i\.jsx\)\(\i,\{\}\)\}\)(?=;return \i=\i===\i\.\i\.ADD_FRIEND\?)/,
                replace: "$1=null"
            }
        },
        default: false
    },

    transferToConsole: {
        description: "Hide the transfer to console button",
        patches: {
            find: '"Console Transfer Item"',
            replacement: {
                match: /(?<=\}\):)(?=\i\.map\(\i=>\{.{0,150}?`transfer-\$\{)/,
                replace: "null&&"
            }
        }
    },

    textChannelActivityNameHeader: {
        description: "Hide the activity name above expanded activities in text channels",
        patches: {
            find: 'type:"embedded-activity",applicationId:',
            replacement: {
                match: /\i\?null:\(0,\i\.jsx\)\("div",\{className:\i\.\i,children:\(0,\i\.jsx\)\(\i\.\i,\{.{0,120}?children:\i\?\.name\}\)\}\),/,
                replace: ""
            }
        }
    },

    inviteToServer: {
        description: "Hide the Invite to Server context menu option",
        patches: {
            find: 'id:"invite-to-server"',
            replacement: {
                match: /let{user:/,
                replace: "return null;$&"
            }
        }
    },

    clippingEnabledToast: {
        description: "Hide the clipping enabled; your voice may be recorded warning when joining a voice channel, without disabling your voice from being clipped",
        patches: {
            find: '"CLIPS_SHOW_CALL_WARNING"',
            replacement: {
                match: /maybeShowClipsWarning\(\i\){/,
                replace: "$&return;"
            }
        }
    },

    createInviteButtonOnChannels: {
        description: "Hide the Create Invite button on channels in the sidebar",
        patches: {
            find: 'tutorialId:"instant-invite",',
            replacement: {
                match: /(?<=isModeratorReportChannel\(\)\|\|\i\.isThread\(\))(?=\)return null;let \i=\(0,\i\.jsx\)\(\i\.UserPlusIcon)/,
                replace: "||!0"
            }
        }
    },
    editChannelButton: {
        description: "Hide the Edit Channel button on channels in the sidebar",
        patches: {
            find: 'tutorialId:"instant-invite",',
            replacement: {
                match: /(?<=isModeratorReportChannel\(\))(?=\)\?null:\(0,\i\.jsx\)\(\i\.\i,\{asContainer:!0,text:\i\.intl\.string\(\i\.t#{intl::EDIT_CHANNEL}\))/,
                replace: "||!0"
            }
        },
        default: false
    },

    boostProgressBar: {
        description: "Hide the Server Boost progress bar in all servers",
        patches: {
            find: ".premiumProgressBarEnabled&&",
            replacement: {
                match: /\i\.push(?=\(\i\.\i\.(GUILD_PREMIUM_PROGRESS_BAR|GUILD_NEW_MEMBER_ACTIONS_PROGRESS_BAR)\))/g,
                replace: ""
            }
        }
    },

    newMemberBadge: {
        description: "Hide the new member badge",
        patches: {
            find: ".NEW_MEMBER_MENTION_CTA_CLICKED,",
            replacement: {
                match: /(?<=return)\(0,\i\.\i\)\(\i\.id,\i\.author\.id\)\?/,
                replace: " false?"
            }
        },
        default: false
    },

    questsBar: {
        description: "Hide the Quest promotions in the sidebar",
        patches: {
            find: "Not rendered due to asset error",
            replacement: {
                match: /(?<=\.DESKTOP_ACCOUNT_PANEL_AREA\);)(?=switch\(\i\.type\))/,
                replace: "return null;"
            }
        }
    },

    questsActiveNow: {
        description: "Hide the Quest promotions in the Active Now sidebar",
        patches: {
            find: 'NOW_PLAYING_CARD_HOVERED,{',
            replacement: {
                match: /(quest:)\i}\)/,
                replace: "$1null})"
            }
        }
    },

    supportLink: {
        description: "Hide the link to Discord support in the top right",
        patches: {
            find: "HELP_CLICKED,{highlighted",
            replacement: {
                match: /(?<=function \i\(\i\)\{)(?=let\{focusSectionProps:.{0,450}?HELP_CLICKED,\{highlighted)/,
                replace: "return null;"
            }
        },
        default: false
    },

    quickSwitcherButton: {
        description: "Hide the Find or start a new conversation button",
        patches: {
            find: 'tutorialId:"direct-messages",',
            replacement: {
                match: /\(0,\i\.jsx\)\(\i\.\i,{.{0,50}?tutorialId:"direct-messages",.{0,600}?\}\)\}\)\}\),/,
                replace: ""
            }
        },
        default: false
    },

    alsoKnownAs: {
        description: "Hide the AKA nicknames in DMs",
        patches: {
            find: ".getNicknameGuildsMapping(",
            replacement: {
                match: /(?<=useMemo\(\(\)=>)Object\.entries\(\i\)(?=\.filter\(.{0,120}?nickname:\i,guildIds:)/,
                replace: "[]"
            }
        },
        default: false
    },
};

export default Patches;
