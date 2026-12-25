# Quanah Tracker · Q区资源记录台

**Quanah Tracker · Q区资源记录台** — 本地 Node 服务 + 浏览器，记录刷怪、爬塔、BOSS 掉落、现有资源和囤货目标。

## 当前版本：v1.5.0

- **多次刷怪汇总**：刷怪不再逐局记录，结束后统一记一次总掉落 / 总击杀；实际用时可选，不设强制时限。
- **BOSS 逐条掉落池**：只显示每条记录池内物品，支持「增加」与「从本池移除」，零掉落也保留；难度、门票、通过次数和数量均可修正。
- **金票通用掉落**：金票 BOSS 包含生命研磨石 / 磨刀石与 Mapae Fragment（马牌碎片）；所有 BOSS 移除索尔艾尔达碎片。
- **混沌漆黑饰品箱**：每次使用由玩家从 7 项中手动自选 1 件；巨型奎纳水晶块按 Quanah Crystal ×100 入账；所有 3 金票/次 BOSS 共用统一 6 项池。
- **凶星 · 普通难度**：新增 1 金票/次的普通难度及对应 5 项掉落池。

完整规则、操作手册与历史记录见 **[详细功能说明与更新记录](CHANGELOG.md)**。

## 快速开始

### 使用发行包（推荐）

1. 从 [GitHub Releases](https://github.com/Maj1ajue/quanah-tracker/releases/latest) 下载 `QuanahTracker-1.5.0-win-x64.zip`。
2. **完整解压到真实文件夹**，不要只在压缩包预览窗口中运行；确认 `启动QuanahTracker.cmd`、`dist/`、`runtime/` 位于同一级。
3. 双击 `启动QuanahTracker.cmd`，浏览器会自动打开应用。包内自带 Node 运行时与离线 OCR 模型，无需安装 Node 或 Python。

服务只监听 `127.0.0.1`；默认端口为 `47831`，被占用时会自动选择空闲端口。数据默认位于 `%LocalAppData%\GMSRQ`，升级不会清空旧记录。

### 从源码运行

需要 Node.js 24+ 与 pnpm：

```powershell
pnpm install
pnpm build
pnpm start
```

## 功能图

以下图片来自本机运行的 v1.5.0 服务。

### 首页主界面

![Quanah Tracker 首页主界面](docs/screenshots/home.png)

### 多次刷怪汇总录入区

![多次刷怪汇总录入区](docs/screenshots/hunt-summary-entry.png)

### BOSS 逐条掉落池与「增加」按钮

![BOSS 逐条掉落池与增加按钮](docs/screenshots/boss-v1.5.png)

### 现有资源与历史台账

![现有资源与历史台账](docs/screenshots/inventory.png)

## 更多链接

- [完整功能说明与更新记录](CHANGELOG.md)
- [在线说明页](https://maj1ajue.github.io/quanah-tracker/)
- [全部 Release](https://github.com/Maj1ajue/quanah-tracker/releases)
- [MIT License](LICENSE)
