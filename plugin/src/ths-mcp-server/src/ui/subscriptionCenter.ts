type Checkout = {
  id: string;
  planId: string;
  amountFen: number;
  status: string;
  cashierUrl?: string | null;
  expiresAtUtc?: string | null;
  paidAtUtc?: string | null;
};

type SubscriptionState = {
  connectionStatus: "unlinked" | "link_pending" | "linked" | "offline";
  entitlement: "free" | "full";
  deviceIdSuffix: string;
  accountEmail?: string | null;
  subscriptionExpiresAtUtc?: string | null;
  localLeaseExpiresAtUtc?: string | null;
  pendingCheckout?: Checkout | null;
  actionUrl?: string | null;
  actionLabel?: string | null;
  message?: string | null;
  serverReachable: boolean;
  canPurchase: boolean;
  commerceMode: "account_only" | "external_subscription";
  pricing: { currency: string; monthlyFen: number; yearlyFen: number };
  upgradeContext?: UpgradeContext | null;
};

type UpgradeContext = {
  code: "subscription_required" | "free_quota_exhausted" | string;
  requestedTool: string;
  featureTitle: string;
  message: string;
  quota?: { title: string; dailyLimit: number; used: number; remaining: number } | null;
};

type SubscriptionOpenAiBridge = {
  callTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  notifyIntrinsicHeight?: () => void;
  toolOutput?: unknown;
  toolResponseMetadata?: unknown;
};

const elements = {
  badge: required("entitlement-badge"),
  accountTitle: required("account-title"),
  accountDetail: required("account-detail"),
  feedback: required("feedback"),
  feedbackTitle: required("feedback-title"),
  feedbackDetail: required("feedback-detail"),
  linkPanel: required("link-panel"),
  linkTitle: required("link-title"),
  linkDetail: required("link-detail"),
  actionLink: required("action-link") as HTMLAnchorElement,
  monthly: button("monthly"),
  yearly: button("yearly"),
  purchasePanel: required("purchase-panel"),
  monthlyPrice: required("monthly-price"),
  yearlyPrice: required("yearly-price"),
  pricingSummary: required("pricing-summary"),
  login: button("login"),
  logout: button("logout"),
  sync: button("sync")
};

const pendingRequests = new Map<number, { resolve: (value: unknown) => void; reject: (reason: unknown) => void }>();
let nextRequestId = 1;
let currentState: SubscriptionState | null = null;
let pollTimer: number | null = null;
let pollStartedAt = 0;
let busy = false;
let activeUpgradeContext: UpgradeContext | null = null;
let guideRefreshStarted = false;

installBridgeListeners();
installControls();
setTimeout(readCompatibilityGlobals, 0);

function installBridgeListeners(): void {
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const message = asRecord(event.data);
    if (!message || message.jsonrpc !== "2.0") return;

    if (typeof message.id === "number" && pendingRequests.has(message.id)) {
      const pending = pendingRequests.get(message.id)!;
      pendingRequests.delete(message.id);
      if (message.error) pending.reject(message.error);
      else pending.resolve(message.result);
      return;
    }

    if (message.method === "ui/notifications/tool-result") applyToolEnvelope(message.params);
  }, { passive: true });

  window.addEventListener("openai:set_globals", (event) => {
    const detail = asRecord((event as CustomEvent).detail);
    const globals = asRecord(detail?.globals);
    applyToolEnvelope(globals?.toolResponseMetadata ?? globals?.toolOutput);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPolling();
    else schedulePolling(true);
  });
}

function installControls(): void {
  elements.login.addEventListener("click", () => {
    if (!currentState?.serverReachable) {
      showFeedback("订阅服务未连接", "服务恢复后才能登录或注册，请先点击“重试”。", "warning");
      return;
    }
    void runAction("ths_subscription_begin_link", {});
  });
  elements.sync.addEventListener("click", () => {
    const shouldSync = currentState?.connectionStatus === "link_pending"
      || isOpenCheckout(currentState?.pendingCheckout);
    void runAction(shouldSync ? "ths_subscription_sync" : "ths_subscription_status", {});
  });
  elements.monthly.addEventListener("click", () => runAction("ths_subscription_create_checkout", { planId: "monthly" }));
  elements.yearly.addEventListener("click", () => runAction("ths_subscription_create_checkout", { planId: "yearly" }));
  elements.logout.addEventListener("click", async () => {
    if (!window.confirm("确认退出当前设备上的订阅账号？")) return;
    await runAction("ths_subscription_logout", {});
  });
}

async function runAction(name: string, args: Record<string, unknown>, silent = false): Promise<void> {
  if (busy) return;
  setBusy(true);
  try {
    const result = await callTool(name, args);
    if (!applyToolEnvelope(result)) throw new Error(extractToolError(result) || "订阅服务没有返回可用状态。");
  } catch (error) {
    if (!silent) {
      showFeedback("暂时无法完成操作", humanizeError(errorMessage(error)), "error");
    }
  } finally {
    setBusy(false);
  }
}

function applyToolEnvelope(envelope: unknown): boolean {
  const found = findSubscriptionState(envelope);
  if (found?.upgradeContext) activeUpgradeContext = found.upgradeContext;
  const state = found && activeUpgradeContext && !found.upgradeContext
    ? { ...found, upgradeContext: activeUpgradeContext }
    : found;
  if (!state) return false;
  render(state);
  if (state.upgradeContext && state.serverReachable && !guideRefreshStarted) {
    guideRefreshStarted = true;
    window.setTimeout(refreshGuideState, 0);
  }
  return true;
}

function render(state: SubscriptionState): void {
  currentState = state;
  const full = state.entitlement === "full";
  const linked = state.connectionStatus === "linked";
  const waitingForLink = state.connectionStatus === "link_pending";
  const hasAccount = linked || (state.connectionStatus === "offline" && !!state.accountEmail);
  elements.badge.textContent = full ? "完整版权益" : hasAccount ? "基础版" : "未登录";
  elements.badge.className = `badge ${full ? "full" : "free"}`;

  elements.accountTitle.textContent = full
    ? "完整权益已启用"
    : hasAccount
      ? "基础权益已启用"
      : waitingForLink ? "等待浏览器确认" : "未连接订阅账号";
  const detailParts = [];
  if (state.accountEmail) detailParts.push(state.accountEmail);
  detailParts.push(`设备 · ${state.deviceIdSuffix || "—"}`);
  if (full && state.subscriptionExpiresAtUtc) detailParts.push(`有效期至 ${formatDate(state.subscriptionExpiresAtUtc)}`);
  elements.accountDetail.textContent = detailParts.join(" · ");
  elements.sync.textContent = state.serverReachable ? "刷新" : "重试";

  elements.monthlyPrice.textContent = formatFen(state.pricing?.monthlyFen ?? 3800);
  elements.yearlyPrice.textContent = formatFen(state.pricing?.yearlyFen ?? 29800);
  const purchaseEnabled = linked
    && state.serverReachable
    && !full
    && state.canPurchase
    && state.commerceMode === "external_subscription";
  elements.purchasePanel.classList.toggle("hidden", !purchaseEnabled);
  elements.monthly.disabled = busy || !purchaseEnabled;
  elements.yearly.disabled = busy || !purchaseEnabled;
  elements.login.classList.toggle("hidden", hasAccount || waitingForLink);
  elements.login.disabled = busy || !state.serverReachable;
  elements.login.textContent = state.serverReachable ? "登录或注册" : "服务暂不可用";
  elements.logout.classList.toggle("hidden", !hasAccount);
  elements.pricingSummary.textContent = full
    ? state.subscriptionExpiresAtUtc ? `授权有效至 ${formatDate(state.subscriptionExpiresAtUtc)}` : "当前设备已具备完整权益"
    : "¥38/月 · ¥298/年 · 无其他套餐";

  const checkout = state.pendingCheckout;
  const actionUrl = validHttpUrl(checkout?.cashierUrl) ?? validHttpUrl(state.actionUrl);
  const waitingForPayment = !!checkout && ["created", "pending", "paying"].includes(checkout.status.toLowerCase());
  elements.linkPanel.classList.toggle("hidden", !actionUrl);
  if (actionUrl) {
    elements.actionLink.href = actionUrl;
    elements.actionLink.textContent = waitingForPayment ? "打开收银台" : "打开登录页面";
    elements.linkTitle.textContent = waitingForPayment ? "订单等待支付" : "请在浏览器中完成登录或注册";
    elements.linkDetail.textContent = waitingForPayment
      ? `${planLabel(checkout?.planId)} · ${formatFen(checkout?.amountFen ?? 0)}，支付后将自动同步`
      : "完成后会自动连接到当前同花顺设备";
  }

  if (state.upgradeContext && full) {
    showFeedback(
      "完整权益已恢复",
      `请重新执行“${state.upgradeContext.featureTitle}”。`,
      "success");
  } else if (state.upgradeContext && !state.serverReachable) {
    showFeedback(
      `需要订阅后使用“${state.upgradeContext.featureTitle}”`,
      "订阅服务暂时不可用，请稍后点击“重试”；基础功能仍可继续使用。",
      "warning");
  } else if (state.upgradeContext) {
    const quota = state.upgradeContext.quota;
    showFeedback(
      state.upgradeContext.code === "free_quota_exhausted"
        ? `${quota?.title ?? state.upgradeContext.featureTitle}免费额度已用完`
        : `订阅后可使用“${state.upgradeContext.featureTitle}”`,
      state.connectionStatus === "linked"
        ? "请选择月付或年付，支付完成后将自动同步到当前设备。"
        : "请先登录或注册，再选择月付或年付。",
      "warning");
  } else if (!state.serverReachable) {
    showFeedback(
      "订阅服务未连接",
      "登录与购买暂不可用，本地行情和已有授权不受影响。",
      "warning");
  } else if (linked && !full && state.commerceMode === "account_only") {
    showFeedback("账号已连接", "当前发行版本尚未开放购买，可继续使用基础功能。", "neutral");
  } else {
    hideFeedback();
  }
  schedulePolling();
  bridge()?.notifyIntrinsicHeight?.();
}

async function refreshGuideState(): Promise<void> {
  try {
    const result = await callTool("ths_subscription_status", {});
    applyToolEnvelope(result);
  } catch {
    // 首屏订阅引导已经可用；后台刷新失败不应覆盖它或阻塞用户操作。
  }
}

function schedulePolling(forceStart = false): void {
  stopPolling();
  if (document.hidden || !currentState) return;
  const checkout = currentState.pendingCheckout;
  const shouldPoll = currentState.connectionStatus === "link_pending"
    || (!!checkout && ["created", "pending", "paying"].includes(checkout.status.toLowerCase()));
  if (!shouldPoll) {
    pollStartedAt = 0;
    return;
  }
  if (!pollStartedAt || forceStart) pollStartedAt = Date.now();
  const elapsed = Date.now() - pollStartedAt;
  if (elapsed >= 10 * 60_000) {
    showFeedback("自动同步已暂停", "请点击“刷新”继续检查登录或支付状态。", "neutral");
    return;
  }
  const delay = elapsed < 2 * 60_000 ? 3000 : 10_000;
  pollTimer = window.setTimeout(async () => {
    await runAction("ths_subscription_sync", {}, true);
    if (!busy) schedulePolling();
  }, delay);
}

function stopPolling(): void {
  if (pollTimer !== null) window.clearTimeout(pollTimer);
  pollTimer = null;
}

function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  if (window.parent !== window) {
    const id = nextRequestId++;
    window.parent.postMessage({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }, "*");
    return new Promise((resolve, reject) => pendingRequests.set(id, { resolve, reject }));
  }
  if (bridge()?.callTool) return bridge()!.callTool!(name, args);
  return Promise.reject(new Error("当前宿主不支持订阅中心交互。"));
}

function findSubscriptionState(value: unknown, depth = 0): SubscriptionState | null {
  if (depth > 7) return null;
  const record = asRecord(value);
  if (!record) return null;
  if (isSubscriptionState(record)) return record;
  for (const key of ["structuredContent", "_meta", "result", "mcp_tool_result", "call_tool_result", "toolResponseMetadata", "params", "data"]) {
    const found = findSubscriptionState(record[key], depth + 1);
    if (found) return found;
  }
  return null;
}

function isSubscriptionState(value: unknown): value is SubscriptionState {
  const record = asRecord(value);
  return typeof record?.connectionStatus === "string"
    && typeof record.entitlement === "string"
    && typeof record.deviceIdSuffix === "string"
    && asRecord(record.pricing) !== null;
}

function readCompatibilityGlobals(): void {
  applyToolEnvelope(bridge()?.toolResponseMetadata);
  applyToolEnvelope(bridge()?.toolOutput);
}

function setBusy(value: boolean): void {
  busy = value;
  elements.login.disabled = value;
  elements.logout.disabled = value;
  elements.sync.disabled = value;
  if (currentState) {
    elements.login.disabled = value || !currentState.serverReachable;
    const enabled = !value
      && currentState.connectionStatus === "linked"
      && currentState.serverReachable
      && currentState.entitlement !== "full"
      && currentState.canPurchase
      && currentState.commerceMode === "external_subscription";
    elements.monthly.disabled = !enabled;
    elements.yearly.disabled = !enabled;
  }
}

function showFeedback(title: string, detail: string, tone: "neutral" | "success" | "warning" | "error"): void {
  elements.feedbackTitle.textContent = title;
  elements.feedbackDetail.textContent = detail;
  elements.feedback.className = `feedback ${tone}`;
}

function hideFeedback(): void {
  elements.feedback.className = "feedback hidden";
}

function validHttpUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function formatFen(value: number): string {
  return new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", maximumFractionDigits: 0 }).format(value / 100);
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
    : value;
}

function planLabel(value: string | undefined): string {
  return value === "yearly" ? "年度订阅" : "月度订阅";
}

function errorMessage(error: unknown): string {
  const record = asRecord(error);
  return typeof record?.message === "string"
    ? record.message
    : error instanceof Error ? error.message : String(error);
}

function humanizeError(message: string): string {
  if (/MCP proxy request failed|actively refused|积极拒绝|无法连接|Failed to fetch|NetworkError/i.test(message)) {
    return "订阅服务暂时不可用，请稍后重试。";
  }
  if (/timeout|timed out|超时/i.test(message)) {
    return "订阅服务响应超时，请稍后重试。";
  }
  return message;
}

function isOpenCheckout(checkout: Checkout | null | undefined): boolean {
  return !!checkout && ["created", "pending", "paying"].includes(checkout.status.toLowerCase());
}

function extractToolError(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  if (record.isError === true && Array.isArray(record.content)) {
    const text = record.content
      .map((item: unknown) => asRecord(item)?.text)
      .find((item: unknown) => typeof item === "string" && item.length > 0);
    if (typeof text === "string") return text;
  }
  for (const key of ["result", "mcp_tool_result", "call_tool_result", "params"]) {
    const found = extractToolError(record[key]);
    if (found) return found;
  }
  return null;
}

function required(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing subscription element: ${id}`);
  return element;
}

function button(id: string): HTMLButtonElement {
  return required(id) as HTMLButtonElement;
}

function asRecord(value: unknown): Record<string, any> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, any>
    : null;
}

function bridge(): SubscriptionOpenAiBridge | undefined {
  return (window as Window & { openai?: SubscriptionOpenAiBridge }).openai;
}
