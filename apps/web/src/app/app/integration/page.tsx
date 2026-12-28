"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, Code2, Copy, Eye, EyeOff, KeyRound, Link2, Plus, QrCode, RotateCcw, Send, Trash2, Webhook } from "lucide-react";
import { ConfirmModal, CopyButton, EmptyState, PageHeader, Skeleton, Spinner, StatusBadge, cn, formatDate } from "@/components/ui";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";
import { WEBHOOK_EVENTS } from "@recurla/shared";

interface PlanLite {
  id: string;
  name: string;
  token: string;
  amount: string;
  intervalSecs: number;
  checkoutUrl: string;
  active: boolean;
}

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: number | null;
  revokedAt: number | null;
  createdAt: number;
  active: boolean;
}

interface Webhook {
  id: string;
  url: string;
  secret: string;
  active: boolean;
  createdAt: number;
}

interface WebhookLog {
  id: string;
  event: string;
  responseCode: number | null;
  ok: boolean;
  error: string | null;
  createdAt: number;
}

function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="overflow-hidden rounded-[12px] border border-subtle bg-[#0e1117]">
      <div className="flex items-center justify-between border-b border-subtle px-4 py-2">
        <span className="mono text-[11.5px] text-faint">{title}</span>
        <CopyButton value={code} label="Copy" />
      </div>
      <pre className="mono scrollbar-thin overflow-x-auto p-4 text-[12.5px] leading-relaxed text-ink">{code}</pre>
    </div>
  );
}

export default function IntegrationPage() {
  const toast = useToast();
  const [plans, setPlans] = useState<PlanLite[]>([]);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [hooks, setHooks] = useState<Webhook[]>([]);
  const [logs, setLogs] = useState<WebhookLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<string>("");
  const [newKeyName, setNewKeyName] = useState("");
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [keyBusy, setKeyBusy] = useState(false);
  const [hookUrl, setHookUrl] = useState("");
  const [hookBusy, setHookBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [deleting, setDeleting] = useState<{ kind: "key" | "hook"; id: string; label: string } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, k, w, l] = await Promise.all([
        apiFetch<{ plans: PlanLite[] }>("/api/plans"),
        apiFetch<{ apiKeys: ApiKey[] }>("/api/api-keys"),
        apiFetch<{ webhooks: Webhook[] }>("/api/webhooks"),
        apiFetch<{ logs: WebhookLog[] }>("/api/webhooks/logs"),
      ]);
      setPlans(p.plans);
      setKeys(k.apiKeys);
      setHooks(w.webhooks);
      setLogs(l.logs);
      setSelectedPlan((cur) => cur || p.plans.find((x) => x.active)?.id || p.plans[0]?.id || "");
    } catch (e) {
      toast.error("Could not load integration data", errorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const plan = useMemo(() => plans.find((p) => p.id === selectedPlan) ?? null, [plans, selectedPlan]);
  const origin = typeof window !== "undefined" ? window.location.origin : "https://recurla.com";

  const sdkCode = `import { Recurla } from "@recurla/sdk";

const recurla = new Recurla({ apiKey: process.env.RECURLA_KEY! });
const link = await recurla.checkout.createLink({ planId: "${plan?.id ?? "plan_abc"}" });
// link.url → ${plan?.checkoutUrl ?? `${origin}/pay/plan_abc`}`;

// React:
// import { RecurlaButton } from "@recurla/sdk/react";
// <RecurlaButton planId="${plan?.id ?? "plan_abc"}" />`;

  const webhookCode = `// Verify X-Recurla-Signature: "t=<unix>,v1=<hmac_sha256(secret, t + '.' + rawBody)>"
import { verifyWebhookSignature } from "@recurla/sdk";

app.post("/webhooks/recurla", express.raw({ type: "application/json" }), (req, res) => {
  const raw = req.body.toString("utf8");
  const ok = verifyWebhookSignature(process.env.RECURLA_WEBHOOK_SECRET!, raw, req.header("X-Recurla-Signature")!);
  if (!ok) return res.sendStatus(400);
  const event = JSON.parse(raw); // { id, event, createdAt, data }
  if (event.event === "payment.succeeded") { /* unlock access, send receipt, ... */ }
  res.sendStatus(200);
});`;

  async function createKey(e: FormEvent) {
    e.preventDefault();
    setKeyBusy(true);
    try {
      const res = await apiFetch<{ key: string }>("/api/api-keys", { method: "POST", body: { name: newKeyName.trim() || "Default key" } });
      setFreshKey(res.key);
      setNewKeyName("");
      toast.success("API key created", "Copy it now — it won't be shown again.");
      await load();
    } catch (err) {
      toast.error("Could not create API key", errorMessage(err));
    } finally {
      setKeyBusy(false);
    }
  }

  async function addHook(e: FormEvent) {
    e.preventDefault();
    setHookBusy(true);
    try {
      const res = await apiFetch<{ webhook: Webhook }>("/api/webhooks", { method: "POST", body: { url: hookUrl.trim() } });
      toast.success("Webhook added", "Use the signing secret to verify deliveries.");
      setHookUrl("");
      await load();
      void res;
    } catch (err) {
      toast.error("Could not add webhook", errorMessage(err));
    } finally {
      setHookBusy(false);
    }
  }

  async function testHook(id: string) {
    setTestingId(id);
    try {
      const res = await apiFetch<{ results: { ok: boolean; status?: number; error?: string } | null }>(`/api/webhooks/${id}/test`, { method: "POST" });
      const r = res.results;
      if (r?.ok) toast.success("Test delivered", `Endpoint answered HTTP ${r.status}`);
      else toast.error("Test failed", r?.error ?? "Endpoint did not accept the delivery");
      await load();
    } catch (err) {
      toast.error("Test failed", errorMessage(err));
    } finally {
      setTestingId(null);
    }
  }

  async function toggleHook(h: Webhook) {
    try {
      await apiFetch(`/api/webhooks/${h.id}`, { method: "PATCH", body: { active: !h.active } });
      await load();
    } catch (err) {
      toast.error("Could not update webhook", errorMessage(err));
    }
  }

  async function rotateSecret(h: Webhook) {
    try {
      await apiFetch(`/api/webhooks/${h.id}`, { method: "PATCH", body: { rotateSecret: true } });
      toast.success("Signing secret rotated", "Update your endpoint with the new secret.");
      await load();
    } catch (err) {
      toast.error("Could not rotate secret", errorMessage(err));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setConfirmBusy(true);
    try {
      if (deleting.kind === "key") await apiFetch(`/api/api-keys/${deleting.id}`, { method: "DELETE" });
      else await apiFetch(`/api/webhooks/${deleting.id}`, { method: "DELETE" });
      toast.success(deleting.kind === "key" ? "API key revoked" : "Webhook deleted");
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  }

  if (loading) {
    return (
      <>
        <PageHeader title="Integration" subtitle="Checkout links, SDK, API keys and webhooks." />
        <div className="space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44" />)}</div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Integration" subtitle="Everything you need to plug Recurla into your product: checkout links, SDK, API keys and signed webhooks." />

      <div className="flex flex-col gap-5">
        {/* CHECKOUT LINKS */}
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-accent2"><Link2 size={17} /></span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">Checkout links & QR</h2>
              <p className="text-[12.5px] text-faint">Share a link, embed the SDK button or print the QR code.</p>
            </div>
          </div>
          {plans.length === 0 ? (
            <EmptyState icon={Link2} title="No plans yet" message="Create a plan first — its checkout link is generated automatically." />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
              <div>
                <label className="label" htmlFor="int-plan">Plan</label>
                <select id="int-plan" className="input" value={selectedPlan} onChange={(e) => setSelectedPlan(e.target.value)}>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? "" : " (paused)"}</option>)}
                </select>
                {plan ? (
                  <>
                    <div className="mono mt-3 flex items-center gap-2 rounded-[12px] border border-subtle bg-[#0e1117] py-2.5 pr-2 pl-4">
                      <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{plan.checkoutUrl}</span>
                      <CopyButton value={plan.checkoutUrl} label="Copy link" />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 text-[12.5px] text-faint">
                      <span className="badge border-subtle bg-elevated text-muted">{plan.token}</span>
                      <span className="badge border-subtle bg-elevated text-muted">plan id: <span className="mono">{plan.id}</span></span>
                      {!plan.active ? <StatusBadge status="paused" /> : null}
                    </div>
                  </>
                ) : null}
              </div>
              {plan ? (
                <div className="flex flex-col items-center justify-center rounded-[14px] border border-subtle bg-[#0e1117] p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/qr?data=${encodeURIComponent(plan.checkoutUrl)}`} alt="Checkout QR code" width={168} height={168} className="h-[168px] w-[168px] rounded-[10px] bg-[#EDF0F7] p-2" />
                  <div className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-faint"><QrCode size={13} /> Scan to open checkout</div>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* SDK */}
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-accent2"><Code2 size={17} /></span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">SDK</h2>
              <p className="text-[12.5px] text-faint">TypeScript client + drop-in React button. Works with any API key below.</p>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <CodeBlock title="terminal" code={`npm i @recurla/sdk`} />
            <CodeBlock title="create a checkout link" code={sdkCode} />
          </div>
        </section>

        {/* API KEYS */}
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-accent2"><KeyRound size={17} /></span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">API keys</h2>
              <p className="text-[12.5px] text-faint">Keys are stored hashed. Use them as <span className="mono">Authorization: Bearer rk_…</span> against /api/v1/* and the SDK.</p>
            </div>
          </div>
          <form onSubmit={createKey} className="mb-4 flex flex-wrap gap-2.5">
            <input className="input max-w-xs flex-1" placeholder="Key name (e.g. Production)" value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} maxLength={60} />
            <button className="btn-primary" type="submit" disabled={keyBusy}>{keyBusy ? <Spinner /> : <Plus size={15} />} Create API key</button>
          </form>
          {freshKey ? (
            <div className="mb-4 rounded-[12px] border border-success/35 bg-success/10 p-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-success"><Check size={15} /> Copy your new API key now — it will not be shown again</div>
              <div className="mono mt-2 flex items-center gap-2 rounded-[10px] border border-subtle bg-[#0e1117] py-2 pr-2 pl-3 text-[12.5px] text-ink">
                <span className="min-w-0 flex-1 break-all">{freshKey}</span>
                <CopyButton value={freshKey} label="Copy" />
              </div>
              <button className="mt-2 text-[12px] text-muted underline" onClick={() => setFreshKey(null)}>I have saved it</button>
            </div>
          ) : null}
          {keys.length === 0 ? (
            <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-4 text-[13px] text-faint">No API keys yet.</div>
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-subtle">
              {keys.map((k) => (
                <div key={k.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle/70 bg-[#0e1117] px-4 py-3 last:border-b-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-medium text-ink">{k.name}</span>
                      {k.active ? <span className="badge border-success/30 bg-success/10 text-success">Active</span> : <span className="badge border-subtle bg-elevated text-faint">Revoked</span>}
                    </div>
                    <div className="mono mt-0.5 text-[12px] text-faint">{k.prefix}•••••••••••• · created {formatDate(k.createdAt)} · last used {k.lastUsedAt ? formatDate(k.lastUsedAt, true) : "never"}</div>
                  </div>
                  {k.active ? (
                    <button className="btn-ghost btn-sm text-danger/90 hover:text-danger" onClick={() => setDeleting({ kind: "key", id: k.id, label: k.name })}>
                      <Trash2 size={14} /> Revoke
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* WEBHOOKS */}
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-accent2"><Webhook size={17} /></span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">Webhooks</h2>
              <p className="text-[12.5px] text-faint">We POST a JSON envelope to your endpoint after every event, signed with HMAC-SHA256.</p>
            </div>
          </div>

          <div className="mb-4 flex flex-wrap gap-1.5">
            {WEBHOOK_EVENTS.map((ev) => (
              <span key={ev} className="mono rounded-full border border-subtle bg-[#0e1117] px-2.5 py-1 text-[11.5px] text-muted">{ev}</span>
            ))}
          </div>

          <form onSubmit={addHook} className="mb-4 flex flex-wrap gap-2.5">
            <input className="input min-w-[240px] flex-1" type="url" placeholder="https://your-app.com/api/recurla-webhook" value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} required />
            <button className="btn-primary" type="submit" disabled={hookBusy}>{hookBusy ? <Spinner /> : <Plus size={15} />} Add endpoint</button>
          </form>

          {hooks.length === 0 ? (
            <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-4 text-[13px] text-faint">No endpoints yet. Add one above to receive <span className="mono">payment.succeeded</span> and friends.</div>
          ) : (
            <div className="flex flex-col gap-3">
              {hooks.map((h) => (
                <div key={h.id} className="rounded-[12px] border border-subtle bg-[#0e1117] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", h.active ? "bg-success" : "bg-faint")} />
                      <span className="mono truncate text-[13px] text-ink">{h.url}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button className="btn-secondary btn-sm" onClick={() => void testHook(h.id)} disabled={testingId === h.id || !h.active}>
                        {testingId === h.id ? <Spinner /> : <Send size={13} />} Test
                      </button>
                      <button className="btn-ghost btn-sm" onClick={() => void toggleHook(h)}>{h.active ? "Disable" : "Enable"}</button>
                      <button className="btn-ghost btn-sm" onClick={() => void rotateSecret(h)} title="Rotate signing secret"><RotateCcw size={13} /></button>
                      <button className="btn-ghost btn-sm text-danger/90 hover:text-danger" onClick={() => setDeleting({ kind: "hook", id: h.id, label: h.url })}><Trash2 size={14} /></button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-[11.5px] font-semibold tracking-wide text-faint uppercase">Signing secret</span>
                    <span className="mono min-w-0 flex-1 basis-[260px] truncate text-[12px] text-muted">{revealed[h.id] ? h.secret : `${h.secret.slice(0, 10)}${"•".repeat(18)}`}</span>
                    <button className="btn-ghost btn-sm" onClick={() => setRevealed((r) => ({ ...r, [h.id]: !r[h.id] }))}>{revealed[h.id] ? <EyeOff size={13} /> : <Eye size={13} />} {revealed[h.id] ? "Hide" : "Reveal"}</button>
                    <CopyButton value={h.secret} label="Copy" />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5">
            <CodeBlock title="verify a webhook (Node.js / Express)" code={webhookCode} />
          </div>

          <div className="mt-5">
            <h3 className="mb-2.5 text-[14px] font-semibold text-ink">Recent deliveries</h3>
            {logs.length === 0 ? (
              <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-4 text-[13px] text-faint">No deliveries yet.</div>
            ) : (
              <div className="overflow-x-auto rounded-[12px] border border-subtle">
                <table className="table-base min-w-[520px]">
                  <thead>
                    <tr><th>Time</th><th>Event</th><th>Result</th><th>Response</th></tr>
                  </thead>
                  <tbody>
                    {logs.slice(0, 15).map((l) => (
                      <tr key={l.id} className="bg-[#0e1117]">
                        <td className="whitespace-nowrap text-muted">{formatDate(l.createdAt, true)}</td>
                        <td className="mono text-[12.5px] text-ink">{l.event}</td>
                        <td>{l.ok ? <StatusBadge status="success" label="Delivered" /> : <StatusBadge status="failed" label="Failed" />}</td>
                        <td className="mono text-[12.5px] text-muted">{l.responseCode ?? l.error ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>

      <ConfirmModal
        open={deleting !== null}
        onClose={() => { if (!confirmBusy) setDeleting(null); }}
        onConfirm={() => void confirmDelete()}
        title={deleting?.kind === "key" ? "Revoke this API key?" : "Delete this webhook?"}
        confirmLabel={deleting?.kind === "key" ? "Revoke key" : "Delete webhook"}
        danger
        busy={confirmBusy}
      >
        <p>{deleting?.kind === "key" ? "Requests using this key will immediately start failing. This cannot be undone." : "Deliveries to this endpoint stop immediately. This cannot be undone."}</p>
        <p className="mono mt-2 break-all text-[12.5px] text-ink">{deleting?.label}</p>
      </ConfirmModal>
    </>
  );
}
