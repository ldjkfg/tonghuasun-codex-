# tonghuasun-codex 插件

该目录包含 Codex 插件的清单、配置技能、交互界面、配置器、Python SDK 源码，
以及连接本机同花顺客户端所需的编译产物。

仓库市场清单位于 `../../.agents/plugins/marketplace.json`。安装完成后，在 Codex
新任务中输入“配置同花顺插件”，配置技能会检查本机状态并引导完成部署。

同花顺启动并通过状态检查后，配置技能会简要说明 MCP、REST API、OpenAPI 和实时
WebSocket 的本机地址与用途，不会在对话中显示本机访问令牌。

## 安全配置

仓库只保留 `.mcp.example.json`。安装器会在用户明确执行配置时按设备生成本地
访问令牌，并写入不受 Git 跟踪的 `.mcp.json`。

源码开发默认使用 `account_only`，不会显示外部购买入口。订阅后端部署完成并配置
经审核的 HTTPS 服务地址后，方可启用相应商业模式。

本地订阅服务联调示例：

```powershell
node scripts/configure.mjs configure `
  --subscription-url "http://127.0.0.1:17880" `
  --commerce-mode account_only `
  --json
```

## 同花顺连接组件

`payload/ths-plugin` 提供与当前插件版本匹配的同花顺连接组件编译产物。该组件
采用独立二进制许可，源码不在本仓库提供。详细范围见
`NATIVE_COMPONENT_LICENSE.md` 和仓库根目录的 `PROPRIETARY_COMPONENTS.md`。
