// SPDX-License-Identifier: GPL-3.0-or-later

// Toasts are Vantacord's own DOM, not Discord's internal toaster: they keep working when Discord's
// code changes, and can show messages before Discord's modules have loaded.

export type ToastType = "info" | "success" | "failure";

export interface ToastOptions {
    type?: ToastType;
    /** Milliseconds before it hides itself. 0 keeps it until clicked. Default 4000. */
    duration?: number;
    /** Runs when the toast is clicked, before it hides. */
    onClick?: () => void;
}

export interface ToastHandle {
    dismiss(): void;
}

const MAX_VISIBLE = 5;
const CONTAINER_ID = "vantacord-toasts";

// Frosted glass like the rest of Vantacord's UI (see styles/index.ts), kept here so toasts work before it loads.
const CSS = `
#${CONTAINER_ID}{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483000;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none}
#${CONTAINER_ID} .vc-toast{pointer-events:auto;cursor:pointer;max-width:min(480px,90vw);display:flex;align-items:center;gap:10px;padding:10px 18px 10px 14px;border-radius:14px;
font:500 14px/1.4 var(--font-primary,sans-serif);color:#fff;
background:linear-gradient(135deg,rgba(255,255,255,.14),rgba(255,255,255,.03)),rgba(24,25,28,.62);
-webkit-backdrop-filter:blur(22px) saturate(170%);backdrop-filter:blur(22px) saturate(170%);
border:1px solid rgba(255,255,255,.16);box-shadow:0 14px 36px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.22);
animation:vc-toast-in .45s cubic-bezier(.34,1.56,.64,1) both;transition:opacity .2s,transform .2s ease-in}
#${CONTAINER_ID} .vc-toast::before{content:"";flex:none;width:8px;height:8px;border-radius:4px;background:#5865f2;box-shadow:0 0 10px #5865f2}
#${CONTAINER_ID} .vc-toast[data-type=success]::before{background:#23a55a;box-shadow:0 0 10px #23a55a}
#${CONTAINER_ID} .vc-toast[data-type=failure]::before{background:#f23f43;box-shadow:0 0 10px #f23f43}
#${CONTAINER_ID} .vc-toast:hover{transform:translateY(-2px)}
#${CONTAINER_ID} .vc-toast.vc-hiding{opacity:0;transform:translateY(10px) scale(.96)}
@keyframes vc-toast-in{from{opacity:0;transform:translateY(18px) scale(.94)}}
@media (prefers-reduced-motion:reduce){#${CONTAINER_ID} .vc-toast{transition:none;animation:none}}
`;

let sheet: CSSStyleSheet | undefined;

function container(): HTMLElement {
    const existing = document.getElementById(CONTAINER_ID);
    if (existing) return existing;
    if (!sheet) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
    const root = document.createElement("div");
    root.id = CONTAINER_ID;
    // Announced by screen readers without moving focus.
    root.setAttribute("role", "status");
    root.setAttribute("aria-live", "polite");
    (document.body ?? document.documentElement).appendChild(root);
    return root;
}

export function showToast(message: string, options: ToastOptions = {}): ToastHandle {
    const type = options.type ?? "info";
    const duration = options.duration ?? 4000;
    const root = container();
    while (root.childElementCount >= MAX_VISIBLE) root.firstElementChild?.remove();

    const toast = document.createElement("div");
    toast.className = "vc-toast";
    toast.dataset["type"] = type;
    toast.textContent = message;
    root.appendChild(toast);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const dismiss = () => {
        clearTimeout(timer);
        if (!toast.isConnected) return;
        toast.classList.add("vc-hiding");
        setTimeout(() => toast.remove(), 200);
    };
    toast.addEventListener("click", () => {
        try {
            options.onClick?.();
        } finally {
            dismiss();
        }
    });
    if (duration > 0) timer = setTimeout(dismiss, duration);
    return { dismiss };
}
