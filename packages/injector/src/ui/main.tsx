// SPDX-License-Identifier: GPL-3.0-or-later

import "./styles.css";

import { createRoot } from "react-dom/client";

import { App } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
if (typeof window.vantacord === "undefined") {
    // The preload bridge failed; the details are in the injector log.
    root.textContent =
        "The injector could not start its interface. Check logs/injector.log in the Vantacord data folder.";
} else {
    createRoot(root).render(<App />);
}
