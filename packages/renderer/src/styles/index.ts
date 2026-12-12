// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's UI styles. Colors, fonts and radii come from Discord's own CSS variables, so the UI
// follows the user's theme; each has a fallback for when a variable is renamed.

const v = (name: string, fallback: string) => `var(--${name},${fallback})`;

const text = v("text-default", v("text-normal", "#dbdee1"));
const muted = v("text-muted", "#949ba4");
const strong = v("header-primary", v("text-strong", "#f2f3f5"));
const surface = v("background-base-lower", v("background-secondary", "#2b2d31"));
const raised = v("background-surface-high", v("background-primary", "#313338"));
const field = v("input-background", v("background-tertiary", "#1e1f22"));
const border = v("border-subtle", "rgba(255,255,255,.08)");
const brand = v("brand-500", "#5865f2");
const danger = v("status-danger", "#f23f43");
const positive = v("status-positive", "#23a55a");
const warning = v("status-warning", "#f0b232");
const font = v("font-primary", "'gg sans','Noto Sans',sans-serif");
const code = v("font-code", "Consolas,'Andale Mono',monospace");

export const CSS = `
.vc-root,.vc-root *{box-sizing:border-box}
.vc-root{font-family:${font};color:${text};font-size:14px;line-height:1.4}
.vc-root :focus-visible{outline:2px solid ${brand};outline-offset:2px}
.vc-mt8{margin-top:8px}.vc-mt16{margin-top:16px}.vc-mt20{margin-top:20px}.vc-mb8{margin-bottom:8px}.vc-mb16{margin-bottom:16px}.vc-mb20{margin-bottom:20px}
.vc-title{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.02em;color:${muted};margin:0 0 8px}
.vc-heading{font-size:20px;font-weight:600;color:${strong};margin:0 0 16px}
.vc-text{color:${text};margin:0}.vc-text-muted{color:${muted}}
.vc-divider{border:0;border-top:1px solid ${border};margin:16px 0}
.vc-section{margin-bottom:24px}
.vc-button{font:inherit;font-weight:500;border:0;border-radius:8px;padding:6px 14px;min-height:32px;cursor:pointer;color:#fff;background:${brand};display:inline-flex;align-items:center;gap:6px}
.vc-button:hover{filter:brightness(1.1)}.vc-button:disabled{opacity:.5;cursor:not-allowed;filter:none}
.vc-button[data-variant=secondary]{background:${raised};color:${text};border:1px solid ${border}}
.vc-button[data-variant=danger]{background:${danger}}
.vc-button[data-variant=ghost]{background:transparent;color:${text}}
.vc-button[data-size=small]{min-height:24px;padding:2px 8px;font-size:13px}
.vc-switch-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:4px 0}
.vc-switch{position:relative;flex:none;width:40px;height:24px;border-radius:12px;border:0;padding:0;cursor:pointer;background:${v("background-modifier-accent", "#4e5058")};transition:background .15s}
.vc-switch[aria-checked=true]{background:${positive}}
.vc-switch:disabled{opacity:.5;cursor:not-allowed}
.vc-switch::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .15s}
.vc-switch[aria-checked=true]::after{transform:translateX(16px)}
.vc-input,.vc-select,.vc-textarea{font:inherit;width:100%;color:${text};background:${field};border:1px solid ${border};border-radius:8px;padding:8px 10px}
.vc-input[aria-invalid=true],.vc-textarea[aria-invalid=true]{border-color:${danger}}
.vc-textarea{font-family:${code};font-size:13px;min-height:320px;resize:vertical;tab-size:4}
.vc-slider{width:100%;accent-color:${brand}}
.vc-error{color:${danger};font-size:12px;margin-top:4px}
.vc-field{margin-bottom:16px}
.vc-field-label{display:block;font-weight:500;color:${strong};margin-bottom:6px}
.vc-field-help{color:${muted};font-size:13px;margin-top:4px}
.vc-tag{display:inline-block;font-size:11px;font-weight:600;padding:1px 6px;border-radius:4px;background:${raised};color:${muted};text-transform:uppercase}
.vc-tag[data-kind=danger]{background:${danger};color:#fff}.vc-tag[data-kind=warning]{background:${warning};color:#000}
.vc-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-radius:8px;background:${raised};border-left:4px solid ${warning};margin-bottom:16px}
.vc-toolbar-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px}
.vc-toolbar-row .vc-input{flex:1;min-width:200px}
.vc-select{width:auto}
.vc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.vc-card{background:${surface};border:1px solid ${border};border-radius:8px;padding:12px 14px;display:flex;flex-direction:column;gap:6px}
.vc-card[data-failed=true]{border-color:${danger}}
.vc-card-head{display:flex;align-items:center;gap:8px}
.vc-card-name{font-weight:600;color:${strong};flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:0;font-size:15px}
.vc-card-desc{color:${muted};font-size:13px;margin:0}
.vc-card-meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px;color:${muted}}
.vc-backdrop{position:fixed;inset:0;z-index:2147482000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center}
.vc-modal{background:${raised};border-radius:12px;width:min(960px,94vw);height:min(760px,90vh);display:flex;overflow:hidden;box-shadow:0 16px 48px rgba(0,0,0,.4)}
.vc-modal[data-size=small]{width:min(560px,94vw);height:auto;max-height:90vh;flex-direction:column}
.vc-nav{width:200px;flex:none;background:${surface};padding:16px 8px;display:flex;flex-direction:column;gap:2px}
.vc-nav-title{padding:0 10px 8px}
.vc-nav-item{font:inherit;text-align:left;border:0;background:transparent;color:${muted};padding:8px 10px;border-radius:6px;cursor:pointer}
.vc-nav-item:hover{background:${v("background-modifier-hover", "rgba(255,255,255,.04)")};color:${text}}
.vc-nav-item[aria-selected=true]{background:${v("background-modifier-selected", "rgba(255,255,255,.08)")};color:${strong}}
.vc-content{flex:1;overflow:auto;padding:24px 28px;position:relative}
.vc-modal-head{display:flex;align-items:center;justify-content:space-between;padding:16px 20px 0}
.vc-modal-body{overflow:auto;padding:16px 20px 20px}
.vc-close{position:absolute;top:16px;right:16px}
.vc-dock{position:fixed;z-index:2147481000;display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.vc-dock[data-corner=bottom-right]{right:16px;bottom:16px}.vc-dock[data-corner=bottom-left]{left:16px;bottom:16px;align-items:flex-start}
.vc-dock[data-corner=top-right]{right:16px;top:40px;flex-direction:column-reverse}.vc-dock[data-corner=top-left]{left:16px;top:40px;align-items:flex-start;flex-direction:column-reverse}
.vc-dock-buttons{display:flex;gap:6px;background:${surface};border:1px solid ${border};border-radius:10px;padding:4px;box-shadow:0 4px 12px rgba(0,0,0,.3)}
.vc-icon-button{font:inherit;width:32px;height:32px;border:0;border-radius:6px;background:transparent;color:${text};cursor:pointer;display:flex;align-items:center;justify-content:center}
.vc-icon-button:hover,.vc-icon-button[aria-expanded=true]{background:${v("background-modifier-hover", "rgba(255,255,255,.06)")}}
.vc-popover{width:300px;max-height:min(480px,70vh);overflow:auto;background:${raised};border:1px solid ${border};border-radius:10px;padding:12px;box-shadow:0 8px 24px rgba(0,0,0,.4)}
.vc-list{list-style:none;margin:0;padding:0}
.vc-list li{border-bottom:1px solid ${border}}.vc-list li:last-child{border-bottom:0}
.vc-pre{font-family:${code};font-size:12px;background:${field};border-radius:8px;padding:10px;white-space:pre-wrap;word-break:break-word;margin:0}
.vc-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.vc-switch,.vc-switch::after{transition:none}}
`;

let sheet: CSSStyleSheet | undefined;

/** Adds the UI styles to the page once. */
export function injectStyles(): void {
    if (sheet) return;
    sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
