// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Vencord (https://github.com/Vendicated/Vencord, src/components/Icons.tsx @7d6d15f),
// Copyright (c) 2023 Vendicated and contributors, GPL-3.0-or-later.
// Changes: only the icons Vantacord uses; class names use the vc- prefix of Vantacord's styles.

import type { JSX, PropsWithChildren } from "react";

import { React } from "../core/ui/react";

export type IconProps = JSX.IntrinsicElements["svg"];

function Icon({
    height = 24,
    width = 24,
    className,
    children,
    viewBox,
    ...svgProps
}: PropsWithChildren<IconProps & { viewBox: string }>) {
    return (
        <svg
            className={["vc-icon", className].filter(Boolean).join(" ")}
            role="img"
            aria-hidden="true"
            width={width}
            height={height}
            viewBox={viewBox}
            {...svgProps}
        >
            {children}
        </svg>
    );
}

export function CopyIcon(props: IconProps) {
    return (
        <Icon {...props} viewBox="0 0 24 24">
            <g fill="currentColor">
                <path d="M3 16a1 1 0 0 1-1-1v-5a8 8 0 0 1 8-8h5a1 1 0 0 1 1 1v.5a.5.5 0 0 1-.5.5H10a6 6 0 0 0-6 6v5.5a.5.5 0 0 1-.5.5H3Z" />
                <path d="M6 18a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4v-4h-3a5 5 0 0 1-5-5V6h-4a4 4 0 0 0-4 4v8Z" />
                <path d="M21.73 12a3 3 0 0 0-.6-.88l-4.25-4.24a3 3 0 0 0-.88-.61V9a3 3 0 0 0 3 3h2.73Z" />
            </g>
        </Icon>
    );
}

export function ImageVisible(props: IconProps) {
    return (
        <Icon {...props} viewBox="0 0 24 24">
            <path
                fill="currentColor"
                d="M5 21q-.825 0-1.413-.587Q3 19.825 3 19V5q0-.825.587-1.413Q4.175 3 5 3h14q.825 0 1.413.587Q21 4.175 21 5v14q0 .825-.587 1.413Q19.825 21 19 21Zm0-2h14V5H5v14Zm1-2h12l-3.75-5-3 4L9 13Zm-1 2V5v14Z"
            />
        </Icon>
    );
}

export function ImageInvisible(props: IconProps) {
    return (
        <Icon {...props} viewBox="0 0 24 24">
            <path
                fill="currentColor"
                d="m21 18.15-2-2V5H7.85l-2-2H19q.825 0 1.413.587Q21 4.175 21 5Zm-1.2 4.45L18.2 21H5q-.825 0-1.413-.587Q3 19.825 3 19V5.8L1.4 4.2l1.4-1.4 18.4 18.4ZM6 17l3-4 2.25 3 .825-1.1L5 7.825V19h11.175l-2-2Zm7.425-6.425ZM10.6 13.4Z"
            />
        </Icon>
    );
}
