/*
Copyright 2026 Qing PC contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/* Qing PC · Element 主题下的通用面板控件 */

import "./qing.css";
import { _t } from "../languageHandler";
import React from "react";
import { Heading } from "@vector-im/compound-web";
import { palette } from "./theme";

export const PageHeader: React.FC<{
    title: string;
    subtitle?: string;
    right?: React.ReactNode;
    onBack?: () => void;
}> = ({ title, subtitle, right, onBack }): React.ReactNode => {
    const p = palette();
    return (
        <div
            className="mx_QingShell_header"
            style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "18px 24px 14px",
                borderBottom: `1px solid ${p.divider}`,
                marginBottom: 12,
                flexShrink: 0,
            }}
        >
            {onBack && (
                <button
                    type="button"
                    className="qing-icon-btn"
                    onClick={onBack}
                    title={_t("qing|text_572cf45b")}
                    aria-label={_t("qing|text_572cf45b")}
                >
                    ←
                </button>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
                <Heading as="h1" size="md" style={{ color: p.text, fontSize: 20, lineHeight: "26px", fontWeight: 600 }}>
                    {title}
                </Heading>
                {subtitle && (
                    <div style={{ fontSize: 12.5, lineHeight: "18px", color: p.textDim, marginTop: 2 }}>{subtitle}</div>
                )}
            </div>
            {right && (
                <div className="mx_QingShell_headerActions" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {right}
                </div>
            )}
        </div>
    );
};

export const Button: React.FC<{
    "children": React.ReactNode;
    "onClick"?: React.MouseEventHandler<HTMLButtonElement>;
    "disabled"?: boolean;
    "variant"?: "primary" | "ghost" | "danger";
    "size"?: "md" | "sm";
    "title"?: string;
    "aria-label"?: string;
    "style"?: React.CSSProperties;
}> = ({
    children,
    onClick,
    disabled,
    variant = "ghost",
    size = "md",
    title,
    "aria-label": ariaLabel,
    style,
}): React.ReactNode => {
    const classes = [
        "qing-btn",
        variant === "primary" ? "qing-btn--primary" : "",
        variant === "danger" ? "qing-btn--danger" : "",
        size === "sm" ? "qing-btn--sm" : "",
    ]
        .filter(Boolean)
        .join(" ");
    return (
        <button
            type="button"
            className={classes}
            title={title}
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={onClick}
            style={style}
        >
            {children}
        </button>
    );
};

export const Pill: React.FC<{
    label: string;
    active: boolean;
    onClick: () => void;
}> = ({ label, active, onClick }): React.ReactNode => (
    <button type="button" className="qing-pill" onClick={onClick} aria-pressed={active}>
        {label}
    </button>
);

export const SegmentedControl: React.FC<{
    items: { id: string; label: string }[];
    value: string;
    onChange: (id: string) => void;
    style?: React.CSSProperties;
}> = ({ items, value, onChange, style }): React.ReactNode => (
    <div className="qing-segmented" role="group" style={style}>
        {items.map((item) => {
            const active = item.id === value;
            return (
                <button
                    key={item.id}
                    type="button"
                    className="qing-segmented-item"
                    aria-pressed={active}
                    onClick={() => onChange(item.id)}
                >
                    {item.label}
                </button>
            );
        })}
    </div>
);

export const SearchInput: React.FC<{
    "value": string;
    "onChange": (value: string) => void;
    "placeholder"?: string;
    "aria-label"?: string;
    "style"?: React.CSSProperties;
}> = ({ value, onChange, placeholder, "aria-label": ariaLabel, style }): React.ReactNode => (
    <input
        type="search"
        className="qing-input qing-input--search"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        style={style}
    />
);

export const Switch: React.FC<{
    "checked": boolean;
    "onChange": (checked: boolean) => void;
    "aria-label"?: string;
    "disabled"?: boolean;
}> = ({ checked, onChange, "aria-label": ariaLabel, disabled }): React.ReactNode => (
    <button
        type="button"
        role="switch"
        className="qing-switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => onChange(!checked)}
    >
        <span className="qing-switch-thumb" />
    </button>
);

export const Card: React.FC<{
    "children": React.ReactNode;
    "onClick"?: () => void;
    "style"?: React.CSSProperties;
    "aria-expanded"?: boolean;
}> = ({ children, onClick, style, "aria-expanded": ariaExpanded }): React.ReactNode => (
    <div
        role={onClick ? "button" : undefined}
        tabIndex={onClick ? 0 : undefined}
        aria-expanded={ariaExpanded}
        className={onClick ? "qing-card qing-card--interactive" : "qing-card"}
        onKeyDown={(event) => {
            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                event.currentTarget.click();
            }
        }}
        onClick={(event) => {
            const target = event.target as HTMLElement;
            if (target !== event.currentTarget && target.closest("button, input, select, textarea, a")) return;
            onClick?.();
        }}
        style={style}
    >
        {children}
    </div>
);

export const SectionHeader: React.FC<{
    title: string;
    meta?: string;
    right?: React.ReactNode;
    style?: React.CSSProperties;
}> = ({ title, meta, right, style }): React.ReactNode => {
    const p = palette();
    return (
        <div
            style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 10,
                flexWrap: "wrap",
                ...style,
            }}
        >
            <span style={{ fontSize: 13.5, fontWeight: 600, color: p.text }}>{title}</span>
            {meta && <span style={{ fontSize: 12, color: p.textDim }}>{meta}</span>}
            {right && <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>{right}</span>}
        </div>
    );
};

export const StatTile: React.FC<{
    label: string;
    value: string;
    sub?: string;
    accent?: boolean;
}> = ({ label, value, sub, accent }): React.ReactNode => {
    const p = palette();
    return (
        <div
            className="qing-card"
            style={{
                flex: "1 1 140px",
                minWidth: 0,
                padding: "12px 14px",
            }}
        >
            <div style={{ fontSize: 11.5, color: p.textDim, fontWeight: 500 }}>{label}</div>
            <div
                style={{
                    fontSize: 20,
                    fontWeight: 600,
                    color: accent ? p.accent : p.text,
                    marginTop: 4,
                    lineHeight: 1.2,
                }}
            >
                {value}
            </div>
            {sub && (
                <div
                    style={{
                        fontSize: 11.5,
                        color: p.textDim,
                        marginTop: 4,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                    }}
                >
                    {sub}
                </div>
            )}
        </div>
    );
};

export const Scroll: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({
    children,
    style,
}): React.ReactNode => (
    <div
        className="mx_QingShell_scroll"
        style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 24px 32px", ...style }}
    >
        <div className="mx_QingShell_content">{children}</div>
    </div>
);

export const Spinner: React.FC<{ size?: number }> = ({ size = 20 }): React.ReactNode => (
    <div className="qing-spinner" style={{ width: size, height: size }} aria-hidden="true" />
);

export const Loading: React.FC<{ label?: string }> = ({ label = _t("qing|text_4927a53b") }): React.ReactNode => {
    const p = palette();
    return (
        <div
            role="status"
            style={{
                padding: "48px 24px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
                color: p.textDim,
                fontSize: 13,
            }}
        >
            <Spinner />
            <span>{label}</span>
        </div>
    );
};

export const ErrorBox: React.FC<{ message: string; onRetry?: () => void }> = ({
    message,
    onRetry,
}): React.ReactNode => {
    const p = palette();
    return (
        <div
            style={{
                margin: "12px 0",
                padding: "14px 16px",
                borderRadius: 12,
                background: p.dangerSoft,
                border: `1px solid ${p.danger}`,
            }}
        >
            <div
                role="alert"
                style={{
                    color: p.danger,
                    fontSize: 13,
                    fontWeight: 500,
                    lineHeight: 1.55,
                    wordBreak: "break-word",
                }}
            >
                {message}
            </div>
            {onRetry && (
                <div style={{ marginTop: 10 }}>
                    <Button size="sm" onClick={onRetry}>
                        {_t("qing|text_b8784c8d")}
                    </Button>
                </div>
            )}
        </div>
    );
};

export const Empty: React.FC<{ text: string }> = ({ text }): React.ReactNode => {
    const p = palette();
    return (
        <div
            style={{
                padding: "48px 24px",
                textAlign: "center",
                color: p.textDim,
                fontSize: 13.5,
                lineHeight: 1.6,
            }}
        >
            <div
                aria-hidden="true"
                style={{
                    width: 36,
                    height: 36,
                    margin: "0 auto 10px",
                    borderRadius: 10,
                    background: p.bgAlt,
                    border: `1px solid ${p.divider}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 15,
                    color: p.textTertiary,
                }}
            >
                ○
            </div>
            {text}
        </div>
    );
};
