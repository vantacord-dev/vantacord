// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord: the older Vencord APIs that the plugins copied from Nightcord still use (Nightcord is built on an older
// Vencord). Toasts, showToast with a type, and Forms are written for Vantacord on top of the current APIs. ButtonCompat
// and TextCompat follow Vencord's removed compatibility components (src/components/Button.tsx and BaseText.tsx, as kept
// in Nightcord at d3cca3f, GPL-3.0-or-later, Copyright (c) Vendicated and contributors).

import { Button as NewButton, type ButtonProps, type ButtonSize, TextButton, type TextButtonProps } from "@components/Button";
import { Divider } from "@components/Divider";
import { Flex as NewFlex, type FlexProps as NewFlexProps } from "@components/Flex";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { Text as NewText, type TextProps, type TextSize, type TextWeight } from "@components/Text";
import { FormSwitch } from "@components/FormSwitch";
import { findByPropsLazy, findStoreLazy } from "@webpack";
import { Modal as NewModal, showToast as showNewToast } from "@webpack/common";
import type { CSSProperties, ReactNode } from "react";

// #region Toasts

export const ToastType = {
    MESSAGE: "message",
    SUCCESS: "success",
    FAILURE: "failure",
    CUSTOM: "custom",
    CLIP: "clip",
    LINK: "link",
    FORWARD: "forward",
    BOOKMARK: "bookmark",
    CLOCK: "clock",
    // Names some Nightcord plugins use; shown as the closest current variant.
    INFO: "message",
    NORMAL: "message",
    WARNING: "message",
    DANGER: "failure",
} as const;

export const ToastPosition = { TOP: 0, BOTTOM: 1 } as const;

interface OldToast {
    message: string;
    type?: string | number;
    id?: string;
    options?: { position?: number; duration?: number; };
}

function show(toast: OldToast | string) {
    const { message, type, options } = typeof toast === "string" ? { message: toast } as OldToast : toast;
    if (!message) return;
    showNewToast({
        text: String(message),
        variant: type === ToastType.SUCCESS ? "success" : type === ToastType.FAILURE ? "critical" : "default",
        position: options?.position === ToastPosition.BOTTOM ? "bottom" : undefined,
        duration: options?.duration,
    });
}

export const Toasts = {
    Type: ToastType,
    Position: ToastPosition,
    genId: () => Math.random().toString(36).slice(2),
    show,
    pop() { },
    create: (message: string, type: string | number = ToastType.MESSAGE, options?: OldToast["options"]): OldToast =>
        ({ message, type, id: Toasts.genId(), options }),
};

/** Accepts both the current `showToast({ text, variant })` and the older `showToast(message, type, options)`. */
export function showToast(message: string | Parameters<typeof showNewToast>[0], type?: string | number, options?: OldToast["options"]) {
    if (typeof message === "object") return showNewToast(message);
    show({ message, type, options });
}

// #endregion

// #region Components

type ButtonColor = "BRAND" | "PRIMARY" | "RED" | "TRANSPARENT" | "CUSTOM" | "GREEN" | "LINK" | "WHITE";

const buttonVariants: Record<ButtonColor, ButtonProps["variant"]> = {
    BRAND: "primary",
    PRIMARY: "secondary",
    RED: "dangerPrimary",
    TRANSPARENT: "secondary",
    CUSTOM: "none",
    GREEN: "positive",
    LINK: "link",
    WHITE: "overlayPrimary",
};

const textButtonVariants: Record<ButtonColor, TextButtonProps["variant"]> = {
    BRAND: "primary",
    PRIMARY: "primary",
    RED: "danger",
    TRANSPARENT: "secondary",
    CUSTOM: "secondary",
    GREEN: "primary",
    LINK: "link",
    WHITE: "secondary",
};

type ButtonCompatProps = Omit<ButtonProps, "color" | "size"> & { look?: string; color?: string; size?: string; [key: string]: any; };

export function Button({ look, color = "BRAND", size = "medium", ...restProps }: ButtonCompatProps) {
    const known = (color in buttonVariants ? color : "BRAND") as ButtonColor;
    return look === "LINK"
        ? <TextButton variant={textButtonVariants[known]} {...restProps as TextButtonProps} />
        : <NewButton variant={buttonVariants[known]} size={(size || "medium") as ButtonSize} {...restProps as ButtonProps} />;
}
Button.Looks = { FILLED: "", LINK: "LINK", OUTLINED: "", BLANK: "" } as const;
Button.Colors = {
    BRAND: "BRAND", PRIMARY: "PRIMARY", RED: "RED", TRANSPARENT: "TRANSPARENT",
    CUSTOM: "CUSTOM", GREEN: "GREEN", LINK: "LINK", WHITE: "WHITE",
} as const;
Button.Sizes = { NONE: "min", TINY: "xs", MIN: "min", SMALL: "small", MEDIUM: "medium", LARGE: "medium", XLARGE: "medium", ICON: "iconOnly" } as const;

/** Discord's old Text: `variant` is "text-md/normal" style, `color` a CSS variable name. */
export function Text({ variant, color, ...restProps }: TextProps<any> & { variant?: string; color?: string; [key: string]: any; }) {
    const props = { ...restProps } as TextProps<any>;
    const [left, right] = variant?.split("/") ?? [];
    if (left && right) {
        props.size = left.split("-").pop() as TextSize;
        props.weight = right as TextWeight;
    }
    if (color) props.style = { ...props.style, color: `var(--${color}, var(--text-default))` };
    return <NewText {...props} />;
}

export const Forms = {
    FormTitle: Heading as any,
    FormText: Paragraph as any,
    FormSection: ({ children, ...props }: { children?: ReactNode; [key: string]: any; }) => <section {...props}>{children}</section>,
    FormDivider: Divider as any,
};

export enum FlexDirection { HORIZONTAL = "row", HORIZONTAL_REVERSE = "row-reverse", VERTICAL = "column", VERTICAL_REVERSE = "column-reverse" }
export enum FlexAlign { START = "flex-start", END = "flex-end", CENTER = "center", STRETCH = "stretch", BASELINE = "baseline" }
export enum FlexJustify { START = "flex-start", END = "flex-end", CENTER = "center", BETWEEN = "space-between", AROUND = "space-around", EVENLY = "space-evenly" }
export enum FlexWrap { NO_WRAP = "nowrap", WRAP = "wrap", WRAP_REVERSE = "wrap-reverse" }

type FlexCompatProps = NewFlexProps & {
    direction?: CSSProperties["flexDirection"];
    justify?: CSSProperties["justifyContent"];
    align?: CSSProperties["alignItems"];
    wrap?: CSSProperties["flexWrap"];
    alignContent?: CSSProperties["alignContent"];
};

export function Flex({ direction, justify, align, wrap, alignContent, style, ...restProps }: FlexCompatProps) {
    return (
        <NewFlex
            {...restProps}
            flexDirection={direction ?? restProps.flexDirection}
            justifyContent={justify ?? restProps.justifyContent}
            alignItems={align ?? restProps.alignItems}
            flexWrap={wrap ?? restProps.flexWrap}
            style={alignContent ? { alignContent, ...style } : style}
        />
    );
}
Flex.Direction = FlexDirection;
Flex.Align = FlexAlign;
Flex.Justify = FlexJustify;
Flex.Wrap = FlexWrap;

/** Discord's old Switch: a FormSwitch whose children are the title and `note` the description. */
export function Switch({ children, note, value, onChange, disabled, hideBorder }: { children?: ReactNode; note?: ReactNode; value: boolean; onChange(value: boolean): void; disabled?: boolean; hideBorder?: boolean; }) {
    return <FormSwitch title={children} description={note} value={value} onChange={onChange} disabled={disabled} hideBorder={hideBorder} />;
}

/** Discord's Modal, as Nightcord's `@utils/modal` exported it. */
export const Modal = NewModal as any;

// Discord modules Nightcord's common modules export and this Vencord base does not (same finders as Nightcord).
export const ChannelActions: any = findByPropsLazy("selectChannel", "preload");
export const VoiceActions: any = findByPropsLazy("toggleSelfMute");
export const UserProfileActions: any = findByPropsLazy("openUserProfileModal", "closeUserProfileModal");
export const GatewayConnectionStore: any = findStoreLazy("GatewayConnectionStore");

// #endregion
