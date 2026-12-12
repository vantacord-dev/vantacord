// SPDX-License-Identifier: GPL-3.0-or-later

// One plugin's settings, rendered from its schema. Every option type has a control; values are
// validated by the settings store, and a rejected value shows its error next to the field.

import type { PluginDefinition, SettingDefinition, SettingsSchema, SettingValue } from "../api/types";
import { OptionType } from "../api/types";
import { useVantacord } from "../core/ui";
import { React } from "../core/ui/react";
import { ErrorBoundary, Forms, Select, Slider, Switch, TextInput } from "./ui";

/** Options that show a control (COMPONENT options render their own). */
export function hasSettings(plugin: PluginDefinition): boolean {
    return Object.keys(plugin.settings ?? {}).length > 0;
}

/** Turns a label from a camelCase key: "showTimestamps" -> "Show timestamps". */
export function labelFor(key: string): string {
    const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

interface FieldProps {
    name: string;
    def: SettingDefinition;
    value: SettingValue | undefined;
    set(value: unknown): void;
}

/** A text field that keeps what the user typed until it parses; `parse` throws on bad input. */
function DraftField({
    name,
    def,
    value,
    set,
    parse,
    show,
}: FieldProps & { parse(raw: string): unknown; show(value: SettingValue | undefined): string }) {
    const [draft, setDraft] = React.useState<string | null>(null);
    const [error, setError] = React.useState<string>();
    return (
        <Forms.FormField label={labelFor(name)} help={def.description} {...(error ? { error } : {})}>
            {({ id, describedBy }) => (
                <TextInput
                    id={id}
                    aria-describedby={describedBy}
                    placeholder={def.placeholder}
                    value={draft ?? show(value)}
                    {...(error ? { error } : {})}
                    onChange={raw => {
                        setDraft(raw);
                        try {
                            set(parse(raw));
                            setError(undefined);
                            setDraft(null);
                        } catch (e) {
                            setError((e as Error).message);
                        }
                    }}
                />
            )}
        </Forms.FormField>
    );
}

function SettingField(props: FieldProps) {
    const { name, def, value, set } = props;
    switch (def.type) {
        case OptionType.BOOLEAN:
            return <Switch label={labelFor(name)} note={def.description} checked={value === true} onChange={set} />;
        case OptionType.STRING:
            return <DraftField {...props} parse={raw => raw} show={v => String(v ?? "")} />;
        case OptionType.NUMBER:
            return (
                <DraftField
                    {...props}
                    parse={raw => {
                        const n = Number(raw);
                        if (raw.trim() === "" || !Number.isFinite(n)) throw new Error("Enter a number");
                        return n;
                    }}
                    show={v => String(v ?? "")}
                />
            );
        case OptionType.BIGINT:
            return (
                <DraftField
                    {...props}
                    parse={raw => {
                        if (!/^-?\d+$/.test(raw.trim())) throw new Error("Enter a whole number");
                        return BigInt(raw.trim());
                    }}
                    show={v => String(v ?? "")}
                />
            );
        case OptionType.CUSTOM:
            return (
                <DraftField
                    {...props}
                    parse={raw => (def.toValue ? def.toValue(raw) : raw)}
                    show={v => (v === undefined ? "" : def.fromValue ? def.fromValue(v) : String(v))}
                />
            );
        case OptionType.SELECT:
            return (
                <Forms.FormField label={labelFor(name)} help={def.description}>
                    {({ id }) => (
                        <Select
                            id={id}
                            value={value as string | number | undefined}
                            options={def.options ?? []}
                            onChange={set}
                        />
                    )}
                </Forms.FormField>
            );
        case OptionType.SLIDER:
            return (
                <Forms.FormField label={labelFor(name)} help={def.description}>
                    {({ id }) => (
                        <Slider id={id} value={Number(value)} range={def.range ?? [0, 100, 1]} onChange={set} />
                    )}
                </Forms.FormField>
            );
        case OptionType.COMPONENT: {
            const Component = def.component;
            return Component ? (
                <div className="vc-field">
                    <Component />
                </div>
            ) : null;
        }
        default:
            return null;
    }
}

export function PluginSettings({ plugin }: { plugin: PluginDefinition }) {
    const { settings } = useVantacord();
    const schema: SettingsSchema = plugin.settings ?? {};
    const values = settings.pluginSettings(plugin.name, schema) as Record<string, SettingValue | undefined>;
    const keys = Object.keys(schema);
    if (!keys.length) return <Forms.FormText muted>{plugin.name} has no settings.</Forms.FormText>;
    return (
        <div>
            {keys.map(key => (
                <ErrorBoundary key={key} what={labelFor(key)}>
                    <SettingField
                        name={key}
                        def={schema[key] as SettingDefinition}
                        value={values[key]}
                        set={value => {
                            values[key] = value as SettingValue;
                        }}
                    />
                </ErrorBoundary>
            ))}
        </div>
    );
}
