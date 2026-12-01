/*
Copyright 2026 Qing PC contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/* Qing PC · 用量统计（同步手机端 1.21.33，数据来自 /usage/summary，不展示金额） */

import { _t } from "../../languageHandler";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { hub } from "../hub";
import { loadPersonas, type Persona } from "../PersonaPicker";
import { Button, Card, ErrorBox, Loading, PageHeader, Scroll } from "../ui";
import { palette } from "../theme";

interface UsageBucket {
    bucket: string;
    calls?: number;
    input_tokens?: number;
    output_tokens?: number;
}

interface UsageModel {
    model?: string;
    provider?: string;
    host?: string;
    calls?: number;
    input_tokens?: number;
    output_tokens?: number;
    cache_read_tokens?: number;
    reasoning_tokens?: number;
}

interface UsageProvider {
    provider?: string;
    host?: string;
    calls?: number;
    input_tokens?: number;
    output_tokens?: number;
}

const CHART_PALETTE = ["#4C7DF0", "#57A773", "#C4873B", "#9A6FD0", "#D06A6A", "#3FA9A0", "#8A8F98"];

function num(v: unknown): number {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    if (typeof v === "string") {
        const parsed = Number.parseFloat(v);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}

function formatTokens(v: unknown): string {
    const x = num(v);
    if (x >= 1e9) return `${(x / 1e9).toFixed(2)}B`;
    if (x >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
    if (x >= 1e3) return `${(x / 1e3).toFixed(1)}K`;
    return `${Math.round(x)}`;
}

function providerLabel(provider?: string, host?: string): string {
    const prov = provider || "custom";
    return host ? `${prov} · ${host}` : prov;
}

function axisLabel(bucket: string, index: number, total: number): string | null {
    if (total <= 1) return null;
    if (index !== 0 && index !== Math.floor(total / 2) && index !== total - 1) return null;
    if (bucket.length >= 13 && bucket.includes(":")) {
        const hh = bucket.slice(11, 13);
        const parsed = Number.parseInt(hh, 10);
        return _t("qing|usage_hour_suffix", { v0: Number.isNaN(parsed) ? hh : String(parsed) });
    }
    const parts = bucket.split("-");
    if (parts.length === 3) {
        const m = Number.parseInt(parts[1], 10);
        const d = Number.parseInt(parts[2], 10);
        return `${Number.isNaN(m) ? parts[1] : m}/${Number.isNaN(d) ? parts[2] : d}`;
    }
    return bucket;
}

const Stat: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }): React.ReactNode => {
    const p = palette();
    return (
        <div
            style={{
                flex: "1 1 130px",
                minWidth: 0,
                padding: "12px 14px",
                borderRadius: 10,
                background: p.bgAlt,
                border: `1px solid ${p.border}`,
            }}
        >
            <div style={{ fontSize: 11.5, color: p.textDim }}>{label}</div>
            <div style={{ fontSize: 19, fontWeight: 600, color: p.text, marginTop: 2 }}>{value}</div>
            {sub && (
                <div
                    style={{
                        fontSize: 11,
                        color: p.textDim,
                        marginTop: 2,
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

const TrendChart: React.FC<{
    buckets: UsageBucket[];
    values: number[];
    tokenAxis: boolean;
    height?: number;
}> = ({ buckets, values, tokenAxis, height = 136 }): React.ReactNode => {
    const p = palette();
    const gradId = useId();
    if (values.length === 0) {
        return (
            <div
                style={{
                    height,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 12,
                    color: p.textDim,
                }}
            >
                {_t("qing|usage_no_data")}
            </div>
        );
    }

    const maxV = Math.max(...values);
    const top = maxV <= 0 ? 1 : maxV * 1.15;
    const W = 320;
    const H = 100;
    const xAt = (i: number): number => (values.length === 1 ? W / 2 : (i / (values.length - 1)) * W);
    const yAt = (v: number): number => H - 6 - (Math.max(0, v) / top) * (H - 14);

    const points = values.map((v, i) => ({
        x: xAt(i),
        y: yAt(v),
        key: buckets[i]?.bucket ?? String(xAt(i)),
    }));
    const linePath =
        points.length === 1
            ? `M0,${points[0].y.toFixed(2)} L${W},${points[0].y.toFixed(2)}`
            : points.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`).join(" ");
    const areaPath =
        points.length === 1
            ? `M0,${points[0].y.toFixed(2)} L${W},${points[0].y.toFixed(2)} L${W},${H} L0,${H} Z`
            : `${linePath} L${points[points.length - 1].x.toFixed(2)},${H} L${points[0].x.toFixed(2)},${H} Z`;

    const axisMax = tokenAxis || maxV >= 1000 ? formatTokens(maxV) : String(Math.round(maxV));
    const labels = buckets
        .map((b, i) => {
            const text = axisLabel(b.bucket ?? "", i, buckets.length);
            return text ? { key: b.bucket ?? text, text } : null;
        })
        .filter((lbl): lbl is { key: string; text: string } => lbl !== null);

    return (
        <div>
            <div style={{ position: "relative", height }}>
                <span
                    style={{
                        position: "absolute",
                        left: 2,
                        top: 0,
                        fontSize: 10,
                        color: p.textDim,
                        pointerEvents: "none",
                    }}
                >
                    {axisMax}
                </span>
                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    preserveAspectRatio="none"
                    style={{ width: "100%", height: height - 18, display: "block" }}
                >
                    <defs>
                        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={p.accent} stopOpacity="0.28" />
                            <stop offset="100%" stopColor={p.accent} stopOpacity="0.02" />
                        </linearGradient>
                    </defs>
                    <line
                        x1="0"
                        y1={H * 0.33}
                        x2={W}
                        y2={H * 0.33}
                        stroke={p.divider}
                        strokeWidth="0.6"
                        strokeDasharray="3 3"
                        vectorEffect="non-scaling-stroke"
                    />
                    <line
                        x1="0"
                        y1={H * 0.66}
                        x2={W}
                        y2={H * 0.66}
                        stroke={p.divider}
                        strokeWidth="0.6"
                        strokeDasharray="3 3"
                        vectorEffect="non-scaling-stroke"
                    />
                    <path d={areaPath} fill={`url(#${gradId})`} />
                    <path
                        d={linePath}
                        fill="none"
                        stroke={p.accent}
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                    />
                    {values.length <= 12 &&
                        points.map((pt) => (
                            <circle key={pt.key} cx={pt.x} cy={pt.y} r="2.6" fill={p.accent} stroke="none" />
                        ))}
                </svg>
                {labels.length > 0 && (
                    <div
                        style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: 10,
                            color: p.textDim,
                            marginTop: 2,
                        }}
                    >
                        {labels.map((lbl) => (
                            <span key={lbl.key}>{lbl.text}</span>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

const ProviderPie: React.FC<{ providers: UsageProvider[] }> = ({ providers }): React.ReactNode => {
    const p = palette();
    const totalTokens = providers.reduce((s, item) => s + num(item.input_tokens) + num(item.output_tokens), 0);
    const byTokens = totalTokens > 0;
    const items = providers
        .map((item) => {
            const tokens = num(item.input_tokens) + num(item.output_tokens);
            return {
                label: providerLabel(item.provider, item.host),
                value: byTokens ? tokens : num(item.calls),
            };
        })
        .filter((item) => item.value > 0);

    if (items.length === 0) {
        return <div style={{ fontSize: 12, color: p.textDim }}>{_t("qing|usage_no_records")}</div>;
    }

    const sum = items.reduce((s, item) => s + item.value, 0);
    const radius = 34;
    const circumference = 2 * Math.PI * radius;
    const segments = items.reduce<Array<{ label: string; color: string; segLen: number; dashOffset: number }>>(
        (acc, item, i) => {
            const prevOffset = acc.length > 0 ? -acc[acc.length - 1].dashOffset + acc[acc.length - 1].segLen : 0;
            const segLen = (item.value / sum) * circumference;
            acc.push({
                label: item.label,
                color: CHART_PALETTE[i % CHART_PALETTE.length],
                segLen,
                dashOffset: -prevOffset,
            });
            return acc;
        },
        [],
    );

    return (
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <svg width="112" height="112" viewBox="0 0 100 100" aria-label={_t("qing|usage_provider_share")}>
                <g transform="rotate(-90 50 50)">
                    {segments.map((seg) => (
                        <circle
                            key={seg.label}
                            cx="50"
                            cy="50"
                            r={radius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="18"
                            strokeDasharray={`${Math.max(0, seg.segLen - 1.5)} ${circumference}`}
                            strokeDashoffset={seg.dashOffset}
                        />
                    ))}
                </g>
            </svg>
            <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                {items.map((item, i) => (
                    <div
                        key={item.label}
                        style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            marginBottom: 6,
                            fontSize: 12,
                        }}
                    >
                        <span
                            style={{
                                width: 8,
                                height: 8,
                                borderRadius: 2,
                                background: CHART_PALETTE[i % CHART_PALETTE.length],
                                flexShrink: 0,
                            }}
                        />
                        <span
                            style={{
                                flex: 1,
                                minWidth: 0,
                                color: p.text,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                            }}
                        >
                            {item.label}
                        </span>
                        <span style={{ color: p.textDim, flexShrink: 0 }}>{Math.round((item.value / sum) * 100)}%</span>
                    </div>
                ))}
                <div style={{ fontSize: 11, color: p.textDim, marginTop: 4 }}>
                    {byTokens ? _t("qing|usage_by_tokens") : _t("qing|usage_by_calls_fallback")}
                </div>
            </div>
        </div>
    );
};

export const UsagePage: React.FC<{ onBack?: () => void }> = ({ onBack }): React.ReactNode => {
    const generation = useRef(0);
    const [range, setRange] = useState("today");
    const [persona, setPersona] = useState("all");
    const [includeAux, setIncludeAux] = useState(true);
    const [personas, setPersonas] = useState<Persona[]>([]);
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tick, setTick] = useState(0);
    const [selectedModel, setSelectedModel] = useState<UsageModel | null>(null);
    const p = palette();

    useEffect(() => {
        let alive = true;
        void loadPersonas().then((list) => {
            if (alive) setPersonas(list);
        });
        return () => {
            alive = false;
        };
    }, []);

    const load = useCallback(async () => {
        const id = ++generation.current;
        setLoading(true);
        setError(null);
        try {
            const response = await hub.usageSummary(range, persona, includeAux);
            if (id === generation.current) setData(response);
        } catch (e) {
            if (id === generation.current) setError((e as Error).message);
        }
        if (id === generation.current) setLoading(false);
    }, [range, persona, includeAux]);

    useEffect(() => {
        void load();
        return () => {
            // This counter prevents stale ranges/filters replacing the current selection.
            // oxlint-disable-next-line react-hooks/exhaustive-deps
            generation.current++;
        };
    }, [load, tick]);

    useEffect(() => {
        if (!selectedModel) return;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === "Escape") setSelectedModel(null);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [selectedModel]);

    const headerRight = (
        <>
            {personas.length > 0 && (
                <select
                    aria-label={_t("qing|usage_persona_filter")}
                    value={persona}
                    onChange={(event) => setPersona(event.target.value)}
                >
                    <option value="all">{_t("qing|usage_all_personas")}</option>
                    {personas.map((item) => (
                        <option key={item.id} value={item.id}>
                            {item.label}
                        </option>
                    ))}
                </select>
            )}
            <select
                aria-label={_t("qing|text_45d97824")}
                value={range}
                onChange={(event) => setRange(event.target.value)}
            >
                <option value="today">{_t("qing|text_5c9cf5e0")}</option>
                <option value="7d">{_t("qing|text_38eefacb")}</option>
                <option value="30d">{_t("qing|text_84ad2952")}</option>
            </select>
            <Button onClick={() => setTick((t) => t + 1)}>{_t("qing|text_aee88743")}</Button>
        </>
    );

    if (loading) {
        return (
            <>
                <PageHeader title={_t("qing|text_42723e8b")} onBack={onBack} right={headerRight} />
                <Loading />
            </>
        );
    }
    if (error) {
        return (
            <>
                <PageHeader title={_t("qing|text_42723e8b")} onBack={onBack} right={headerRight} />
                <div style={{ padding: "0 24px" }}>
                    <ErrorBox message={error} onRetry={() => setTick((t) => t + 1)} />
                </div>
            </>
        );
    }

    const totals = data?.totals || {};
    const byModel: UsageModel[] = Array.isArray(data?.by_model) ? data.by_model : [];
    const byProvider: UsageProvider[] = Array.isArray(data?.by_provider) ? data.by_provider : [];
    const buckets: UsageBucket[] = Array.isArray(data?.buckets) ? data.buckets : [];

    const calls = num(totals.calls);
    const tin = num(totals.input_tokens);
    const tout = num(totals.output_tokens);
    const cache = num(totals.cache_read_tokens);
    const reason = num(totals.reasoning_tokens);
    const cacheRate = tin + cache > 0 ? (cache / (tin + cache)) * 100 : 0;
    const reasonRate = tout > 0 ? (reason / tout) * 100 : 0;

    const tokenSeries = buckets.map((b) => num(b.input_tokens) + num(b.output_tokens));
    const callSeries = buckets.map((b) => num(b.calls));
    const resLabel = data?.resolution === "hour" ? _t("qing|usage_by_hour") : _t("qing|usage_by_day");

    const selectedModelName = selectedModel ? selectedModel.model || _t("qing|text_4d8c1c5b") : "";
    const selectedRawSeries: UsageBucket[] =
        selectedModel && Array.isArray(data?.model_buckets?.[selectedModelName])
            ? data.model_buckets[selectedModelName]
            : [];
    const selectedByBucket = new Map<string, UsageBucket>();
    for (const entry of selectedRawSeries) {
        selectedByBucket.set(entry.bucket ?? "", entry);
    }
    const selectedTokenSeries = buckets.map((b) => {
        const hit = selectedByBucket.get(b.bucket ?? "");
        return num(hit?.input_tokens) + num(hit?.output_tokens);
    });
    const selectedCallSeries = buckets.map((b) => num(selectedByBucket.get(b.bucket ?? "")?.calls));

    return (
        <>
            <PageHeader
                onBack={onBack}
                title={_t("qing|text_42723e8b")}
                subtitle={[
                    data?.range
                        ? _t("qing|text_3d954408", { v0: `${data.range}`.replace("d", _t("qing|text_4ce3054e")) })
                        : null,
                    data?.since,
                ]
                    .filter(Boolean)
                    .join(" · ")}
                right={headerRight}
            />
            <Scroll>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
                    <Stat
                        label={_t("qing|text_aaf803e2")}
                        value={`${Math.round(calls)}`}
                        sub={_t("qing|usage_calls_unit")}
                    />
                    <Stat
                        label="Tokens"
                        value={formatTokens(tin + tout)}
                        sub={_t("qing|usage_in_out", { v0: formatTokens(tin), v1: formatTokens(tout) })}
                    />
                    <Stat
                        label={_t("qing|usage_cache_hit")}
                        value={`${cacheRate.toFixed(0)}%`}
                        sub={_t("qing|usage_cache_read", { v0: formatTokens(cache) })}
                    />
                    <Stat
                        label={_t("qing|usage_reasoning_tokens")}
                        value={formatTokens(reason)}
                        sub={_t("qing|usage_reasoning_share", { v0: reasonRate.toFixed(0) })}
                    />
                </div>

                <div
                    style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 8,
                    }}
                >
                    <span style={{ fontSize: 13, fontWeight: 600, color: p.text }}>{_t("qing|usage_trend")}</span>
                    <span style={{ fontSize: 11.5, color: p.textDim }}>{resLabel}</span>
                </div>
                <Card style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: p.textDim, marginBottom: 4 }}>
                        {_t("qing|usage_tokens_io")}
                    </div>
                    <TrendChart buckets={buckets} values={tokenSeries} tokenAxis height={140} />
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: p.textDim, margin: "14px 0 4px" }}>
                        {_t("qing|usage_calls_count")}
                    </div>
                    <TrendChart buckets={buckets} values={callSeries} tokenAxis={false} height={120} />
                    <div style={{ fontSize: 11, color: p.textDim, marginTop: 8 }}>{_t("qing|usage_trend_note")}</div>
                </Card>

                <div style={{ fontSize: 13, fontWeight: 600, color: p.text, marginBottom: 8 }}>
                    {_t("qing|usage_provider_share")}
                </div>
                <Card style={{ marginBottom: 16 }}>
                    <ProviderPie providers={byProvider} />
                </Card>

                <div
                    style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 8,
                    }}
                >
                    <span style={{ fontSize: 13, fontWeight: 600, color: p.text }}>
                        {_t("qing|usage_model_details")}
                    </span>
                    <label
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 12,
                            color: p.textDim,
                            cursor: "pointer",
                        }}
                    >
                        <span>{_t("qing|usage_include_aux")}</span>
                        <input
                            type="checkbox"
                            role="switch"
                            aria-checked={includeAux}
                            aria-label={_t("qing|usage_include_aux")}
                            checked={includeAux}
                            onChange={(event) => setIncludeAux(event.target.checked)}
                        />
                    </label>
                </div>
                <Card style={{ padding: "8px 12px", marginBottom: 8 }}>
                    {byModel.length === 0 ? (
                        <div style={{ fontSize: 12, color: p.textDim, padding: "6px 2px" }}>
                            {_t("qing|usage_no_data")}
                        </div>
                    ) : (
                        byModel.map((m, i) => {
                            const totalTokens = num(m.input_tokens) + num(m.output_tokens);
                            const provText = providerLabel(m.provider, m.host);
                            return (
                                <button
                                    key={`${m.model ?? i}-${m.provider ?? ""}-${m.host ?? ""}`}
                                    type="button"
                                    onClick={() => setSelectedModel(m)}
                                    style={{
                                        display: "block",
                                        width: "100%",
                                        textAlign: "left",
                                        background: "transparent",
                                        border: "none",
                                        borderTop: i > 0 ? `1px solid ${p.divider}` : "none",
                                        padding: "8px 4px",
                                        cursor: "pointer",
                                    }}
                                >
                                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                        <span
                                            style={{
                                                flex: 1,
                                                minWidth: 0,
                                                fontSize: 13,
                                                fontWeight: 600,
                                                color: p.text,
                                                overflow: "hidden",
                                                textOverflow: "ellipsis",
                                                whiteSpace: "nowrap",
                                            }}
                                        >
                                            {m.model || _t("qing|text_4d8c1c5b")}
                                        </span>
                                        <span style={{ fontSize: 12, color: p.textDim, flexShrink: 0 }}>
                                            {formatTokens(totalTokens)} ›
                                        </span>
                                    </div>
                                    <div
                                        style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 6,
                                            marginTop: 4,
                                            flexWrap: "wrap",
                                        }}
                                    >
                                        <span
                                            style={{
                                                fontSize: 10.5,
                                                padding: "1px 6px",
                                                borderRadius: 4,
                                                background: p.accentSoft,
                                                color: p.accent,
                                            }}
                                        >
                                            {provText}
                                        </span>
                                        <span style={{ fontSize: 11, color: p.textDim }}>
                                            {_t("qing|usage_model_row_summary", {
                                                v0: String(Math.round(num(m.calls))),
                                                v1: formatTokens(m.input_tokens),
                                                v2: formatTokens(m.output_tokens),
                                                v3: formatTokens(m.cache_read_tokens),
                                            })}
                                        </span>
                                    </div>
                                </button>
                            );
                        })
                    )}
                </Card>
                <div style={{ fontSize: 11, color: p.textDim }}>{_t("qing|usage_model_hint")}</div>
            </Scroll>

            {selectedModel && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={selectedModelName}
                    onClick={(event) => {
                        if (event.target === event.currentTarget) setSelectedModel(null);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === "Escape") setSelectedModel(null);
                    }}
                    style={{
                        position: "fixed",
                        inset: 0,
                        background: "rgba(0, 0, 0, 0.45)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: 20,
                        zIndex: 4000,
                    }}
                >
                    <div
                        style={{
                            width: "100%",
                            maxWidth: 520,
                            maxHeight: "90vh",
                            overflowY: "auto",
                            borderRadius: 12,
                            background: p.bg,
                            border: `1px solid ${p.border}`,
                            padding: 20,
                            boxSizing: "border-box",
                        }}
                    >
                        <div
                            style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "flex-start",
                                gap: 12,
                                marginBottom: 14,
                            }}
                        >
                            <div style={{ minWidth: 0 }}>
                                <div
                                    style={{
                                        fontSize: 15,
                                        fontWeight: 600,
                                        color: p.text,
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap",
                                    }}
                                >
                                    {selectedModelName}
                                </div>
                                <div style={{ fontSize: 12, color: p.textDim, marginTop: 2 }}>
                                    {`${providerLabel(selectedModel.provider, selectedModel.host)} · ${resLabel}`}
                                </div>
                            </div>
                            <Button onClick={() => setSelectedModel(null)}>{_t("qing|usage_close")}</Button>
                        </div>

                        <div style={{ fontSize: 11.5, fontWeight: 600, color: p.textDim, marginBottom: 4 }}>
                            {_t("qing|usage_tokens_io")}
                        </div>
                        <TrendChart buckets={buckets} values={selectedTokenSeries} tokenAxis height={130} />

                        <div style={{ fontSize: 11.5, fontWeight: 600, color: p.textDim, margin: "12px 0 4px" }}>
                            {_t("qing|usage_calls_count")}
                        </div>
                        <TrendChart buckets={buckets} values={selectedCallSeries} tokenAxis={false} height={110} />

                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
                            <Stat
                                label={_t("qing|usage_model_tokens")}
                                value={formatTokens(num(selectedModel.input_tokens) + num(selectedModel.output_tokens))}
                                sub={_t("qing|usage_in_out", {
                                    v0: formatTokens(selectedModel.input_tokens),
                                    v1: formatTokens(selectedModel.output_tokens),
                                })}
                            />
                            <Stat
                                label={_t("qing|usage_calls_count")}
                                value={`${Math.round(num(selectedModel.calls))}`}
                                sub={_t("qing|usage_model_cache", {
                                    v0: formatTokens(selectedModel.cache_read_tokens),
                                })}
                            />
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};
