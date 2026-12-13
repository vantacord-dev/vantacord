// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's UI primitives. They are Vantacord's own, styled with Discord's CSS variables, rather
// than Discord's internal components: those have no stable names, and a renamed one would break
// every settings page. These keep working whatever Discord changes.

import type {
    ButtonHTMLAttributes,
    ComponentType,
    InputHTMLAttributes,
    ReactNode,
    TextareaHTMLAttributes,
} from "react";

import { logger } from "../core/logger";
import { React } from "../core/ui/react";

export const Margins = {
    top8: "vc-mt8",
    top16: "vc-mt16",
    top20: "vc-mt20",
    bottom8: "vc-mb8",
    bottom16: "vc-mb16",
    bottom20: "vc-mb20",
} as const;

/** How long closing animations run (see .vc-backdrop[data-closing] and .vc-popover[data-closing] in styles). */
export const EXIT_MS = 200;

/** True when the system asks for less motion, or cannot say (then closing is instant). */
export function prefersReducedMotion(): boolean {
    return typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * For something that animates out before it goes: `close()` marks it closing (render `data-closing`),
 * then calls `onClosed` once the animation has run. With reduced motion it closes at once.
 */
export function useClosing(onClosed: () => void): [closing: boolean, close: () => void] {
    const [closing, setClosing] = React.useState(false);
    const close = React.useCallback(() => (prefersReducedMotion() ? onClosed() : setClosing(true)), [onClosed]);
    React.useEffect(() => {
        if (!closing) return;
        const timer = setTimeout(onClosed, EXIT_MS);
        return () => clearTimeout(timer);
    }, [closing, onClosed]);
    return [closing, close];
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: "primary" | "secondary" | "danger" | "ghost";
    size?: "medium" | "small";
}

export function Button({ variant = "primary", size = "medium", className, type = "button", ...rest }: ButtonProps) {
    return (
        <button
            {...rest}
            type={type}
            className={["vc-button", className].filter(Boolean).join(" ")}
            data-variant={variant}
            data-size={size}
        />
    );
}

export interface SwitchProps {
    checked: boolean;
    onChange(checked: boolean): void;
    /** Visible label; when absent, `ariaLabel` must name the switch. */
    label?: ReactNode;
    note?: ReactNode;
    ariaLabel?: string;
    disabled?: boolean;
}

export function Switch({ checked, onChange, label, note, ariaLabel, disabled }: SwitchProps) {
    const id = React.useId();
    const control = (
        <button
            type="button"
            role="switch"
            className="vc-switch"
            aria-checked={checked}
            aria-label={label ? undefined : ariaLabel}
            aria-labelledby={label ? `${id}-label` : undefined}
            aria-describedby={note ? `${id}-note` : undefined}
            disabled={disabled}
            onClick={() => onChange(!checked)}
        />
    );
    if (!label) return control;
    return (
        <div className="vc-field">
            <div className="vc-switch-row">
                <span id={`${id}-label`} className="vc-field-label" style={{ marginBottom: 0 }}>
                    {label}
                </span>
                {control}
            </div>
            {note && (
                <div id={`${id}-note`} className="vc-field-help">
                    {note}
                </div>
            )}
        </div>
    );
}

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
    value: string;
    onChange(value: string): void;
    error?: string;
}

export function TextInput({ value, onChange, error, className, ...rest }: TextInputProps) {
    return (
        <input
            {...rest}
            className={["vc-input", className].filter(Boolean).join(" ")}
            value={value}
            aria-invalid={error ? true : undefined}
            onChange={e => onChange(e.currentTarget.value)}
        />
    );
}

export interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> {
    value: string;
    onChange(value: string): void;
}

export function TextArea({ value, onChange, className, ...rest }: TextAreaProps) {
    return (
        <textarea
            {...rest}
            spellCheck={false}
            className={["vc-textarea", className].filter(Boolean).join(" ")}
            value={value}
            onChange={e => onChange(e.currentTarget.value)}
        />
    );
}

export interface SelectProps<T extends string | number> {
    id?: string;
    value: T | undefined;
    options: readonly { label: string; value: T }[];
    onChange(value: T): void;
    ariaLabel?: string;
}

export function Select<T extends string | number>({ id, value, options, onChange, ariaLabel }: SelectProps<T>) {
    const index = options.findIndex(o => o.value === value);
    return (
        <select
            id={id}
            className="vc-select"
            aria-label={ariaLabel}
            value={index === -1 ? "" : String(index)}
            onChange={e => {
                const option = options[Number(e.currentTarget.value)];
                if (option) onChange(option.value);
            }}
        >
            {index === -1 && <option value="" disabled />}
            {options.map((o, i) => (
                <option key={i} value={String(i)}>
                    {o.label}
                </option>
            ))}
        </select>
    );
}

export interface SliderProps {
    id?: string;
    value: number;
    range: readonly [number, number, number];
    onChange(value: number): void;
}

export function Slider({ id, value, range, onChange }: SliderProps) {
    const [min, max, step] = range;
    return (
        <div className="vc-switch-row">
            <input
                id={id}
                className="vc-slider"
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={e => onChange(Number(e.currentTarget.value))}
            />
            <output htmlFor={id} style={{ minWidth: 40, textAlign: "right" }}>
                {value}
            </output>
        </div>
    );
}

function FormSection({ title, children, className }: { title?: ReactNode; children?: ReactNode; className?: string }) {
    return (
        <section className={["vc-section", className].filter(Boolean).join(" ")}>
            {title && <h3 className="vc-title">{title}</h3>}
            {children}
        </section>
    );
}

function FormTitle({ children, tag = "h3" }: { children?: ReactNode; tag?: "h1" | "h2" | "h3" }) {
    return React.createElement(tag, { className: tag === "h3" ? "vc-title" : "vc-heading" }, children);
}

function FormText({ children, muted, className }: { children?: ReactNode; muted?: boolean; className?: string }) {
    return <p className={["vc-text", muted && "vc-text-muted", className].filter(Boolean).join(" ")}>{children}</p>;
}

function FormDivider() {
    return <hr className="vc-divider" />;
}

/** A labelled field: label, control, help text and error, wired for screen readers. */
function FormField({
    label,
    help,
    error,
    children,
}: {
    label: ReactNode;
    help?: ReactNode;
    error?: string;
    children: (ids: { id: string; describedBy?: string }) => ReactNode;
}) {
    const id = React.useId();
    const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
    return (
        <div className="vc-field">
            <label className="vc-field-label" htmlFor={id}>
                {label}
            </label>
            {children({ id, ...(describedBy ? { describedBy } : {}) })}
            {help && (
                <div id={`${id}-help`} className="vc-field-help">
                    {help}
                </div>
            )}
            {error && (
                <div id={`${id}-error`} className="vc-error" role="alert">
                    {error}
                </div>
            )}
        </div>
    );
}

export const Forms = { FormSection, FormTitle, FormText, FormDivider, FormField };

interface BoundaryProps {
    /** Named in the message shown when it fails. */
    what: string;
    children?: ReactNode;
}

let Boundary: ComponentType<BoundaryProps> | undefined;

/**
 * Contains a rendering error: the rest of the page keeps working and the failure is logged. The
 * class is created on first use, because Discord's React does not exist when this module loads.
 */
export function ErrorBoundary(props: BoundaryProps) {
    Boundary ??= class extends React.Component<BoundaryProps, { error?: string }> {
        override state: { error?: string } = {};
        static getDerivedStateFromError(error: unknown) {
            return { error: error instanceof Error ? error.message : String(error) };
        }
        override componentDidCatch(error: unknown) {
            logger.child("UI").error(`${this.props.what} failed to render`, error);
        }
        override render() {
            return this.state.error ? (
                <div className="vc-error" role="alert">
                    {this.props.what} could not be shown: {this.state.error}
                </div>
            ) : (
                this.props.children
            );
        }
    };
    return <Boundary {...props} />;
}
