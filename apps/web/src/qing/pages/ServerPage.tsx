/*
Copyright 2026 Qing PC contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
Qing PC · 服务器状态
对齐手机端 server_status_page.dart：
主机概览（负载/温度/运行时长）· CPU（总体+每核）· 内存 · 磁盘 · 网络
服务与容器（systemd unit / docker container 的 CPU、内存、线程、运行时长）
24 小时趋势（/server/history）+ 自动刷新（30s / 60s / 关）
*/

// CPU core positions identify fixed hardware cores across samples.
/* oxlint-disable react/no-array-index-key */

import { _t } from "../../languageHandler";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { hub } from "../hub";
import { Button, Card, ErrorBox, Loading, PageHeader, Scroll } from "../ui";
import { palette } from "../theme";

const Bar: React.FC<{ pct: number; label: string; right?: string; danger?: number }> = ({
    pct,
    label,
    right,
    danger = 85,
}): React.ReactNode => {
    const p = palette();
    const val = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
    const color = val >= danger ? p.danger : val >= 60 ? p.warning : p.accent;
    return (
        <div style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 5 }}>
                <span style={{ color: p.text }}>{label}</span>
                <span style={{ color: p.textDim }}>{right ?? `${val.toFixed(1)}%`}</span>
            </div>
            <div
                style={{
                    height: 7,
                    borderRadius: 4,
                    background: p.bgElevated,
                    border: `1px solid ${p.divider}`,
                    overflow: "hidden",
                }}
            >
                <div style={{ width: `${val}%`, height: "100%", background: color, borderRadius: 4 }} />
            </div>
        </div>
    );
};

function gb(mb: number): string {
    return `${(Number(mb || 0) / 1024).toFixed(1)} GB`;
}

function uptime(s: number): string {
    if (!s) return "—";
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    if (d > 0) return _t("qing|text_e298089f", { v0: d, v1: h });
    const m = Math.floor((s % 3600) / 60);
    return h > 0 ? _t("qing|text_aa3c0be2", { v0: h, v1: m }) : _t("qing|text_8768d191", { v0: m });
}

function rate(bps: number): string {
    const v = Number(bps || 0);
    if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB/s`;
    if (v >= 1024) return `${(v / 1024).toFixed(0)} KB/s`;
    return `${v} B/s`;
}

function diskSizeGb(d: any): number {
    const n = Number(d?.size_gb ?? d?.total_gb ?? 0);
    return Number.isFinite(n) ? n : 0;
}

/**
 * Pick the representative disk for a role ("system" | "data").
 * When multiple disks share a role, prefer the largest capacity.
 * Legacy entries without `role` fall back to mount point ("/" -> "system", else "data").
 */
export function pickDisk(disks: any[], role: "system" | "data"): any | null {
    let best: any = null;
    for (const d of disks) {
        if (!d || typeof d !== "object") continue;
        const raw = `${d.role ?? ""}`.trim();
        const effective = raw || (`${d.mount ?? ""}` === "/" ? "system" : "data");
        if (effective !== role) continue;
        if (best === null || diskSizeGb(d) > diskSizeGb(best)) {
            best = d;
        }
    }
    return best;
}

/** Format disk title with bus type when available, e.g. "系统盘 · NVMe". */
export function diskTitle(base: string, d: any): string {
    const bus = `${d?.bus ?? ""}`.trim();
    return bus ? `${base} · ${bus}` : base;
}

/** Format disk subtitle with used/total GB and model when available, e.g. "123 / 456 GB · Samsung". */
export function diskSub(d: any): string {
    const usedNum = Number(d?.used_gb ?? 0);
    const used = (Number.isFinite(usedNum) ? usedNum : 0).toFixed(0);
    const size = diskSizeGb(d).toFixed(0);
    const model = `${d?.model ?? ""}`.trim();
    return model ? `${used} / ${size} GB · ${model}` : `${used} / ${size} GB`;
}

/** 24 小时趋势：两条折线（CPU% / 内存%），纯 SVG，不引图表库 */
const Trend: React.FC<{ points: any[] }> = ({ points }): React.ReactNode => {
    const p = palette();
    if (!points || points.length < 2) {
        return <div style={{ fontSize: 12, color: p.textDim }}>{_t("qing|text_0b99bff8")}</div>;
    }
    const W = 100;
    const H = 32;
    const n = points.length;
    const x = (i: number): number => (i / (n - 1)) * W;
    const line = (get: (pt: any) => number): string =>
        points
            .map((pt, i) => {
                const v = Math.max(0, Math.min(100, get(pt)));
                return `${i === 0 ? "M" : "L"}${x(i).toFixed(2)},${(H - (v / 100) * H).toFixed(2)}`;
            })
            .join(" ");

    return (
        <>
            <svg
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                style={{ width: "100%", height: 120, display: "block" }}
            >
                <line x1="0" y1={H / 2} x2={W} y2={H / 2} stroke={p.border} strokeWidth="0.2" strokeDasharray="1 1" />
                <path
                    d={line((pt) => Number(pt.cpu || 0))}
                    fill="none"
                    stroke={p.accent}
                    strokeWidth="0.6"
                    vectorEffect="non-scaling-stroke"
                />
                <path
                    d={line((pt) => Number(pt.mem_pct || 0))}
                    fill="none"
                    stroke={p.warning}
                    strokeWidth="0.6"
                    vectorEffect="non-scaling-stroke"
                />
            </svg>
            <div style={{ display: "flex", gap: 16, fontSize: 12, color: p.textDim, marginTop: 8 }}>
                <span style={{ color: p.accent, fontWeight: 500 }}>— CPU</span>
                <span style={{ color: p.warning, fontWeight: 500 }}>{_t("qing|text_33c9f2f3")}</span>
                <span>
                    {_t("qing|text_76e547a8")}
                    {n} {_t("qing|text_3955d1bd")}
                </span>
            </div>
        </>
    );
};

export const ServerPage: React.FC<{ onBack?: () => void }> = ({ onBack }): React.ReactNode => {
    const [data, setData] = useState<any>(null);
    const [history, setHistory] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tick, setTick] = useState(0);
    const [autoSec, setAutoSec] = useState(30);
    const timer = useRef<number | null>(null);
    const p = palette();

    const load = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        setError(null);
        try {
            const s = await hub.serverStatus();
            setData(s);
            const h = await hub.serverHistory("24h").catch(() => null);
            const pts: any[] = Array.isArray(h?.points) ? h.points : [];
            // 点太多会拖慢渲染，等距抽稀到 240 个以内
            const step = pts.length > 240 ? Math.ceil(pts.length / 240) : 1;
            setHistory(step > 1 ? pts.filter((_, i) => i % step === 0) : pts);
        } catch (e) {
            setError((e as Error).message);
        }
        if (!silent) setLoading(false);
    }, []);

    useEffect(() => {
        void load();
    }, [load, tick]);

    useEffect(() => {
        if (timer.current) window.clearInterval(timer.current);
        if (autoSec > 0) {
            timer.current = window.setInterval(() => void load(true), autoSec * 1000);
        }
        return () => {
            if (timer.current) window.clearInterval(timer.current);
        };
    }, [autoSec, load]);

    const header = (
        <PageHeader
            title={_t("qing|text_2e412e23")}
            subtitle={data?.host?.name ? `${data.host.name} · ${data.host.os || ""}` : undefined}
            onBack={onBack}
            right={
                <>
                    <select
                        className="qing-select"
                        aria-label={_t("qing|text_aee88743")}
                        value={autoSec}
                        onChange={(e) => setAutoSec(Number(e.target.value))}
                        style={{ fontSize: 12.5, minHeight: 30 }}
                    >
                        <option value={30}>{_t("qing|text_7928ca28")}</option>
                        <option value={60}>{_t("qing|text_52a0cbef")}</option>
                        <option value={0}>{_t("qing|text_62930cc0")}</option>
                    </select>
                    <Button onClick={() => setTick((t) => t + 1)}>{_t("qing|text_aee88743")}</Button>
                </>
            }
        />
    );

    if (loading && !data)
        return (
            <>
                {header}
                <Loading />
            </>
        );
    if (error && !data)
        return (
            <>
                {header}
                <div style={{ padding: "0 24px" }}>
                    <ErrorBox message={error} onRetry={() => setTick((t) => t + 1)} />
                </div>
            </>
        );

    const host = data?.host || {};
    const cpu = data?.cpu || {};
    const mem = data?.mem || {};
    const net = data?.net || {};
    const disks: any[] = Array.isArray(data?.disk) ? data.disk : [];
    const sysDisk = pickDisk(disks, "system");
    const dataDisk = pickDisk(disks, "data");
    const services: any[] = Array.isArray(data?.services) ? data.services : [];
    const temp = Number(cpu.temp_c || 0);

    return (
        <>
            {header}
            <Scroll>
                {error && (
                    <div style={{ marginBottom: 12 }}>
                        <ErrorBox message={error} />
                    </div>
                )}

                <Card style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: p.text }}>
                        {host.name || "X2"} {_t("qing|text_4cf5fd4f")}
                    </div>
                    <div style={{ display: "flex", gap: 26, marginTop: 10, flexWrap: "wrap" }}>
                        {[
                            [
                                _t("qing|text_dccf0e30"),
                                Array.isArray(cpu.load) ? Number(cpu.load[0] || 0).toFixed(2) : "—",
                            ],
                            [_t("qing|text_3732e264"), temp > 0 ? `${Math.round(temp)}°C` : "—"],
                            [_t("qing|text_75b26949"), uptime(host.uptime_s)],
                            [_t("qing|text_a8a88ddb"), cpu.cores ? _t("qing|text_3640f574", { v0: cpu.cores }) : "—"],
                        ].map(([k, v]) => (
                            <div key={k}>
                                <div style={{ fontSize: 11, color: p.textDim }}>{k}</div>
                                <div style={{ fontSize: 16, fontWeight: 600, color: p.text }}>{v}</div>
                            </div>
                        ))}
                    </div>
                </Card>

                <Card style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: p.text, marginBottom: 8 }}>CPU</div>
                    <Bar
                        pct={cpu.usage_pct}
                        label={_t("qing|text_56c6e39c", {
                            v0: cpu.cores ? _t("qing|text_3640f574", { v0: cpu.cores }) : "",
                        })}
                    />
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: p.textDim }}>
                        {cpu.freq_mhz ? (
                            <span>
                                {_t("qing|text_98cbdc54")}
                                {cpu.freq_mhz} MHz
                            </span>
                        ) : null}
                        {temp > 0 ? (
                            <span>
                                {_t("qing|text_3732e264")}
                                {temp}°C
                            </span>
                        ) : null}
                        {Array.isArray(cpu.load) ? (
                            <span>
                                {_t("qing|text_dccf0e30")}
                                {cpu.load.map((x: number) => Number(x).toFixed(2)).join(" / ")}
                            </span>
                        ) : null}
                    </div>
                    {Array.isArray(cpu.per_core) && cpu.per_core.length > 0 && (
                        <div style={{ marginTop: 10 }}>
                            {cpu.per_core.map((v: number, i: number) => (
                                <Bar key={i} pct={v} label={_t("qing|text_6e6c2f30", { v0: i })} />
                            ))}
                        </div>
                    )}
                </Card>

                <Card style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: p.text, marginBottom: 8 }}>
                        {_t("qing|text_7d8f8c37")}
                    </div>
                    <Bar
                        pct={mem.pct}
                        label={_t("qing|text_937683da")}
                        right={`${gb(mem.used_mb)} / ${gb(mem.total_mb)}`}
                    />
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: p.textDim }}>
                        {mem.available_mb !== undefined ? (
                            <span>
                                {_t("qing|text_4d99c976")}
                                {gb(mem.available_mb)}
                            </span>
                        ) : null}
                        {mem.cache_mb !== undefined ? (
                            <span>
                                {_t("qing|text_e3ca04a9")}
                                {gb(mem.cache_mb)}
                            </span>
                        ) : null}
                        {mem.swap_total_mb ? (
                            <span>
                                Swap {gb(mem.swap_used_mb)} / {gb(mem.swap_total_mb)}
                            </span>
                        ) : null}
                    </div>
                </Card>

                {(sysDisk || dataDisk) && (
                    <Card style={{ marginBottom: 10 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: p.text, marginBottom: 8 }}>
                            {_t("qing|text_de7b72a3")}
                        </div>
                        {sysDisk && (
                            <Bar
                                pct={sysDisk.pct}
                                label={diskTitle(_t("qing|text_ad69e660"), sysDisk)}
                                right={diskSub(sysDisk)}
                            />
                        )}
                        {dataDisk && (
                            <Bar
                                pct={dataDisk.pct}
                                label={diskTitle(_t("qing|disk_data"), dataDisk)}
                                right={diskSub(dataDisk)}
                            />
                        )}
                    </Card>
                )}

                {net.iface && (
                    <Card style={{ marginBottom: 10 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: p.text, marginBottom: 8 }}>
                            {_t("qing|text_2b3a4c88")}
                            {net.iface}
                        </div>
                        <div style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
                            {[
                                [_t("qing|text_1cc22077"), rate(net.rx_bps)],
                                [_t("qing|text_9043e17f"), rate(net.tx_bps)],
                                [_t("qing|text_8b3b7216"), gb(net.rx_total_mb)],
                                [_t("qing|text_5a3ba57e"), gb(net.tx_total_mb)],
                            ].map(([k, v]) => (
                                <div key={k}>
                                    <div style={{ fontSize: 11, color: p.textDim }}>{k}</div>
                                    <div style={{ fontSize: 14, fontWeight: 500, color: p.text }}>{v}</div>
                                </div>
                            ))}
                        </div>
                    </Card>
                )}

                <Card style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: p.text, marginBottom: 8 }}>
                        {_t("qing|text_12cc521c")}
                        {services.length ? `（${services.length}）` : ""}
                    </div>
                    {services.length === 0 ? (
                        <div style={{ fontSize: 12, color: p.textDim }}>{_t("qing|text_a05e9fbd")}</div>
                    ) : (
                        services.map((s, i) => (
                            <div
                                key={s.key || i}
                                style={{ padding: "8px 0", borderTop: i === 0 ? "none" : `1px solid ${p.border}` }}
                            >
                                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    <span className="qing-chip">
                                        {s.kind === "container" ? _t("qing|text_6d23f04b") : _t("qing|text_ec309ab2")}
                                    </span>
                                    <span
                                        style={{
                                            fontSize: 13.5,
                                            fontWeight: 500,
                                            color: s.active ? p.text : p.textDim,
                                            flex: 1,
                                            minWidth: 0,
                                        }}
                                    >
                                        {s.name}
                                    </span>
                                    <span
                                        className={
                                            s.active ? "qing-chip qing-chip--success" : "qing-chip qing-chip--danger"
                                        }
                                    >
                                        {s.active ? _t("qing|text_1f0eb99b") : _t("qing|text_f006455e")}
                                    </span>
                                </div>
                                <div
                                    style={{
                                        display: "flex",
                                        gap: 14,
                                        marginTop: 4,
                                        fontSize: 11.5,
                                        color: p.textDim,
                                        flexWrap: "wrap",
                                    }}
                                >
                                    <span>CPU {Number(s.cpu_pct || 0).toFixed(1)}%</span>
                                    <span>{gb(s.mem_mb)}</span>
                                    {s.mem_limit_mb ? (
                                        <span>
                                            {_t("qing|text_065742f3")}
                                            {gb(s.mem_limit_mb)}
                                        </span>
                                    ) : null}
                                    {s.pids ? (
                                        <span>
                                            {s.pids} {_t("qing|text_9bfb43ad")}
                                        </span>
                                    ) : null}
                                    {s.threads ? (
                                        <span>
                                            {s.threads} {_t("qing|text_606f00b1")}
                                        </span>
                                    ) : null}
                                    {s.uptime_s ? <span>{uptime(s.uptime_s)}</span> : null}
                                </div>
                            </div>
                        ))
                    )}
                </Card>

                <Card style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: p.text, marginBottom: 8 }}>
                        {_t("qing|text_9f45a7f4")}
                    </div>
                    <Trend points={history} />
                </Card>

                <div style={{ fontSize: 11.5, color: p.textDim, marginTop: 4 }}>
                    {host.kernel ? _t("qing|text_8c12cdaa", { v0: host.kernel }) : ""}
                    {host.arch || ""}
                    {data?.sampled_at
                        ? _t("qing|text_60bb3c8c", { v0: `${data.sampled_at}`.replace("T", " ").slice(0, 19) })
                        : ""}
                </div>
            </Scroll>
        </>
    );
};
