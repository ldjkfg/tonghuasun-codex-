import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { Script } from "node:vm";

const widgetPath = resolve("..", "..", "tonghuasun-codex", "ui", "candle-chart.html");
const pluginUiRoot = resolve("..", "..", "tonghuasun-codex", "ui");

test("K 线组件构建为自包含 HTML", () => {
  const html = readFileSync(widgetPath, "utf8");
  assert.match(html, /同花顺 K 线/);
  assert.match(html, /ths_chart_candle_data/);
  assert.doesNotMatch(html, /__WIDGET_(CSS|SCRIPT)__/);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
});

test("订阅中心构建为可调用 MCP 工具的自包含 HTML", () => {
  const html = readFileSync(resolve("..", "..", "tonghuasun-codex", "ui", "subscription-center.html"), "utf8");
  assert.match(html, /同花顺订阅中心/);
  assert.match(html, /订阅服务未连接/);
  assert.match(html, /本地行情和已有授权不受影响/);
  assert.match(html, /ths_subscription_begin_link/);
  assert.match(html, /ths_subscription_create_checkout/);
  assert.match(html, /ths_subscription_status/);
  assert.match(html, /upgradeContext/);
  assert.match(html, /free_quota_exhausted/);
  assert.match(html, /tools\/call/);
  assert.doesNotMatch(html, /TONGHUASUN CODEX/);
  assert.doesNotMatch(html, /class=["']shell["']/);
  assert.doesNotMatch(html, /__WIDGET_(CSS|SCRIPT)__/);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0, "subscription-center.html 缺少内联脚本");
  for (const script of scripts) new Script(script[1], { filename: "subscription-center.html" });
});

for (const [title, fileName, expectedTool] of [
  ["数据表组件", "data-table.html", "tools/call"],
  ["实时盯盘组件", "order-flow-watch.html", "ths_order_flow_watch"],
  ["交易确认组件", "trade-panel.html", "ths_trade_execute_action"]
]) {
  test(`${title}是自包含且脚本语法有效的 HTML`, () => {
    const html = readFileSync(resolve(pluginUiRoot, fileName), "utf8");
    assert.match(html, new RegExp(expectedTool));
    assert.doesNotMatch(html, /<script[^>]+src=/i);
    assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, `${fileName} 缺少内联脚本`);
    for (const script of scripts) {
      new Script(script[1], { filename: fileName });
    }
  });
}

test("配置器支持显式轮换本机访问令牌", () => {
  const script = readFileSync(resolve("..", "..", "tonghuasun-codex", "scripts", "configure.mjs"), "utf8");
  assert.match(script, /--rotate-token/);
  assert.match(script, /localAccessTokenRotated/);
});
