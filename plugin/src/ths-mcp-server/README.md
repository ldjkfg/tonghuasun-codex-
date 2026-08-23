# 同花顺 Codex 构建工具

这个目录只保留 Codex 插件的构建期能力：

- 编译安装配置器 `configure.mjs`。
- 构建自包含 K 线、数据表、实时盯盘和交易确认 MCP App。
- 生成发行包所需的配置和界面产物。

MCP 服务不在 Node.js 中运行。它由加载进 `happ.exe` 的
`ThsPlugin.Plugin.dll` 直接通过固定本地地址提供：

```text
http://127.0.0.1:17180/mcp
```

## 构建

```powershell
cd plugin/src/ths-mcp-server
npm install
npm run build
npm test
```

构建结果：

- `plugins/tonghuasun-codex/scripts/configure.mjs`
- `plugins/tonghuasun-codex/ui/candle-chart.html`
- `plugins/tonghuasun-codex/ui/data-table.html`
- `plugins/tonghuasun-codex/ui/order-flow-watch.html`
- `plugins/tonghuasun-codex/ui/subscription-center.html`
- `plugins/tonghuasun-codex/ui/trade-panel.html`

上述构建产物属于公开源码。需要连接同花顺客户端时，请使用同时包含已签名专用
连接组件的完整发行版。

## 端口配置

配置器的 `--port` 会同时写入：

- `%LOCALAPPDATA%\TonghuasunCodex\config.json`
- 当前 Codex 插件包的 `.mcp.json`

同花顺插件不会在端口冲突时自动漂移。这样 Codex 的 MCP URL 与实际监听
端口始终一致。修改端口后需要重启同花顺，并在 Codex 中新建任务。

配置器还会把随机本地访问令牌写入插件 MCP 配置的 `http_headers`，因此
`/mcp` 与 `/api/v2/*` 使用相同的本机鉴权边界。不要手工复制或提交生成后的令牌。

## 交易工具开关

交易工具默认关闭。只有用户明确要启用时，才在同花顺正常退出后运行：

```powershell
node scripts/configure.mjs configure --enable-trade-tools true --json
```

开启后，读取持仓、交易状态、账户和当日委托仍只返回脱敏字段；账户切换与交易执行只能由
MCP App 调用。下单、撤单、改单先生成预览，再使用约两分钟有效的一次性令牌确认，
且服务端保存原始请求，确认调用不能重写交易参数。UI 确认之后，同花顺桌面还会显示
默认选择“否”的原生最终确认窗口；只有用户本人选择“是”才会派发指令。

跨进程幂等日志会在派单前落盘。宿主异常退出后，已经开始但没有明确结果的请求会标记为
`unknown` 并阻止自动重放；同一宿主委托也不能通过更换 `clientRequestId` 重复撤单或改单。
传统 REST 交易写入口由独立的 `enableAutomatedTradeApi=false` 开关默认阻断，不随 MCP 交易工具一同开启。

## MCP 工具策略

默认工具面向用户意图，而不是逐个暴露底层 HTTP 路由：

- `ths_stock_brief`：内部完成证券解析、快照与近期日 K 读取。
- `ths_render_candle_chart`：内部解析证券并直接显示 K 线。
- `ths_security_search`：只用于显式搜索或真实歧义。
- 自选股、问财、资讯和财务查询工具。
- 证券资料、相关证券、市场目录、板块/行业、市场排名、集合竞价和委托档位工具。
- 脱敏持仓、交易状态、账户列表、按证券查询的当日委托，以及带 UI 与宿主原生确认的下单、撤单、改单工作流。

底层完整 HTTP API 仍由同花顺插件保留，供调试和高级集成使用。
