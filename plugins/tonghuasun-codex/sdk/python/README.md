# 同花顺 Codex Python SDK

该 SDK 直接连接用户本机 `happ.exe` 内运行的同花顺插件。行情不会经过订阅服务。

Python SDK 与底层 REST/WebSocket 属于 `full` 权益。未订阅用户仍可在 Codex 中使用基础 MCP 工具，但 SDK 数据请求会抛出 `SubscriptionRequiredError`。

## 安装

在插件安装目录的 `sdk/python` 下执行：

```powershell
python -m pip install ".[realtime,pandas]"
```

## 查询数据

```python
from tonghuasun_codex import Client

ths = Client.discover()

print(ths.entitlement())

kline = ths.candles("601727.SH", period=7, limit=500)
ticks = ths.ticks("601727.SH", limit=10_000)
orders = ths.level2("601727.SH", mode="orders", limit=10_000)
```

所有查询方法返回插件 API 的 `data` 原始对象，不会把底层字段压缩成自然语言摘要。需要完整响应信封时使用：

```python
response = ths.request(
    "POST",
    "/api/v2/quotes/snapshot",
    {
        "market": 1,
        "codes": ["601727.SH"],
        "fields": ["latest", "transaction_volume", "transaction_amount"],
    },
    unwrap=False,
)
```

## 实时数据

```python
import asyncio
from tonghuasun_codex import RealtimeClient

async def main():
    client = RealtimeClient.discover()
    async for event in client.stream(
        ["601727.SH"],
        kind="level2_trade",
        fields=["*"],
    ):
        print(event)

asyncio.run(main())
```

`capture` 默认关闭。只有明确需要插件异步写入 PostgreSQL 时才应主动开启。
