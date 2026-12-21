/*
Copyright 2026 Qing PC contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/* Qing PC · 模型与推理（当前模型 / 候选池 / 一键切换），对应 settings_agent/model_page.dart */

import { _t } from "../../languageHandler";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { statusLabel } from "../status";
import { confirmAction, editText } from "../dialogs";
import { QingPanel } from "../QingPanel";
import { HubError, hub, itemsOf, loadConfig, saveConfig } from "../hub";
import { PersonaPicker, loadPersonas, type Persona } from "../PersonaPicker";
import { Button, Card, ErrorBox, Loading, PageHeader, Scroll, Switch } from "../ui";
import { palette } from "../theme";

interface CredentialOption {
    name: string;
}

const CANDIDATE_KEY_RE = /^[a-z0-9_]{2,24}$/;

/** Normalize arbitrary input into a valid candidate key: lowercase, non-[a-z0-9_] -> _, <= 24 chars. */
function slugCandidateKey(raw: string): string {
    return raw
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 24);
}

const REASONING_OPTIONS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;
type ReasoningEffort = (typeof REASONING_OPTIONS)[number];

function normalizeReasoning(raw: unknown): ReasoningEffort {
    const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    return (REASONING_OPTIONS as readonly string[]).includes(val) ? (val as ReasoningEffort) : "medium";
}

function reasoningOptionLabel(value: ReasoningEffort): string {
    switch (value) {
        case "none":
            return _t("qing|reasoning_opt_none");
        case "minimal":
            return _t("qing|reasoning_opt_minimal");
        case "low":
            return _t("qing|reasoning_opt_low");
        case "medium":
            return _t("qing|reasoning_opt_medium");
        case "high":
            return _t("qing|reasoning_opt_high");
        case "xhigh":
            return _t("qing|reasoning_opt_xhigh");
        case "max":
            return _t("qing|reasoning_opt_max");
        case "ultra":
            return _t("qing|reasoning_opt_ultra");
    }
}

function reasoningShortLabel(raw: unknown): string | null {
    const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (!val || val === "medium" || !(REASONING_OPTIONS as readonly string[]).includes(val)) {
        return null;
    }
    switch (val as ReasoningEffort) {
        case "none":
            return _t("qing|reasoning_short_none");
        case "minimal":
            return _t("qing|reasoning_short_minimal");
        case "low":
            return _t("qing|reasoning_short_low");
        case "medium":
            return null;
        case "high":
            return _t("qing|reasoning_short_high");
        case "xhigh":
            return _t("qing|reasoning_short_xhigh");
        case "max":
            return _t("qing|reasoning_short_max");
        case "ultra":
            return _t("qing|reasoning_short_ultra");
    }
}

/**
 * Filter credential items to key/token/secret-like entries without truncation.
 * Matches mobile 1.21.28 so tokens like CF2_PAGES_TOKEN or comfy-token are included.
 */
function filterKeyCredentials(raw: unknown): CredentialOption[] {
    return itemsOf(raw)
        .filter((item) => {
            const name = `${item?.name ?? ""}`.toUpperCase();
            return name.includes("KEY") || name.includes("TOKEN") || name.includes("SECRET");
        })
        .map((item) => ({ name: `${item.name}` }));
}

function candidateScopes(c: any): string[] {
    const raw = c?.scopes ?? c?.personas;
    if (!Array.isArray(raw)) return [];
    return raw.map((x) => `${x ?? ""}`.trim()).filter(Boolean);
}

const AUXILIARY_CURRENT_VALUE = "__current__";

/**
 * Match an auxiliary model entry to a candidate in the pool by `model + base_url`
 * (or `candidate_key` / `key` when model is absent), returning `AUXILIARY_CURRENT_VALUE`
 * when no candidate matches.
 */
function matchAuxiliaryCandidateKey(aux: any, candidates: any[]): string {
    const auxModel = `${aux?.model ?? ""}`.trim();
    const auxBase = `${aux?.base_url ?? ""}`.trim();
    if (auxModel) {
        const byEndpoint = candidates.find(
            (c) => `${c?.model ?? ""}`.trim() === auxModel && `${c?.base_url ?? ""}`.trim() === auxBase,
        );
        if (byEndpoint?.key) return `${byEndpoint.key}`;
    }
    const explicitKey = `${aux?.candidate_key ?? (!auxModel ? (aux?.key ?? "") : "")}`.trim();
    if (explicitKey) {
        const byKey = candidates.find((c) => `${c?.key ?? ""}`.trim() === explicitKey);
        if (byKey?.key) return `${byKey.key}`;
    }
    return AUXILIARY_CURRENT_VALUE;
}

const CredentialSelector: React.FC<{
    keyEnv: string;
    onKeyEnvChange: (value: string) => void;
    useNewEnv: boolean;
    onUseNewEnvChange: (value: boolean) => void;
    newEnvValue: string;
    onNewEnvValueChange: (value: string) => void;
    newEnvError?: string;
    creds: CredentialOption[];
    credQuery: string;
    onCredQueryChange: (value: string) => void;
    inputStyle: React.CSSProperties;
    dangerColor?: string;
}> = ({
    keyEnv,
    onKeyEnvChange,
    useNewEnv,
    onUseNewEnvChange,
    newEnvValue,
    onNewEnvValueChange,
    newEnvError,
    creds,
    credQuery,
    onCredQueryChange,
    inputStyle,
    dangerColor,
}): React.ReactNode => {
    const p = palette();
    const queryUpper = credQuery.trim().toUpperCase();
    const filteredCreds = queryUpper ? creds.filter((c) => c.name.toUpperCase().includes(queryUpper)) : creds;

    return (
        <div style={{ display: "grid", gap: 8 }}>
            {!useNewEnv ? (
                <>
                    {creds.length > 0 && (
                        <>
                            {creds.length > 10 && (
                                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                                    <input
                                        type="search"
                                        aria-label={_t("qing|cred_search", { v0: String(creds.length) })}
                                        placeholder={_t("qing|cred_search", { v0: String(creds.length) })}
                                        value={credQuery}
                                        onChange={(e) => onCredQueryChange(e.target.value)}
                                        style={{ ...inputStyle, flex: 1 }}
                                    />
                                    {credQuery && (
                                        <Button onClick={() => onCredQueryChange("")}>
                                            {_t("qing|cred_clear_search")}
                                        </Button>
                                    )}
                                </div>
                            )}
                            {filteredCreds.length === 0 ? (
                                <div style={{ font: "var(--cpd-font-body-xs-regular)", color: p.textDim }}>
                                    {_t("qing|cred_no_match")}
                                </div>
                            ) : (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                    {filteredCreds.map((c) => {
                                        const selected = keyEnv === c.name;
                                        return (
                                            <button
                                                key={c.name}
                                                type="button"
                                                className="qing-pill"
                                                aria-pressed={selected}
                                                onClick={() => onKeyEnvChange(c.name)}
                                                style={{
                                                    fontSize: 12,
                                                    minHeight: 28,
                                                    padding: "3px 10px",
                                                }}
                                            >
                                                {c.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    )}
                    <div>
                        <div style={{ font: "var(--cpd-font-body-xs-regular)", color: p.textDim, marginBottom: 3 }}>
                            {_t("qing|text_3b3585b2")}
                        </div>
                        <input
                            aria-label={_t("qing|text_3b3585b2")}
                            value={keyEnv}
                            onChange={(e) => onKeyEnvChange(e.target.value)}
                            placeholder="DEEPSEEK_API_KEY"
                            style={inputStyle}
                        />
                    </div>
                </>
            ) : (
                <>
                    <div>
                        <div style={{ font: "var(--cpd-font-body-xs-regular)", color: p.textDim, marginBottom: 3 }}>
                            {_t("qing|cred_new_env_name")}
                        </div>
                        <input
                            aria-label={_t("qing|cred_new_env_name")}
                            value={keyEnv}
                            onChange={(e) => onKeyEnvChange(e.target.value)}
                            placeholder="DEEPSEEK_API_KEY"
                            style={inputStyle}
                        />
                    </div>
                    <div>
                        <div style={{ font: "var(--cpd-font-body-xs-regular)", color: p.textDim, marginBottom: 3 }}>
                            {_t("qing|cred_new_env_value")}
                        </div>
                        <input
                            type="password"
                            aria-label={_t("qing|cred_new_env_value")}
                            aria-invalid={Boolean(newEnvError)}
                            value={newEnvValue}
                            onChange={(e) => onNewEnvValueChange(e.target.value)}
                            style={newEnvError ? { ...inputStyle, borderColor: dangerColor ?? p.danger } : inputStyle}
                        />
                        {newEnvError && (
                            <div role="alert" style={{ fontSize: 11, color: dangerColor ?? p.danger, marginTop: 3 }}>
                                {newEnvError}
                            </div>
                        )}
                    </div>
                </>
            )}
            <label
                style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    font: "var(--cpd-font-body-xs-regular)",
                    color: p.textDim,
                    cursor: "pointer",
                }}
            >
                <input type="checkbox" checked={useNewEnv} onChange={(e) => onUseNewEnvChange(e.target.checked)} />
                <span>{_t("qing|cred_use_new_env")}</span>
            </label>
        </div>
    );
};

export const ModelPage: React.FC<{ onBack?: () => void }> = ({ onBack }): React.ReactNode => {
    const generation = useRef(0);
    const [configure, setConfigure] = useState(false);
    const [persona, setPersona] = useState(loadConfig().persona);
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [testMsg, setTestMsg] = useState<string | null>(null);
    const [switchNotice, setSwitchNotice] = useState<string | null>(null);
    const [selectedKey, setSelectedKey] = useState<string | null>(null);
    const [editingKey, setEditingKey] = useState<string | null>(null);
    const [editLabelVal, setEditLabelVal] = useState("");
    const [editModelVal, setEditModelVal] = useState("");
    const [editBaseVal, setEditBaseVal] = useState("");
    const [editKeyEnvVal, setEditKeyEnvVal] = useState("");
    const [editUseNewEnv, setEditUseNewEnv] = useState(false);
    const [editNewEnvVal, setEditNewEnvVal] = useState("");
    const [editReasoning, setEditReasoning] = useState<ReasoningEffort>("medium");
    const [editAllScopes, setEditAllScopes] = useState(false);
    const [editFieldErrors, setEditFieldErrors] = useState<{ model?: string; baseUrl?: string; newEnv?: string }>({});
    const [adding, setAdding] = useState(false);
    const [nk, setNk] = useState("");
    const [nl, setNl] = useState("");
    const [nm, setNm] = useState("");
    const [nb, setNb] = useState("");
    const [ne, setNe] = useState("");
    const [addReasoning, setAddReasoning] = useState<ReasoningEffort>("medium");
    const [addAllScopes, setAddAllScopes] = useState(true);
    const [personas, setPersonas] = useState<Persona[]>([]);
    const [addUseNewEnv, setAddUseNewEnv] = useState(false);
    const [addNewEnvVal, setAddNewEnvVal] = useState("");
    const [addFieldErrors, setAddFieldErrors] = useState<{
        key?: string;
        model?: string;
        baseUrl?: string;
        newEnv?: string;
    }>({});
    const [toast, setToast] = useState<string | null>(null);
    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const addTopRef = useRef<HTMLDivElement | null>(null);
    const addCredRef = useRef<HTMLDivElement | null>(null);
    const editTopRef = useRef<HTMLDivElement | null>(null);
    const editCredRef = useRef<HTMLDivElement | null>(null);
    const [creds, setCreds] = useState<CredentialOption[]>([]);
    const [credQuery, setCredQuery] = useState("");
    const [tick, setTick] = useState(0);
    const [editingFallback, setEditingFallback] = useState(false);
    const [fallbackDraft, setFallbackDraft] = useState<
        { key: string; label: string; model: string; base_url: string; provider: string; key_env: string }[]
    >([]);
    const p = palette();

    const load = useCallback(async () => {
        const id = ++generation.current;
        setData(null);
        setLoading(true);
        setError(null);
        try {
            const credPromise = hub.agentCredentials(false).catch(() => []);
            try {
                const bundle = await hub.agentBundle(persona);
                if (id === generation.current) setData(bundle);
            } catch (error) {
                if (!(error instanceof HubError) || error.status !== 404) throw error;
                const model = await hub.agentModel(persona);
                if (id === generation.current) setData(model);
            }
            const rawCreds = await credPromise;
            if (id === generation.current) setCreds(filterKeyCredentials(rawCreds));
        } catch (e) {
            if (id === generation.current) setError((e as Error).message);
        }
        if (id === generation.current) setLoading(false);
    }, [persona]);

    useEffect(() => {
        void load();
        return () => {
            // This counter invalidates a request after switching persona or leaving.
            // oxlint-disable-next-line react-hooks/exhaustive-deps
            generation.current++;
        };
    }, [load, tick]);

    useEffect(() => {
        let alive = true;
        void loadPersonas().then((list) => {
            if (alive) setPersonas(list);
        });
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        return () => {
            if (toastTimer.current) clearTimeout(toastTimer.current);
        };
    }, []);

    const showFloatingToast = (message: string): void => {
        // 弹出前主动失焦输入框，避免悬浮提示与输入焦点互相干扰
        if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast(message);
        toastTimer.current = setTimeout(() => {
            setToast(null);
            toastTimer.current = null;
        }, 3000);
    };

    const scrollToError = (ref: React.RefObject<HTMLDivElement | null>): void => {
        requestAnimationFrame(() => {
            ref.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        });
    };

    const changePersona = (id: string): void => {
        setPersona(id);
        // 写回全局，其他页面沿用上次选择
        saveConfig({ ...loadConfig(), persona: id });
    };

    const testOne = async (key: string): Promise<void> => {
        setBusy(`test:${key}`);
        setTestMsg(null);
        try {
            const r = await hub.testCandidate(key, persona);
            setTestMsg(_t("qing|text_d072a03c", { v0: r?.ms ? `，${r.ms}ms` : "", v1: r?.model || key }));
        } catch (e) {
            setTestMsg(_t("qing|text_dd2d597f", { v0: (e as Error).message }));
        }
        setBusy(null);
    };

    const removeOne = async (c: any): Promise<void> => {
        if (!(await confirmAction(_t("qing|text_ed061054", { v0: c.label || c.key })))) return;
        setBusy(`del:${c.key}`);
        try {
            await hub.deleteCandidate(c.key, persona);
            await load();
        } catch (e) {
            setError(_t("qing|text_7fa791d8", { v0: (e as Error).message }));
        }
        setBusy(null);
    };

    const editLabel = async (): Promise<void> => {
        const cur = data?.model || {};
        const next = await editText(_t("qing|text_832148a8"), cur.label || "");
        if (next === null) return;
        setBusy("label");
        try {
            await hub.setModelLabel(persona, cur.base_url, cur.model, next.trim());
            await load();
        } catch (e) {
            setError(_t("qing|text_2ecda40c", { v0: (e as Error).message }));
        }
        setBusy(null);
    };

    const addOne = async (): Promise<void> => {
        const model = nm.trim();
        const baseUrl = nb.trim();

        // 标识是内部唯一键，非法或留空时自动按模型 ID 规整并回填（如 kimi-k3 -> kimi_k3）
        let key = nk.trim();
        let errKey: string | undefined;
        if (!CANDIDATE_KEY_RE.test(key)) {
            const auto = slugCandidateKey(model);
            if (CANDIDATE_KEY_RE.test(auto)) {
                key = auto;
                setNk(auto);
            } else {
                errKey = _t("qing|candidate_err_key");
            }
        }

        const errModel = !model ? _t("qing|candidate_err_model") : undefined;
        const errBaseUrl = !baseUrl
            ? _t("qing|candidate_err_base_url_empty")
            : !/^https?:\/\//i.test(baseUrl)
              ? _t("qing|candidate_err_base_url_scheme")
              : undefined;
        const errNewEnv = addUseNewEnv && !addNewEnvVal.trim() ? _t("qing|cred_new_env_required") : undefined;

        setAddFieldErrors({ key: errKey, model: errModel, baseUrl: errBaseUrl, newEnv: errNewEnv });
        if (errKey || errModel || errBaseUrl || errNewEnv) {
            const message = errKey || errModel || errBaseUrl || errNewEnv!;
            showFloatingToast(message);
            scrollToError(errNewEnv && !errKey && !errModel && !errBaseUrl ? addCredRef : addTopRef);
            return;
        }

        setBusy("add");
        setError(null);
        try {
            const payload: Record<string, unknown> = {
                key,
                label: nl.trim() || key,
                model,
                base_url: baseUrl,
                reasoning_effort: addReasoning,
                key_env: ne.trim() || undefined,
                scope: addAllScopes ? "all" : "persona",
            };
            if (addUseNewEnv) {
                payload.new_env_value = addNewEnvVal.trim();
            }
            await hub.addCandidate(payload, persona);
            setNk("");
            setNl("");
            setNm("");
            setNb("");
            setNe("");
            setAddReasoning("medium");
            setAddAllScopes(true);
            setAddUseNewEnv(false);
            setAddNewEnvVal("");
            setAddFieldErrors({});
            setCredQuery("");
            setAdding(false);
            await load();
        } catch (e) {
            const msg = _t("qing|text_3d845429", { v0: (e as Error).message });
            setError(msg);
            showFloatingToast(msg);
        }
        setBusy(null);
    };

    const swap = async (key: string, label?: string): Promise<void> => {
        setBusy(key);
        setError(null);
        setSwitchNotice(null);
        try {
            await hub.switchModel(key, persona);
            await new Promise((r) => setTimeout(r, 600));
            setTick((t) => t + 1);
            setSwitchNotice(_t("qing|model_switched", { v0: label || key }));
        } catch (e) {
            setError((e as Error).message);
        }
        setBusy(null);
    };

    const switchAuxiliary = async (aux: any, candidateKey: string): Promise<void> => {
        if (!candidateKey || candidateKey === AUXILIARY_CURRENT_VALUE) return;
        const cand = candidates.find((c) => `${c?.key ?? ""}` === candidateKey);
        if (!cand) return;
        const auxKey = `${aux.key || ""}`;
        const auxLabel = aux.label || aux.key || aux.model;
        const candLabel = cand.label || cand.model || cand.key;
        setBusy(`aux:${auxKey}`);
        setError(null);
        setSwitchNotice(null);
        try {
            await hub.saveAuxiliary(persona, {
                key: auxKey,
                model: cand.model || "",
                base_url: cand.base_url || "",
                key_env: cand.key_env || "",
                scope: "persona",
            });
            await load();
            setSwitchNotice(_t("qing|auxiliary_switched", { v0: auxLabel, v1: candLabel }));
        } catch (e) {
            const msg = _t("qing|text_2ecda40c", { v0: (e as Error).message });
            setError(msg);
            showFloatingToast(msg);
        } finally {
            setBusy(null);
        }
    };

    const startEditCandidate = (c: any): void => {
        setEditingKey(c.key);
        setEditLabelVal(c.label || "");
        setEditModelVal(c.model || "");
        setEditBaseVal(c.base_url || "");
        setEditKeyEnvVal(c.key_env || "");
        setEditReasoning(normalizeReasoning(c.reasoning_effort));
        setEditAllScopes(candidateScopes(c).length > 1);
        setEditUseNewEnv(false);
        setEditNewEnvVal("");
        setEditFieldErrors({});
        setCredQuery("");
    };

    const saveEditCandidate = async (c: any): Promise<void> => {
        const model = editModelVal.trim();
        const baseUrl = editBaseVal.trim();
        const errModel = !model ? _t("qing|candidate_err_model") : undefined;
        const errBaseUrl = !baseUrl
            ? _t("qing|candidate_err_base_url_empty")
            : !/^https?:\/\//i.test(baseUrl)
              ? _t("qing|candidate_err_base_url_scheme")
              : undefined;
        const errNewEnv = editUseNewEnv && !editNewEnvVal.trim() ? _t("qing|cred_new_env_required") : undefined;

        setEditFieldErrors({ model: errModel, baseUrl: errBaseUrl, newEnv: errNewEnv });
        if (errModel || errBaseUrl || errNewEnv) {
            const message = errModel || errBaseUrl || errNewEnv!;
            showFloatingToast(message);
            scrollToError(errNewEnv && !errModel && !errBaseUrl ? editCredRef : editTopRef);
            return;
        }
        setBusy(`edit:${c.key}`);
        setError(null);
        try {
            const fields: Record<string, unknown> = {
                label: editLabelVal.trim() || c.key,
                model,
                base_url: baseUrl,
                key_env: editKeyEnvVal.trim() || undefined,
                api_mode: c.api_mode || "chat_completions",
                reasoning_effort: editReasoning,
            };
            if (editUseNewEnv) {
                fields.new_env_value = editNewEnvVal.trim();
            }
            await hub.updateCandidate(c.key, persona, fields, editAllScopes ? "all" : "persona");
            setEditingKey(null);
            setEditUseNewEnv(false);
            setEditNewEnvVal("");
            setEditFieldErrors({});
            await load();
        } catch (e) {
            const msg = _t("qing|text_2ecda40c", { v0: (e as Error).message });
            setError(msg);
            showFloatingToast(msg);
        }
        setBusy(null);
    };

    const startEditFallback = (): void => {
        const list = Array.isArray(data?.fallback) ? data.fallback : [];
        setFallbackDraft(
            list.map((f: any, idx: number) =>
                typeof f === "string"
                    ? { key: f, label: f, model: f, base_url: "", provider: "custom", key_env: "" }
                    : {
                          key: f.key || f.model || `fb-${idx}`,
                          label: f.label || f.model || f.key || "",
                          model: f.model || f.key || "",
                          base_url: f.base_url || "",
                          provider: f.provider || "custom",
                          key_env: f.key_env || "",
                      },
            ),
        );
        setEditingFallback(true);
    };

    const toggleFallbackCandidate = (c: any): void => {
        const cid = c.key || c.model;
        setFallbackDraft((prev) => {
            const exists = prev.some(
                (item) => item.key === cid || (item.model === c.model && item.base_url === c.base_url),
            );
            if (exists) {
                return prev.filter(
                    (item) => !(item.key === cid || (item.model === c.model && item.base_url === c.base_url)),
                );
            }
            return [
                ...prev,
                {
                    key: cid,
                    label: c.label || c.model || cid,
                    model: c.model || cid,
                    base_url: c.base_url || "",
                    provider: c.provider || "custom",
                    key_env: c.key_env || "",
                },
            ];
        });
    };

    const moveFallbackDraft = (index: number, delta: -1 | 1): void => {
        setFallbackDraft((prev) => {
            const nextIndex = index + delta;
            if (nextIndex < 0 || nextIndex >= prev.length) return prev;
            const next = [...prev];
            [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
            return next;
        });
    };

    const saveFallbackDraft = async (): Promise<void> => {
        setBusy("fallback");
        setError(null);
        try {
            const chain = fallbackDraft.map((item) => ({
                provider: item.provider || "custom",
                model: item.model,
                base_url: item.base_url,
                key_env: item.key_env,
            }));
            await hub.saveFallback(persona, chain);
            setEditingFallback(false);
            setSwitchNotice(_t("qing|text_1bd91a7d"));
            await load();
        } catch (e) {
            setError(_t("qing|text_2ecda40c", { v0: (e as Error).message }));
        }
        setBusy(null);
    };

    if (configure)
        return (
            <QingPanel
                key={persona}
                resource="models"
                persona={persona}
                onBack={() => {
                    setConfigure(false);
                    void load();
                }}
            />
        );

    if (loading)
        return (
            <>
                <PageHeader title={_t("qing|text_f8db5bcd")} onBack={onBack} />
                <Loading />
            </>
        );
    if (error && !data)
        return (
            <>
                <PageHeader title={_t("qing|text_f8db5bcd")} onBack={onBack} />
                <div style={{ padding: "0 24px" }}>
                    <ErrorBox message={error} onRetry={() => setTick((t) => t + 1)} />
                </div>
            </>
        );

    const cur = data?.model || {};
    const candidates: any[] = Array.isArray(data?.candidates) ? data.candidates : [];
    const auxiliaryList: any[] = Array.isArray(data?.auxiliary)
        ? data.auxiliary
        : data?.auxiliary && typeof data.auxiliary === "object"
          ? Object.entries(data.auxiliary).map(([k, v]: [string, any]) => ({
                key: k,
                ...(typeof v === "object" && v !== null ? v : {}),
            }))
          : [];

    const editSyncHint = (c: any): string => {
        const scopes = candidateScopes(c);
        if (scopes.length > 1) {
            const labelMap = new Map(personas.map((item) => [item.id, item.label]));
            const names = scopes.map((id) => labelMap.get(id) || id).join("、");
            return _t("qing|candidate_sync_edit_hint_multi", { v0: names });
        }
        if (scopes.length === 1) return _t("qing|candidate_sync_edit_hint_single");
        return _t("qing|candidate_sync_edit_hint_generic");
    };

    const inputStyle: React.CSSProperties = {
        width: "100%",
        boxSizing: "border-box",
        padding: "6px 10px",
        fontSize: 13,
        minHeight: 32,
        borderRadius: 8,
        border: `1px solid ${p.border}`,
        background: p.bgElevated,
        color: p.text,
        outline: "none",
    };

    return (
        <>
            <PageHeader
                onBack={onBack}
                title={_t("qing|text_f8db5bcd")}
                subtitle={data?.label ? _t("qing|text_c920049f", { v0: data.label, v1: data.persona }) : undefined}
                right={
                    <>
                        <PersonaPicker value={persona} onChange={changePersona} compact />
                        <Button onClick={() => setConfigure(true)}>{_t("qing|text_1e943ab8")}</Button>
                        <Button onClick={() => setTick((t) => t + 1)}>{_t("qing|text_aee88743")}</Button>
                    </>
                }
            />
            <Scroll>
                {error && (
                    <div style={{ marginBottom: 12 }}>
                        <ErrorBox message={error} />
                    </div>
                )}
                {switchNotice && (
                    <div
                        role="status"
                        style={{
                            marginBottom: 12,
                            padding: "10px 14px",
                            borderRadius: 10,
                            background: p.accentSoft,
                            color: p.accent,
                            fontSize: 13,
                            fontWeight: 500,
                        }}
                    >
                        {switchNotice}
                    </div>
                )}

                <Card style={{ marginBottom: 16, background: p.accentSoft, borderColor: p.divider }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ font: "var(--cpd-font-body-xs-semibold)", color: p.accent }}>
                            {_t("qing|text_52f79fed")}
                        </span>
                        <span
                            className={cur.has_key ? "qing-chip qing-chip--success" : "qing-chip qing-chip--danger"}
                            style={{ marginLeft: "auto" }}
                        >
                            {cur.has_key ? _t("qing|text_7e358a91") : _t("qing|text_3bb6c086")}
                        </span>
                    </div>
                    <div style={{ font: "var(--cpd-font-body-md-semibold)", color: p.text, marginTop: 4 }}>
                        {cur.label || cur.model || _t("qing|text_80a57e03")}
                    </div>
                    <div
                        style={{
                            font: "var(--cpd-font-body-sm-regular)",
                            color: p.textDim,
                            marginTop: 4,
                            wordBreak: "break-all",
                        }}
                    >
                        {[cur.model, cur.base_url].filter(Boolean).join(" · ")}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10, flexWrap: "wrap" }}>
                        {cur.api_mode ? (
                            <span style={{ font: "var(--cpd-font-body-xs-regular)", color: p.textDim }}>
                                {statusLabel(cur.api_mode)}
                            </span>
                        ) : null}
                        {cur.key_env ? (
                            <span style={{ font: "var(--cpd-font-body-xs-regular)", color: p.textDim }}>
                                {cur.key_env}
                            </span>
                        ) : null}
                        <span style={{ marginLeft: "auto" }}>
                            <Button disabled={busy === "label"} onClick={() => void editLabel()}>
                                {busy === "label" ? "…" : _t("qing|text_12a0d18f")}
                            </Button>
                        </span>
                    </div>
                </Card>

                <>
                    <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
                        <span style={{ font: "var(--cpd-font-body-sm-semibold)", color: p.text }}>
                            {_t("qing|text_eea80913")}
                            {candidates.length}）
                        </span>
                        <span style={{ marginLeft: "auto" }}>
                            <Button onClick={() => setAdding((v) => !v)}>
                                {adding ? _t("qing|text_2cd0f3be") : _t("qing|text_b8671d78")}
                            </Button>
                        </span>
                    </div>
                    {testMsg && (
                        <div
                            role="status"
                            style={{
                                fontSize: 12.5,
                                color: testMsg.startsWith(_t("qing|text_016bf26f")) ? p.accent : p.danger,
                                marginBottom: 10,
                                padding: "8px 12px",
                                borderRadius: 8,
                                background: p.bgAlt,
                                border: `1px solid ${p.divider}`,
                            }}
                        >
                            {testMsg}
                        </div>
                    )}
                    {adding && (
                        <Card style={{ marginBottom: 12, borderColor: p.divider }}>
                            <div ref={addTopRef} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                                <div>
                                    <div style={{ fontSize: 11, color: p.textDim, marginBottom: 3 }}>
                                        {_t("qing|text_66e7500a")}
                                    </div>
                                    <input
                                        aria-label={_t("qing|text_66e7500a")}
                                        aria-invalid={Boolean(addFieldErrors.key)}
                                        value={nk}
                                        onChange={(e) => {
                                            setNk(e.target.value);
                                            if (addFieldErrors.key) {
                                                setAddFieldErrors((prev) => ({ ...prev, key: undefined }));
                                            }
                                        }}
                                        placeholder="kimi_k3"
                                        style={
                                            addFieldErrors.key ? { ...inputStyle, borderColor: p.danger } : inputStyle
                                        }
                                    />
                                    <div style={{ fontSize: 10.5, color: p.textDim, marginTop: 3 }}>
                                        {_t("qing|candidate_key_helper")}
                                    </div>
                                    {addFieldErrors.key && (
                                        <div role="alert" style={{ fontSize: 11, color: p.danger, marginTop: 2 }}>
                                            {addFieldErrors.key}
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <div style={{ fontSize: 11, color: p.textDim, marginBottom: 3 }}>
                                        {_t("qing|text_daede988")}
                                    </div>
                                    <input
                                        aria-label={_t("qing|text_daede988")}
                                        value={nl}
                                        onChange={(e) => setNl(e.target.value)}
                                        placeholder={_t("qing|text_8c719ba1")}
                                        style={inputStyle}
                                    />
                                </div>
                                <div>
                                    <div style={{ fontSize: 11, color: p.textDim, marginBottom: 3 }}>
                                        {_t("qing|text_c98e118e")}
                                    </div>
                                    <input
                                        aria-label={_t("qing|text_c98e118e")}
                                        aria-invalid={Boolean(addFieldErrors.model)}
                                        value={nm}
                                        onChange={(e) => {
                                            setNm(e.target.value);
                                            if (addFieldErrors.model) {
                                                setAddFieldErrors((prev) => ({ ...prev, model: undefined }));
                                            }
                                        }}
                                        placeholder="deepseek-flash"
                                        style={
                                            addFieldErrors.model ? { ...inputStyle, borderColor: p.danger } : inputStyle
                                        }
                                    />
                                    {addFieldErrors.model && (
                                        <div role="alert" style={{ fontSize: 11, color: p.danger, marginTop: 3 }}>
                                            {addFieldErrors.model}
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <div style={{ fontSize: 11, color: p.textDim, marginBottom: 3 }}>
                                        {_t("qing|text_52fff168")}
                                    </div>
                                    <input
                                        aria-label={_t("qing|text_52fff168")}
                                        aria-invalid={Boolean(addFieldErrors.baseUrl)}
                                        value={nb}
                                        onChange={(e) => {
                                            setNb(e.target.value);
                                            if (addFieldErrors.baseUrl) {
                                                setAddFieldErrors((prev) => ({ ...prev, baseUrl: undefined }));
                                            }
                                        }}
                                        placeholder="https://api.deepseek.com/v1"
                                        style={
                                            addFieldErrors.baseUrl
                                                ? { ...inputStyle, borderColor: p.danger }
                                                : inputStyle
                                        }
                                    />
                                    {addFieldErrors.baseUrl && (
                                        <div role="alert" style={{ fontSize: 11, color: p.danger, marginTop: 3 }}>
                                            {addFieldErrors.baseUrl}
                                        </div>
                                    )}
                                </div>
                                <div style={{ gridColumn: "1 / -1" }}>
                                    <div style={{ fontSize: 11, color: p.textDim, marginBottom: 3 }}>
                                        {_t("qing|reasoning_label")}
                                    </div>
                                    <select
                                        aria-label={_t("qing|reasoning_label")}
                                        value={addReasoning}
                                        onChange={(e) => setAddReasoning(normalizeReasoning(e.target.value))}
                                        style={inputStyle}
                                    >
                                        {REASONING_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                                {reasoningOptionLabel(opt)}
                                            </option>
                                        ))}
                                    </select>
                                    <div style={{ fontSize: 10.5, color: p.textDim, marginTop: 3, lineHeight: 1.45 }}>
                                        {_t("qing|reasoning_helper")}
                                    </div>
                                </div>
                            </div>
                            <div ref={addCredRef} style={{ marginTop: 8 }}>
                                <CredentialSelector
                                    keyEnv={ne}
                                    onKeyEnvChange={setNe}
                                    useNewEnv={addUseNewEnv}
                                    onUseNewEnvChange={(v) => {
                                        setAddUseNewEnv(v);
                                        if (!v && addFieldErrors.newEnv) {
                                            setAddFieldErrors((prev) => ({ ...prev, newEnv: undefined }));
                                        }
                                    }}
                                    newEnvValue={addNewEnvVal}
                                    onNewEnvValueChange={(v) => {
                                        setAddNewEnvVal(v);
                                        if (addFieldErrors.newEnv) {
                                            setAddFieldErrors((prev) => ({ ...prev, newEnv: undefined }));
                                        }
                                    }}
                                    newEnvError={addFieldErrors.newEnv}
                                    creds={creds}
                                    credQuery={credQuery}
                                    onCredQueryChange={setCredQuery}
                                    inputStyle={inputStyle}
                                    dangerColor={p.danger}
                                />
                            </div>
                            <div
                                style={{
                                    marginTop: 10,
                                    padding: "10px 12px",
                                    borderRadius: 10,
                                    background: p.bgAlt,
                                    border: `1px solid ${p.divider}`,
                                }}
                            >
                                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontSize: 13, fontWeight: 600, color: p.text }}>
                                            {_t("qing|candidate_sync_all_title")}
                                        </div>
                                        <div style={{ fontSize: 11.5, color: p.textDim, marginTop: 2 }}>
                                            {_t("qing|candidate_sync_add_hint")}
                                        </div>
                                    </div>
                                    <Switch
                                        checked={addAllScopes}
                                        aria-label={_t("qing|candidate_sync_all_title")}
                                        onChange={setAddAllScopes}
                                    />
                                </div>
                                <div style={{ fontSize: 10.5, color: p.textDim, marginTop: 6, lineHeight: 1.45 }}>
                                    {_t("qing|candidate_sync_add_note")}
                                </div>
                            </div>
                            <div style={{ marginTop: 10 }}>
                                <Button variant="primary" disabled={busy === "add"} onClick={() => void addOne()}>
                                    {busy === "add" ? _t("qing|text_18931020") : _t("qing|text_ba47514d")}
                                </Button>
                            </div>
                        </Card>
                    )}
                    <div
                        style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
                            gap: 12,
                            alignItems: "stretch",
                        }}
                    >
                        {candidates.map((c) => {
                            const active = c.is_current || c.key === cur.key;
                            const selected = selectedKey === c.key;
                            const editing = editingKey === c.key;
                            const reasoningBadge = reasoningShortLabel(c.reasoning_effort);
                            return (
                                <Card
                                    key={c.key}
                                    onClick={() => setSelectedKey((prev) => (prev === c.key ? null : c.key))}
                                    style={{
                                        height: "100%",
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 6,
                                        opacity: busy && busy !== c.key ? 0.6 : 1,
                                        borderColor: active ? p.accent : p.divider,
                                    }}
                                >
                                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div
                                                style={{
                                                    display: "flex",
                                                    alignItems: "center",
                                                    gap: 8,
                                                    flexWrap: "wrap",
                                                }}
                                            >
                                                <span
                                                    style={{
                                                        font: "var(--cpd-font-body-md-semibold)",
                                                        color: p.text,
                                                        overflow: "hidden",
                                                        textOverflow: "ellipsis",
                                                        whiteSpace: "nowrap",
                                                    }}
                                                >
                                                    {c.label || c.model || c.key}
                                                </span>
                                                {active && (
                                                    <span className="qing-chip qing-chip--accent">
                                                        {_t("qing|text_fa48e893")}
                                                    </span>
                                                )}
                                                {reasoningBadge && (
                                                    <span className="qing-chip">
                                                        {_t("qing|reasoning_badge", { v0: reasoningBadge })}
                                                    </span>
                                                )}
                                            </div>
                                            <div
                                                style={{
                                                    font: "var(--cpd-font-body-sm-regular)",
                                                    color: p.textDim,
                                                    marginTop: 3,
                                                    wordBreak: "break-all",
                                                }}
                                            >
                                                {[c.model, c.base_url].filter(Boolean).join(" · ")}
                                            </div>
                                        </div>
                                        {!active && (
                                            <Button
                                                variant="primary"
                                                disabled={Boolean(busy)}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void swap(c.key, c.label || c.model);
                                                }}
                                            >
                                                {busy === c.key
                                                    ? _t("qing|text_ad0196c8")
                                                    : _t("qing|model_switch_btn")}
                                            </Button>
                                        )}
                                    </div>
                                    <div
                                        style={{
                                            display: "flex",
                                            gap: 10,
                                            marginTop: "auto",
                                            paddingTop: 8,
                                            borderTop: `1px solid ${p.divider}`,
                                            font: "var(--cpd-font-body-xs-regular)",
                                            color: p.textDim,
                                            alignItems: "center",
                                            flexWrap: "wrap",
                                        }}
                                    >
                                        {c.key_env ? <span>{c.key_env}</span> : null}
                                        {c.has_key === false && (
                                            <span style={{ color: p.danger }}>{_t("qing|text_69415a73")}</span>
                                        )}
                                        {c.shared_endpoint && <span>{_t("qing|text_c3196258")}</span>}
                                        <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
                                            <Button
                                                size="sm"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (editing) setEditingKey(null);
                                                    else startEditCandidate(c);
                                                }}
                                            >
                                                {editing ? _t("qing|text_2cd0f3be") : _t("qing|text_05183656")}
                                            </Button>
                                            <Button
                                                size="sm"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void testOne(c.key);
                                                }}
                                                disabled={busy === `test:${c.key}`}
                                            >
                                                {busy === `test:${c.key}`
                                                    ? _t("qing|text_458748c7")
                                                    : _t("qing|text_6aa8f49c")}
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="danger"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void removeOne(c);
                                                }}
                                                disabled={busy === `del:${c.key}`}
                                            >
                                                {_t("qing|text_2f9daa82")}
                                            </Button>
                                        </span>
                                    </div>
                                    {selected && !editing && (
                                        <div
                                            style={{
                                                marginTop: 6,
                                                paddingTop: 8,
                                                borderTop: `1px solid ${p.divider}`,
                                                font: "var(--cpd-font-body-xs-regular)",
                                                color: p.textDim,
                                                display: "grid",
                                                gridTemplateColumns: "auto 1fr",
                                                gap: "4px 12px",
                                            }}
                                        >
                                            <span>{_t("qing|text_66e7500a")}</span>
                                            <span style={{ color: p.text, fontFamily: "ui-monospace, monospace" }}>
                                                {c.key}
                                            </span>
                                            {c.api_mode && (
                                                <>
                                                    <span>{_t("qing|text_a9fd1ddb")}</span>
                                                    <span style={{ color: p.text }}>{statusLabel(c.api_mode)}</span>
                                                </>
                                            )}
                                            {c.base_url && (
                                                <>
                                                    <span>{_t("qing|text_52fff168")}</span>
                                                    <span style={{ color: p.text, wordBreak: "break-all" }}>
                                                        {c.base_url}
                                                    </span>
                                                </>
                                            )}
                                            <span>{_t("qing|reasoning_label")}</span>
                                            <span style={{ color: p.text }}>
                                                {reasoningOptionLabel(normalizeReasoning(c.reasoning_effort))}
                                            </span>
                                        </div>
                                    )}
                                    {editing && (
                                        <div
                                            onClick={(e) => e.stopPropagation()}
                                            onKeyDown={(e) => e.stopPropagation()}
                                            role="presentation"
                                            style={{
                                                marginTop: 6,
                                                paddingTop: 8,
                                                borderTop: `1px solid ${p.divider}`,
                                                display: "grid",
                                                gap: 8,
                                            }}
                                        >
                                            <div
                                                ref={editTopRef}
                                                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}
                                            >
                                                <div>
                                                    <div
                                                        style={{
                                                            font: "var(--cpd-font-body-xs-regular)",
                                                            color: p.textDim,
                                                            marginBottom: 3,
                                                        }}
                                                    >
                                                        {_t("qing|text_daede988")}
                                                    </div>
                                                    <input
                                                        aria-label={_t("qing|text_daede988")}
                                                        value={editLabelVal}
                                                        onChange={(e) => setEditLabelVal(e.target.value)}
                                                        style={inputStyle}
                                                    />
                                                </div>
                                                <div>
                                                    <div
                                                        style={{
                                                            font: "var(--cpd-font-body-xs-regular)",
                                                            color: p.textDim,
                                                            marginBottom: 3,
                                                        }}
                                                    >
                                                        {_t("qing|text_c98e118e")}
                                                    </div>
                                                    <input
                                                        aria-label={_t("qing|text_c98e118e")}
                                                        aria-invalid={Boolean(editFieldErrors.model)}
                                                        value={editModelVal}
                                                        onChange={(e) => {
                                                            setEditModelVal(e.target.value);
                                                            if (editFieldErrors.model) {
                                                                setEditFieldErrors((prev) => ({
                                                                    ...prev,
                                                                    model: undefined,
                                                                }));
                                                            }
                                                        }}
                                                        style={
                                                            editFieldErrors.model
                                                                ? { ...inputStyle, borderColor: p.danger }
                                                                : inputStyle
                                                        }
                                                    />
                                                    {editFieldErrors.model && (
                                                        <div
                                                            role="alert"
                                                            style={{ fontSize: 11, color: p.danger, marginTop: 3 }}
                                                        >
                                                            {editFieldErrors.model}
                                                        </div>
                                                    )}
                                                </div>
                                                <div>
                                                    <div
                                                        style={{
                                                            font: "var(--cpd-font-body-xs-regular)",
                                                            color: p.textDim,
                                                            marginBottom: 3,
                                                        }}
                                                    >
                                                        {_t("qing|text_52fff168")}
                                                    </div>
                                                    <input
                                                        aria-label={_t("qing|text_52fff168")}
                                                        aria-invalid={Boolean(editFieldErrors.baseUrl)}
                                                        value={editBaseVal}
                                                        onChange={(e) => {
                                                            setEditBaseVal(e.target.value);
                                                            if (editFieldErrors.baseUrl) {
                                                                setEditFieldErrors((prev) => ({
                                                                    ...prev,
                                                                    baseUrl: undefined,
                                                                }));
                                                            }
                                                        }}
                                                        style={
                                                            editFieldErrors.baseUrl
                                                                ? { ...inputStyle, borderColor: p.danger }
                                                                : inputStyle
                                                        }
                                                    />
                                                    {editFieldErrors.baseUrl && (
                                                        <div
                                                            role="alert"
                                                            style={{ fontSize: 11, color: p.danger, marginTop: 3 }}
                                                        >
                                                            {editFieldErrors.baseUrl}
                                                        </div>
                                                    )}
                                                </div>
                                                <div>
                                                    <div
                                                        style={{
                                                            font: "var(--cpd-font-body-xs-regular)",
                                                            color: p.textDim,
                                                            marginBottom: 3,
                                                        }}
                                                    >
                                                        {_t("qing|reasoning_label")}
                                                    </div>
                                                    <select
                                                        aria-label={_t("qing|reasoning_label")}
                                                        value={editReasoning}
                                                        onChange={(e) =>
                                                            setEditReasoning(normalizeReasoning(e.target.value))
                                                        }
                                                        style={inputStyle}
                                                    >
                                                        {REASONING_OPTIONS.map((opt) => (
                                                            <option key={opt} value={opt}>
                                                                {reasoningOptionLabel(opt)}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div
                                                    style={{
                                                        gridColumn: "1 / -1",
                                                        fontSize: 10.5,
                                                        color: p.textDim,
                                                        lineHeight: 1.45,
                                                    }}
                                                >
                                                    {_t("qing|reasoning_helper")}
                                                </div>
                                                <div ref={editCredRef} style={{ gridColumn: "1 / -1" }}>
                                                    <CredentialSelector
                                                        keyEnv={editKeyEnvVal}
                                                        onKeyEnvChange={setEditKeyEnvVal}
                                                        useNewEnv={editUseNewEnv}
                                                        onUseNewEnvChange={(v) => {
                                                            setEditUseNewEnv(v);
                                                            if (!v && editFieldErrors.newEnv) {
                                                                setEditFieldErrors((prev) => ({
                                                                    ...prev,
                                                                    newEnv: undefined,
                                                                }));
                                                            }
                                                        }}
                                                        newEnvValue={editNewEnvVal}
                                                        onNewEnvValueChange={(v) => {
                                                            setEditNewEnvVal(v);
                                                            if (editFieldErrors.newEnv) {
                                                                setEditFieldErrors((prev) => ({
                                                                    ...prev,
                                                                    newEnv: undefined,
                                                                }));
                                                            }
                                                        }}
                                                        newEnvError={editFieldErrors.newEnv}
                                                        creds={creds}
                                                        credQuery={credQuery}
                                                        onCredQueryChange={setCredQuery}
                                                        inputStyle={inputStyle}
                                                        dangerColor={p.danger}
                                                    />
                                                </div>
                                            </div>
                                            <div
                                                style={{
                                                    padding: "10px 12px",
                                                    borderRadius: 10,
                                                    background: p.bgAlt,
                                                    border: `1px solid ${p.divider}`,
                                                }}
                                            >
                                                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                                    <div style={{ flex: 1, minWidth: 0 }}>
                                                        <div style={{ fontSize: 13, fontWeight: 600, color: p.text }}>
                                                            {_t("qing|candidate_sync_all_title")}
                                                        </div>
                                                        <div style={{ fontSize: 11.5, color: p.textDim, marginTop: 2 }}>
                                                            {editSyncHint(c)}
                                                        </div>
                                                    </div>
                                                    <Switch
                                                        checked={editAllScopes}
                                                        aria-label={_t("qing|candidate_sync_all_title")}
                                                        onChange={setEditAllScopes}
                                                    />
                                                </div>
                                                <div
                                                    style={{
                                                        fontSize: 10.5,
                                                        color: p.textDim,
                                                        marginTop: 6,
                                                        lineHeight: 1.45,
                                                    }}
                                                >
                                                    {_t("qing|candidate_sync_edit_note")}
                                                </div>
                                            </div>
                                            <div style={{ display: "flex", gap: 8 }}>
                                                <Button
                                                    variant="primary"
                                                    disabled={busy === `edit:${c.key}`}
                                                    onClick={() => void saveEditCandidate(c)}
                                                >
                                                    {busy === `edit:${c.key}`
                                                        ? _t("qing|text_ff509c9b")
                                                        : _t("qing|text_a3030bf8")}
                                                </Button>
                                                <Button onClick={() => setEditingKey(null)}>
                                                    {_t("qing|text_2cd0f3be")}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </Card>
                            );
                        })}
                    </div>
                </>

                {auxiliaryList.length > 0 && (
                    <>
                        <div
                            style={{
                                font: "var(--cpd-font-body-sm-semibold)",
                                color: p.text,
                                margin: "18px 0 8px",
                            }}
                        >
                            {_t("qing|model_auxiliary_title")}
                        </div>
                        <div
                            style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
                                gap: 12,
                                alignItems: "stretch",
                            }}
                        >
                            {auxiliaryList.map((aux, i) => {
                                const auxTitle = aux.label || aux.key || aux.model;
                                const auxSummary = [aux.model, aux.base_url].filter(Boolean).join(" · ") || "—";
                                const selectedCandidateKey = matchAuxiliaryCandidateKey(aux, candidates);
                                const isAuxBusy = busy === `aux:${aux.key || ""}`;
                                const noCandidates = candidates.length === 0;
                                return (
                                    <Card
                                        key={aux.key || aux.model || i}
                                        style={{
                                            height: "100%",
                                            display: "flex",
                                            flexDirection: "column",
                                            gap: 6,
                                        }}
                                    >
                                        <div style={{ font: "var(--cpd-font-body-md-semibold)", color: p.text }}>
                                            {auxTitle}
                                        </div>
                                        <div
                                            style={{
                                                font: "var(--cpd-font-body-sm-regular)",
                                                color: p.textDim,
                                                wordBreak: "break-all",
                                            }}
                                        >
                                            {auxSummary}
                                        </div>
                                        <div
                                            style={{
                                                marginTop: "auto",
                                                paddingTop: 8,
                                                borderTop: `1px solid ${p.divider}`,
                                                display: "flex",
                                                flexDirection: "column",
                                                gap: 4,
                                            }}
                                        >
                                            <select
                                                aria-label={_t("qing|auxiliary_select_label", { v0: auxTitle })}
                                                value={selectedCandidateKey}
                                                disabled={noCandidates || isAuxBusy}
                                                onChange={(e) => void switchAuxiliary(aux, e.target.value)}
                                                style={{
                                                    ...inputStyle,
                                                    opacity: noCandidates || isAuxBusy ? 0.6 : 1,
                                                    cursor: noCandidates || isAuxBusy ? "not-allowed" : "pointer",
                                                }}
                                            >
                                                {selectedCandidateKey === AUXILIARY_CURRENT_VALUE && (
                                                    <option value={AUXILIARY_CURRENT_VALUE}>
                                                        {noCandidates && auxSummary === "—"
                                                            ? _t("qing|auxiliary_no_candidates")
                                                            : auxSummary}
                                                    </option>
                                                )}
                                                {candidates.map((c) => {
                                                    const cTitle = c.label || c.model || c.key;
                                                    const cDetail = [c.model, c.base_url].filter(Boolean).join(" · ");
                                                    const optionText =
                                                        cDetail && cDetail !== cTitle
                                                            ? `${cTitle} (${cDetail})`
                                                            : cTitle;
                                                    return (
                                                        <option key={c.key} value={c.key}>
                                                            {optionText}
                                                        </option>
                                                    );
                                                })}
                                            </select>
                                            {noCandidates && (
                                                <div
                                                    style={{
                                                        font: "var(--cpd-font-body-xs-regular)",
                                                        color: p.textDim,
                                                    }}
                                                >
                                                    {_t("qing|auxiliary_no_candidates")}
                                                </div>
                                            )}
                                        </div>
                                    </Card>
                                );
                            })}
                        </div>
                    </>
                )}

                <div style={{ display: "flex", alignItems: "center", margin: "18px 0 8px" }}>
                    <span style={{ font: "var(--cpd-font-body-sm-semibold)", color: p.text }}>
                        {_t("qing|text_f40bbf98")}
                    </span>
                    <span style={{ marginLeft: "auto" }}>
                        <Button onClick={() => (editingFallback ? setEditingFallback(false) : startEditFallback())}>
                            {editingFallback ? _t("qing|text_2cd0f3be") : _t("qing|text_d75d9516")}
                        </Button>
                    </span>
                </div>

                {editingFallback ? (
                    <Card style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        <div style={{ font: "var(--cpd-font-body-xs-regular)", color: p.textDim }}>
                            {_t("qing|fallback_list_hint")}
                        </div>
                        {fallbackDraft.length === 0 ? (
                            <div style={{ font: "var(--cpd-font-body-sm-regular)", color: p.textDim }}>
                                {_t("qing|fallback_empty_chain")}
                            </div>
                        ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                {fallbackDraft.map((item, i) => (
                                    <div
                                        key={`${item.key}:${item.model}:${item.base_url}`}
                                        style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 10,
                                            padding: "10px 12px",
                                            borderRadius: 8,
                                            border: `1px solid ${p.divider}`,
                                            background: p.bg,
                                        }}
                                    >
                                        <span
                                            style={{
                                                width: 22,
                                                height: 22,
                                                borderRadius: 6,
                                                background: p.accentSoft,
                                                color: p.accent,
                                                font: "var(--cpd-font-body-xs-semibold)",
                                                display: "inline-flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                flexShrink: 0,
                                            }}
                                        >
                                            {i + 1}
                                        </span>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div
                                                style={{
                                                    font: "var(--cpd-font-body-md-semibold)",
                                                    color: p.text,
                                                }}
                                            >
                                                {item.label || item.model}
                                            </div>
                                            <div
                                                style={{
                                                    font: "var(--cpd-font-body-xs-regular)",
                                                    color: p.textDim,
                                                    wordBreak: "break-all",
                                                }}
                                            >
                                                {[item.model, item.base_url].filter(Boolean).join(" · ")}
                                            </div>
                                        </div>
                                        <div style={{ display: "flex", gap: 6 }}>
                                            <Button
                                                disabled={busy === "fallback" || i === 0}
                                                aria-label={_t("qing|text_f853a70b")}
                                                onClick={() => moveFallbackDraft(i, -1)}
                                            >
                                                ↑
                                            </Button>
                                            <Button
                                                disabled={busy === "fallback" || i === fallbackDraft.length - 1}
                                                aria-label={_t("qing|text_e75e8b4e")}
                                                onClick={() => moveFallbackDraft(i, 1)}
                                            >
                                                ↓
                                            </Button>
                                            <Button
                                                disabled={busy === "fallback"}
                                                onClick={() =>
                                                    setFallbackDraft((prev) => prev.filter((_, idx) => idx !== i))
                                                }
                                            >
                                                {_t("qing|text_2f9daa82")}
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {candidates.length > 0 && (
                            <>
                                <div style={{ font: "var(--cpd-font-body-sm-semibold)", color: p.text }}>
                                    {_t("qing|fallback_pick_candidates")}
                                </div>
                                <div
                                    style={{
                                        display: "grid",
                                        gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
                                        gap: 8,
                                    }}
                                >
                                    {candidates.map((c) => {
                                        const cid = c.key || c.model;
                                        const checked = fallbackDraft.some(
                                            (item) =>
                                                item.key === cid ||
                                                (item.model === c.model && item.base_url === c.base_url),
                                        );
                                        return (
                                            <label
                                                key={cid}
                                                aria-label={c.label || c.model || cid}
                                                style={{
                                                    display: "flex",
                                                    alignItems: "flex-start",
                                                    gap: 8,
                                                    padding: "8px 10px",
                                                    borderRadius: 8,
                                                    border: `1px solid ${p.divider}`,
                                                    background: p.bg,
                                                    cursor: "pointer",
                                                }}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    disabled={busy === "fallback"}
                                                    onChange={() => toggleFallbackCandidate(c)}
                                                />
                                                <div style={{ minWidth: 0 }}>
                                                    <div
                                                        style={{
                                                            font: "var(--cpd-font-body-sm-semibold)",
                                                            color: p.text,
                                                        }}
                                                    >
                                                        {c.label || c.model || cid}
                                                    </div>
                                                    <div
                                                        style={{
                                                            font: "var(--cpd-font-body-xs-regular)",
                                                            color: p.textDim,
                                                            wordBreak: "break-all",
                                                        }}
                                                    >
                                                        {[c.model, c.base_url].filter(Boolean).join(" · ")}
                                                    </div>
                                                </div>
                                            </label>
                                        );
                                    })}
                                </div>
                            </>
                        )}
                        <div style={{ display: "flex", gap: 8 }}>
                            <Button
                                variant="primary"
                                disabled={busy === "fallback"}
                                onClick={() => void saveFallbackDraft()}
                            >
                                {busy === "fallback" ? _t("qing|text_ff509c9b") : _t("qing|text_a3030bf8")}
                            </Button>
                            <Button onClick={() => setEditingFallback(false)}>{_t("qing|text_2cd0f3be")}</Button>
                        </div>
                    </Card>
                ) : Array.isArray(data?.fallback) && data.fallback.length > 0 ? (
                    <div className="qing-list">
                        {data.fallback.map((f: any, i: number) => (
                            <div
                                key={typeof f === "string" ? f : f.key || f.model || i}
                                className="qing-list-row"
                                style={{
                                    font: "var(--cpd-font-body-sm-regular)",
                                    color: p.text,
                                }}
                            >
                                <span style={{ font: "var(--cpd-font-body-xs-semibold)", color: p.textDim }}>
                                    {i + 1}.
                                </span>
                                <span>
                                    {typeof f === "string" ? f : f.label || f.model || f.key || JSON.stringify(f)}
                                </span>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div style={{ font: "var(--cpd-font-body-sm-regular)", color: p.textDim }}>
                        {_t("qing|fallback_empty_chain")}
                    </div>
                )}
            </Scroll>
            {toast && (
                <div role="status" aria-live="polite" className="qing-toast">
                    {toast}
                </div>
            )}
        </>
    );
};
