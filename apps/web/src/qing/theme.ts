/*
Copyright 2026 Qing PC contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** Semantic Qing design tokens backed by CSS custom properties in qing.css. */
export const QING = {
    railWidth: 64,
    accent: "var(--qing-brand-accent)",
    accentFill: "var(--qing-brand-accent-fill)",
    accentSoft: "var(--qing-brand-accent-soft)",
    bg: "var(--qing-surface-canvas)",
    bgAlt: "var(--qing-surface-card)",
    bgElevated: "var(--qing-surface-elevated)",
    border: "var(--qing-border-default)",
    divider: "var(--qing-border-subtle)",
    text: "var(--qing-text-primary)",
    textDim: "var(--qing-text-secondary)",
    textTertiary: "var(--qing-text-tertiary)",
    success: "var(--qing-signal-success)",
    successSoft: "var(--qing-signal-success-soft)",
    warning: "var(--qing-signal-warning)",
    warningSoft: "var(--qing-signal-warning-soft)",
    danger: "var(--qing-signal-danger)",
    dangerSoft: "var(--qing-signal-danger-soft)",
};

/** CSS variables update mounted panels when Element changes theme. */
export function palette(): typeof QING {
    return QING;
}
