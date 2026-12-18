// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's UI styles: frosted glass panels over Discord, with fades, slides and springy controls.
// Text colors, fonts and the glass tint come from Discord's own CSS variables, so the UI follows the
// user's theme; each has a fallback for when a variable is renamed. All motion stops when the system
// asks for reduced motion.

const v = (name: string, fallback: string) => `var(--${name},${fallback})`;

const text = v("text-default", v("text-normal", "#dbdee1"));
const muted = v("text-muted", "#949ba4");
const strong = v("header-primary", v("text-strong", "#f2f3f5"));
const tint = v("background-base-lowest", v("background-tertiary", "#1e1f22"));
const brand = v("brand-500", "#5865f2");
const danger = v("status-danger", "#f23f43");
const positive = v("status-positive", "#23a55a");
const warning = v("status-warning", "#f0b232");
const font = v("font-primary", "'gg sans','Noto Sans',sans-serif");
const code = v("font-code", "Consolas,'Andale Mono',monospace");

/** Easing: a soft settle for movement, and a small overshoot for things that "pop". */
const EASE = "cubic-bezier(.22,1,.36,1)";
const SPRING = "cubic-bezier(.34,1.56,.64,1)";

/** Glass tokens, shared by the UI and the toasts (which live outside .vc-root). */
export const GLASS_TOKENS = `
--vc-glass:color-mix(in srgb,${tint} 62%,transparent);
--vc-glass-strong:color-mix(in srgb,${tint} 78%,transparent);
--vc-glass-soft:rgba(255,255,255,.045);
--vc-glass-hover:rgba(255,255,255,.08);
--vc-stroke:rgba(255,255,255,.13);
--vc-stroke-strong:rgba(255,255,255,.22);
--vc-highlight:rgba(255,255,255,.18);
--vc-sheen:linear-gradient(135deg,rgba(255,255,255,.12),rgba(255,255,255,.02) 40%,rgba(255,255,255,0) 60%,rgba(255,255,255,.05));
--vc-shadow:0 24px 64px rgba(0,0,0,.45),0 2px 8px rgba(0,0,0,.25);
--vc-blur:blur(26px) saturate(170%);
`;
const LIGHT_TOKENS = `
--vc-glass:rgba(255,255,255,.58);--vc-glass-strong:rgba(255,255,255,.74);
--vc-glass-soft:rgba(255,255,255,.45);--vc-glass-hover:rgba(255,255,255,.7);
--vc-stroke:rgba(255,255,255,.7);--vc-stroke-strong:rgba(255,255,255,.95);--vc-highlight:rgba(255,255,255,.9);
--vc-shadow:0 24px 64px rgba(30,40,80,.22),0 2px 8px rgba(30,40,80,.12);
`;

/** The frosted surface: tint, blur, a bright top edge and soft depth. */
const glass = (fill = "var(--vc-glass)") =>
    `background:var(--vc-sheen),${fill};-webkit-backdrop-filter:var(--vc-blur);backdrop-filter:var(--vc-blur);border:1px solid var(--vc-stroke);box-shadow:var(--vc-shadow),inset 0 1px 0 var(--vc-highlight),inset 0 -1px 0 rgba(255,255,255,.04)`;

/** Cards cascade in: each of the first 24 starts a little after the one before. */
const stagger = Array.from({ length: 24 }, (_, i) => `.vc-grid>:nth-child(${i + 1}){animation-delay:${i * 22}ms}`).join(
    "",
);

export const CSS = `
.vc-root{${GLASS_TOKENS}}
.theme-light .vc-root{${LIGHT_TOKENS}}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.vc-root{--vc-glass:${tint};--vc-glass-strong:${tint}}}
.vc-root,.vc-root *{box-sizing:border-box}
.vc-root{font-family:${font};color:${text};font-size:14px;line-height:1.4}
.vc-root :focus-visible{outline:2px solid ${brand};outline-offset:2px;border-radius:8px}
.vc-root ::-webkit-scrollbar{width:10px;height:10px}
.vc-root ::-webkit-scrollbar-thumb{background:var(--vc-stroke-strong);border-radius:10px;border:3px solid transparent;background-clip:padding-box}
.vc-root ::-webkit-scrollbar-thumb:hover{background-color:rgba(255,255,255,.35)}
.vc-root ::-webkit-scrollbar-track{background:transparent}

@keyframes vc-fade-in{from{opacity:0}}
@keyframes vc-fade-out{to{opacity:0}}
@keyframes vc-pop-in{from{opacity:0;transform:translateY(14px) scale(.955)}}
@keyframes vc-pop-out{to{opacity:0;transform:translateY(10px) scale(.97)}}
@keyframes vc-rise{from{opacity:0;transform:translateY(10px)}}
@keyframes vc-slide-in{from{opacity:0;transform:translateX(18px)}}
@keyframes vc-blur-in{from{-webkit-backdrop-filter:blur(0);backdrop-filter:blur(0);background:rgba(0,0,0,0)}}

.vc-mt8{margin-top:8px}.vc-mt16{margin-top:16px}.vc-mt20{margin-top:20px}.vc-mb8{margin-bottom:8px}.vc-mb16{margin-bottom:16px}.vc-mb20{margin-bottom:20px}
.vc-title{font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:${muted};margin:0 0 10px}
.vc-heading{font-size:22px;font-weight:700;letter-spacing:-.01em;color:${strong};margin:0 0 16px}
.vc-text{color:${text};margin:0}.vc-text-muted{color:${muted}}
.vc-divider{border:0;height:1px;background:linear-gradient(90deg,transparent,var(--vc-stroke-strong),transparent);margin:20px 0}
.vc-section{margin-bottom:28px}

.vc-button{font:inherit;font-weight:600;border:1px solid rgba(255,255,255,.16);border-radius:10px;padding:6px 16px;min-height:34px;cursor:pointer;color:#fff;
background:linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,0) 55%),${brand};
box-shadow:0 4px 14px color-mix(in srgb,${brand} 35%,transparent),inset 0 1px 0 rgba(255,255,255,.3);
display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:transform .25s ${SPRING},filter .2s,box-shadow .25s ${EASE},background-color .2s}
.vc-button:hover{filter:brightness(1.08);transform:translateY(-1px)}
.vc-button:active{transform:translateY(0) scale(.96);transition-duration:.08s}
.vc-button:disabled{opacity:.45;cursor:not-allowed;filter:none;transform:none}
.vc-button[data-variant=secondary]{background:var(--vc-glass-soft);color:${text};border-color:var(--vc-stroke);box-shadow:inset 0 1px 0 var(--vc-highlight)}
.vc-button[data-variant=secondary]:hover{background:var(--vc-glass-hover);border-color:var(--vc-stroke-strong)}
.vc-button[data-variant=danger]{background:linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,0) 55%),${danger};box-shadow:0 4px 14px color-mix(in srgb,${danger} 35%,transparent),inset 0 1px 0 rgba(255,255,255,.3)}
.vc-button[data-variant=ghost]{background:transparent;color:${text};border-color:transparent;box-shadow:none}
.vc-button[data-variant=ghost]:hover{background:var(--vc-glass-hover)}
.vc-button[data-size=small]{min-height:26px;padding:2px 10px;font-size:13px;border-radius:8px}

.vc-switch-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:4px 0}
.vc-switch{position:relative;flex:none;width:44px;height:26px;border-radius:13px;border:1px solid var(--vc-stroke);padding:0;cursor:pointer;
background:rgba(255,255,255,.1);box-shadow:inset 0 1px 3px rgba(0,0,0,.3);transition:background-color .3s ${EASE},border-color .3s,box-shadow .3s}
.vc-switch[aria-checked=true]{background:${positive};border-color:rgba(255,255,255,.25);box-shadow:inset 0 1px 3px rgba(0,0,0,.15),0 0 14px color-mix(in srgb,${positive} 45%,transparent)}
.theme-light .vc-root .vc-switch:not([aria-checked=true]){background:rgba(0,0,0,.16);border-color:rgba(0,0,0,.08)}
.vc-switch:disabled{opacity:.45;cursor:not-allowed}
.vc-switch::after{content:"";position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:10px;
background:radial-gradient(circle at 35% 30%,#fff,#e9eaee);box-shadow:0 2px 6px rgba(0,0,0,.35),inset 0 -1px 1px rgba(0,0,0,.08);
transition:transform .4s ${SPRING},width .25s ${EASE}}
.vc-switch[aria-checked=true]::after{transform:translateX(18px)}
.vc-switch:not(:disabled):active::after{width:26px}
.vc-switch[aria-checked=true]:not(:disabled):active::after{transform:translateX(12px)}

.vc-input,.vc-select,.vc-textarea{font:inherit;width:100%;color:${text};background:rgba(0,0,0,.22);border:1px solid var(--vc-stroke);border-radius:10px;padding:8px 12px;
box-shadow:inset 0 1px 2px rgba(0,0,0,.25);transition:border-color .2s,box-shadow .25s ${EASE},background-color .2s}
.theme-light .vc-root .vc-input,.theme-light .vc-root .vc-select,.theme-light .vc-root .vc-textarea{background:rgba(255,255,255,.55)}
.vc-input:hover,.vc-select:hover,.vc-textarea:hover{border-color:var(--vc-stroke-strong)}
.vc-input:focus,.vc-select:focus,.vc-textarea:focus{outline:none;border-color:color-mix(in srgb,${brand} 70%,white);box-shadow:0 0 0 3px color-mix(in srgb,${brand} 30%,transparent),inset 0 1px 2px rgba(0,0,0,.2)}
.vc-input[aria-invalid=true],.vc-textarea[aria-invalid=true]{border-color:${danger};box-shadow:0 0 0 3px color-mix(in srgb,${danger} 22%,transparent)}
.vc-select{width:auto;cursor:pointer;padding-right:30px}
.vc-select option{background:${tint};color:${text}}
.vc-textarea{font-family:${code};font-size:13px;min-height:320px;resize:vertical;tab-size:4}
.vc-slider{width:100%;accent-color:${brand}}
.vc-error{color:${danger};font-size:12px;margin-top:4px;animation:vc-rise .25s ${EASE}}
.vc-field{margin-bottom:16px}
.vc-field-label{display:block;font-weight:600;color:${strong};margin-bottom:6px}
.vc-field-help{color:${muted};font-size:13px;margin-top:4px}
.vc-tag{display:inline-block;font-size:10.5px;font-weight:700;letter-spacing:.03em;padding:2px 7px;border-radius:999px;background:var(--vc-glass-soft);border:1px solid var(--vc-stroke);color:${muted};text-transform:uppercase}
.vc-tag[data-kind=danger]{background:color-mix(in srgb,${danger} 85%,transparent);border-color:transparent;color:#fff}
.vc-tag[data-kind=warning]{background:color-mix(in srgb,${warning} 90%,transparent);border-color:transparent;color:#1a1a1a}
.vc-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-radius:14px;margin-bottom:16px;
background:linear-gradient(90deg,color-mix(in srgb,${warning} 18%,transparent),var(--vc-glass-soft));border:1px solid color-mix(in srgb,${warning} 40%,transparent);animation:vc-rise .35s ${EASE} both}

.vc-toolbar-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:18px}
.vc-toolbar-row .vc-input{flex:1;min-width:200px}
.vc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.vc-grid>*{animation:vc-rise .45s ${EASE} both}
${stagger}
.vc-card{position:relative;background:var(--vc-glass-soft);border:1px solid var(--vc-stroke);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:7px;
box-shadow:inset 0 1px 0 var(--vc-highlight);transition:transform .35s ${SPRING},border-color .25s,background-color .25s,box-shadow .35s ${EASE}}
.vc-card:hover{transform:translateY(-3px);background:var(--vc-glass-hover);border-color:var(--vc-stroke-strong);box-shadow:0 12px 30px rgba(0,0,0,.28),inset 0 1px 0 var(--vc-highlight)}
.vc-card[data-failed=true]{border-color:color-mix(in srgb,${danger} 70%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,${danger} 30%,transparent),inset 0 1px 0 var(--vc-highlight)}
.vc-card-head{display:flex;align-items:center;gap:8px}
.vc-card-name{font-weight:650;color:${strong};flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:0;font-size:15px}
.vc-card-desc{color:${muted};font-size:13px;margin:0;line-height:1.45}
.vc-card-meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px;color:${muted}}
.vc-card-tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:6px}
.vc-tag[data-kind=command]{text-transform:none;letter-spacing:0;font-family:${code}}

.vc-backdrop{position:fixed;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;
background:rgba(0,0,0,.38);-webkit-backdrop-filter:blur(6px) saturate(120%);backdrop-filter:blur(6px) saturate(120%);animation:vc-blur-in .3s ${EASE} both}
.vc-backdrop[data-closing=true]{animation:vc-fade-out .2s ease-in both}
.vc-modal{${glass()};border-radius:22px;width:min(980px,94vw);height:min(760px,90vh);display:flex;overflow:hidden;animation:vc-pop-in .42s ${SPRING} both}
.vc-backdrop[data-closing=true] .vc-modal{animation:vc-pop-out .2s ease-in both}
.vc-modal[data-size=small]{width:min(560px,94vw);height:auto;max-height:90vh;flex-direction:column}
.vc-nav{width:210px;flex:none;padding:18px 10px;display:flex;flex-direction:column;gap:2px;background:rgba(0,0,0,.12);border-right:1px solid var(--vc-stroke)}
.theme-light .vc-root .vc-nav{background:rgba(255,255,255,.25)}
.vc-nav-title{padding:0 12px 10px;font-size:13px;letter-spacing:.08em;background:linear-gradient(90deg,${strong},color-mix(in srgb,${brand} 70%,${strong}));-webkit-background-clip:text;background-clip:text;color:transparent}
.vc-nav-item{position:relative;font:inherit;font-weight:500;text-align:left;border:1px solid transparent;background:transparent;color:${muted};padding:9px 12px;border-radius:10px;cursor:pointer;
transition:background-color .25s ${EASE},color .2s,border-color .25s,transform .25s ${SPRING}}
.vc-nav-item:hover{background:var(--vc-glass-hover);color:${text};transform:translateX(2px)}
.vc-nav-item:active{transform:scale(.97)}
.vc-nav-item[aria-selected=true]{background:var(--vc-glass-hover);border-color:var(--vc-stroke);color:${strong};box-shadow:inset 0 1px 0 var(--vc-highlight)}
.vc-nav-item::before{content:"";position:absolute;left:-1px;top:25%;bottom:25%;width:3px;border-radius:3px;background:${brand};box-shadow:0 0 10px ${brand};transform:scaleY(0);transition:transform .35s ${SPRING}}
.vc-nav-item[aria-selected=true]::before{transform:scaleY(1)}
.vc-content{flex:1;overflow:auto;padding:26px 30px;position:relative}
.vc-tab-panel{animation:vc-slide-in .38s ${EASE} both}
.vc-modal-head{display:flex;align-items:center;justify-content:space-between;padding:18px 22px 0}
.vc-modal-body{overflow:auto;padding:16px 22px 22px}
.vc-close{position:absolute;top:16px;right:16px;width:32px;height:32px;padding:0!important;border-radius:16px!important;z-index:1;transition:transform .35s ${SPRING},background-color .2s!important}
.vc-close:hover{transform:rotate(90deg)}

.vc-dock{position:fixed;z-index:2147481000;display:flex;flex-direction:column;align-items:flex-end;gap:10px}
.vc-dock[data-corner=bottom-right]{right:16px;bottom:16px}.vc-dock[data-corner=bottom-left]{left:16px;bottom:16px;align-items:flex-start}
.vc-dock[data-corner=top-right]{right:16px;top:40px;flex-direction:column-reverse}.vc-dock[data-corner=top-left]{left:16px;top:40px;align-items:flex-start;flex-direction:column-reverse}
.vc-dock-buttons{display:flex;gap:4px;${glass("var(--vc-glass-strong)")};border-radius:16px;padding:5px;animation:vc-pop-in .5s ${SPRING} both}
.vc-icon-button{font:inherit;width:34px;height:34px;border:0;border-radius:11px;background:transparent;color:${text};cursor:pointer;display:flex;align-items:center;justify-content:center;
transition:background-color .2s,transform .3s ${SPRING},color .2s}
.vc-icon-button:hover{background:var(--vc-glass-hover);transform:translateY(-2px) scale(1.06);color:${strong}}
.vc-icon-button:active{transform:scale(.92);transition-duration:.08s}
.vc-icon-button[aria-expanded=true]{background:color-mix(in srgb,${brand} 35%,transparent);color:#fff}
.vc-icon-button svg{transition:transform .45s ${SPRING}}
.vc-icon-button[aria-label="Vantacord settings"]:hover svg{transform:rotate(60deg)}
.vc-dock-grip{cursor:grab;touch-action:none}.vc-dock-grip:active{cursor:grabbing}
.vc-popover{width:300px;max-height:min(480px,70vh);overflow:auto;${glass()};border-radius:18px;padding:12px;animation:vc-pop-in .36s ${SPRING} both}
.vc-dock[data-corner=bottom-right] .vc-popover{transform-origin:bottom right}.vc-dock[data-corner=bottom-left] .vc-popover{transform-origin:bottom left}
.vc-dock[data-corner=top-right] .vc-popover{transform-origin:top right}.vc-dock[data-corner=top-left] .vc-popover{transform-origin:top left}
.vc-popover[data-closing=true]{animation:vc-pop-out .18s ease-in both}
.vc-list{list-style:none;margin:0;padding:0}
.vc-list li{border-bottom:1px solid var(--vc-stroke);padding:2px 4px;border-radius:8px;transition:background-color .2s}
.vc-list li:hover{background:var(--vc-glass-soft)}
.vc-list li:last-child{border-bottom:0}
.vc-list li .vc-field{margin-bottom:0}
.vc-quick-row{display:flex;align-items:center;gap:4px}.vc-quick-row .vc-field{flex:1;min-width:0}
.vc-quick-options{margin:0 0 6px 10px;padding-left:8px;border-left:2px solid var(--vc-stroke)}
.vc-quick-options li{border-bottom:0}
.vc-pre{font-family:${code};font-size:12px;background:rgba(0,0,0,.25);border:1px solid var(--vc-stroke);border-radius:12px;padding:12px;white-space:pre-wrap;word-break:break-word;margin:0}
.vc-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.vc-root,.vc-root *,.vc-root *::before,.vc-root *::after{animation:none!important;transition:none!important}}
`;

let sheet: CSSStyleSheet | undefined;

/** Adds the UI styles to the page once. */
export function injectStyles(): void {
    if (sheet) return;
    sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
