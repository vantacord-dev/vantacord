// SPDX-License-Identifier: GPL-3.0-or-later

// Toasts are Vantacord's own DOM, not Discord's internal toaster: they keep working when Discord's
// code changes, and can show messages before Discord's modules have loaded.

export type ToastType = "info" | "success" | "failure";

export interface ToastOptions {
    type?: ToastType;
    /** Milliseconds before it hides itself. 0 keeps it until clicked. Default 4000. */
    duration?: number;
}

export interface ToastHandle {
    dismiss(): void;
}

const MAX_VISIBLE = 5;
const CONTAINER_ID = "vantacord-toasts";

const CSS = `
#${CONTAINER_ID}{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483000;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none}
#${CONTAINER_ID} .vc-toast{pointer-events:auto;cursor:pointer;max-width:min(480px,90vw);padding:10px 16px;border-radius:8px;font:500 14px/1.4 var(--font-primary,sans-serif);color:#fff;background:#2b2d31;box-shadow:0 8px 16px rgba(0,0,0,.24);border-left:4px solid #5865f2;opacity:1;transition:opacity .2s}
#${CONTAINER_ID} .vc-toast[data-type=success]{border-left-color:#23a55a}
#${CONTAINER_ID} .vc-toast[data-type=failure]{border-left-color:#f23f43}
#${CONTAINER_ID} .vc-toast.vc-hiding{opacity:0}
@media (prefers-reduced-motion:reduce){#${CONTAINER_ID} .vc-toast{transition:none}}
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
    toast.addEventListener("click", dismiss);
    if (duration > 0) timer = setTimeout(dismiss, duration);
    return { dismiss };
}
