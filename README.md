<div align="center">

# T3 Code Composer HUD

**让 T3 Code 桌面端输入框进化为一体化实时驾驶舱仪表条**

[![Release](https://img.shields.io/github/v/release/Daizhdd/t3code-composer-hud?style=flat-square&color=3b82f6)](https://github.com/Daizhdd/t3code-composer-hud/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](./LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-6366f1?style=flat-square)](#快速安装)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-在线交互预览-f43f5e?style=flat-square)](https://daizhdd.github.io/t3code-composer-hud/)

**实时纯解码 TPS** · **5h / 7d 滚动额度双进度条** · **绿 → 蓝 → 红渐变上下文圆圈** · **点击弹出 Context Inspector 透视卡片**

[✨ 在线交互演示](https://daizhdd.github.io/t3code-composer-hud/) · [⚡ Agent 一键安装](#方式一交给-ai-agent-一键自动安装推荐) · [📦 下载 v1.1.2 补丁包](https://github.com/Daizhdd/t3code-composer-hud/releases/latest) · [📖 Agent 安装手册](./AGENT_INSTALL.md)

<br />

<img src="./assets/hero-inspector.png" alt="T3 Code Composer HUD & Context Inspector Preview" width="100%" />

</div>

---

## ✨ 为什么做这个自定义前端？

T3 Code（[`pingdotgg/t3code`](https://github.com/pingdotgg/t3code)）原生把上下文水位与订阅限额藏在右侧详情卡片和 `/usage` 页面里，且没有直观的实时解码速度指标。关闭右侧栏专注对话时，很难一眼掌握当前会话的 **生成速度、订阅额度消耗节奏、缓存命中效率与上下文剩余空间**。

**T3 Code Composer HUD** 利用 T3 Code 原生的 `Use Custom Frontend…` 机制，在不改官方服务端、不增加输入框高度、不破坏官方升级的前提下，把所有高频决策指标克制地融进输入框底栏，并支持一键透视与操作。

---

## 🎯 核心功能全景

### 1. ⚡ 剔除工具耗时的纯解码 TPS
- **真正反映模型吞吐**：传统前端直接拿 `outputTokens / 整轮耗时` 计算，Agent 执行命令、读文件、等待工具返回的几分钟空闲时间会把真实 100+ tok/s 的模型稀释成个位数。
- **Per-Item 活跃解码算法**：仅统计 `assistant_message`、`reasoning`、`proposed_plan` 真正吐字的活跃时段，自动剔除 `tool_call` 执行等待与 TTFT 前摇：
  - 🟢 **绿色呼吸点**：流式吐字中，滑动窗口平滑显示实时解码 `tok/s`
  - 🟡 **琥珀色状态点**：Agent 切去执行工具时冻结上一段真实解码速度，不稀释、不闪烁
  - 🎯 **回合结束精确校准**：优先采用 Provider 上报的真实 `outputTokens ÷ 累计纯解码时长`；悬停可查看精确输出 token、纯生成耗时与首字延迟（TTFT）

### 2. 📊 5h & 7d 滚动额度双进度条
- **直连官方限额引擎**：复用 T3 Code 底层 `resolveThreadDetailsLimits` 与多账号池汇总，自动跟随当前选中的 Provider（Antigravity / Claude Code / Codex 等）和模型，自动同步客户端「显示剩余 / 已用」设置。
- **内置时间节奏刻度线（Pace Tick）**：一眼判断消耗速度是否超前于时间窗口，低额度或超速自动切换预警黄 / 警示红；悬停展示精确重置倒计时，点击直达 `/usage` 完整限额页。

### 3. 🎨 绿 → 蓝 → 红 HSL 平滑渐变上下文圆圈
- **极简无干扰**：输入框底栏只留一个 `15px` 精致圆环 + 百分比（如 `24%`），彻底告别冗长的 `198k/1m` 挤占空间。
- **连续色相插值**：随上下文占比从 `0%` 翠绿 → `25%` 青绿 → `50%` 科技蓝 → `78%` 玫红 → `100%` 鲜红丝滑渐变，自动压缩阈值也会以细刻度标在圆环上。

### 4. 🔍 点击弹出 Context Inspector（上下文透视毛玻璃卡片）
平时零性能开销，点击上下文圆圈原地弹出 T3 Code 原生毛玻璃风格透视面板：
- **顶部水位总览**：大号渐变进度条 + 模型标签 + 已用/剩余精确 token + 自动压缩警戒线与「距离自动压缩还剩 xxxk」。
- **Token 与缓存效率（2×2 指标卡）**：最新 Input、Cached + **缓存命中率 % 徽章** + 缓存写入、Output + 思考 token、本会话累计轮次/总消耗/费用，以及 **Prompt 缓存保鲜实时倒计时**（Provider 上报 TTL 时每秒跳动）。
- **多色上下文构成估算条**：类 Claude Code `/context`，可视化拆解「系统 / MCP / 隐藏上下文」、「工具调用与输出（附调用次数）」、「助手回复」、「用户消息」、「思考过程」，并展示历史压缩次数与释放比例。
- **底部一键快捷操作**：直接触发原生 **压缩（`/compact`）**、**清空重开（`/clear`）**、**分叉会话（Fork）** 或跳转 **完整用量页**。

### 5. 📐 展开 / 紧凑双态自适应铺散布局

基于 CSS `@container` 容器查询与 `justify-evenly` 等距分布，自动适应你是否打开右侧详情栏：

| 展开全宽（关闭右侧详情栏）— 4 组指标等距铺散 + 进度条平滑伸展 |
| :---: |
| <img src="./assets/layout-expanded.png" alt="Expanded Layout" width="100%" /> |

| 紧凑模式（打开右侧详情栏）— 自动收拢比例，绝不挤压右侧按钮 |
| :---: |
| <img src="./assets/layout-compact.png" alt="Compact Layout" width="100%" /> |

---

## 🚀 快速安装

### 方式一：交给 AI Agent 一键自动安装（推荐 ⚡）

把下面这段指令直接发给你的 Coding Agent（T3 Code / Claude Code / Codex / Antigravity 等），它会自动读取你电脑当前 T3 Code 的精确版本号，浅克隆对应版本、注入补丁并编好 100% 匹配的前端：

```text
帮我克隆 https://github.com/Daizhdd/t3code-composer-hud 这个仓库，严格按照里面的 AGENT_INSTALL.md 自动检测我本机 T3 Code 版本、注入补丁并编译出匹配的自定义前端，最后告诉我可以直接在「使用自定义前端」里填入的 dist 绝对路径。
```

### 方式二：手动克隆与构建

```bash
# 1. 克隆本补丁仓 & 官方 T3 Code（建议将 --branch 换成你本机 server-runtime.json 中的 v<serverVersion>）
git clone https://github.com/Daizhdd/t3code-composer-hud.git
git clone --depth 1 https://github.com/pingdotgg/t3code.git t3code-custom

# 2. 复制自定义 HUD 组件并应用补丁（含 Nightly 版本动态同步补丁，防止误报稳定版）
cp -r t3code-composer-hud/custom-hud t3code-custom/apps/web/src/components/custom-hud
cd t3code-custom && git apply ../t3code-composer-hud/composer-hud.patch
git apply --check ../t3code-composer-hud/desktop-version-sync.patch && git apply ../t3code-composer-hud/desktop-version-sync.patch

# 3. 仅安装前端依赖，并带入本机真实 serverVersion 构建 dist（避免 Nightly 被误判为稳定版）
npx --yes pnpm@12.26.0 --filter @t3tools/web... install --config.engine-strict=false
# macOS / Linux:
APP_VERSION="$(node -p "JSON.parse(require('fs').readFileSync(require('os').homedir() + '/.t3/userdata/server-runtime.json', 'utf8')).serverVersion")" \
  npx --yes pnpm@12.26.0 --filter @t3tools/web build
# Windows PowerShell 则先执行：
# $env:APP_VERSION = (Get-Content "$env:USERPROFILE\.t3\userdata\server-runtime.json" | ConvertFrom-Json).serverVersion
# npx --yes pnpm@12.26.0 --filter @t3tools/web build
```

### 在 T3 Code 桌面端启用 & 随时还原
1. 打开 T3 Code 桌面端：**Windows / Linux 按 `Alt` 呼出菜单**，**macOS 直接点顶部菜单栏**。
2. 点击 **查看（View） → 使用自定义前端…（Use Custom Frontend…）**。
3. 填入编译产出的绝对路径 `.../t3code-custom/apps/web/dist`，点击 **信任并使用（Trust and Use）**。
4. **安全特性**：
   - T3 Code 官方版本后续自动升级**不会覆盖**你的自定义前端路径；
   - 桌面端自动监听 `dist/index.html`，后续任何微调重新 build 即无感热刷新；
   - 随时可在菜单点击 **查看（View） → 恢复内置前端（Restore Bundled Frontend）** 一键切回官方原版。

---

## 📁 仓库结构

```text
t3code-composer-hud/
├── README.md
├── LICENSE                              # MIT License
├── AGENT_INSTALL.md                     # 给 AI Agent 的全自动避坑安装手册
├── composer-hud.patch                   # 对官方 ChatView.tsx / ChatComposer.tsx 的极简挂载补丁
├── desktop-version-sync.patch           # 修复自定义前端在 Nightly 下版本号与更新通道误判的动态同步补丁
├── docs/
│   └── index.html                       # GitHub Pages 在线交互式展示页
├── assets/                              # 高清预览图
└── custom-hud/
    ├── ComposerStatusHud.tsx            # 单行自适应铺散 HUD 容器 + TPS 徽章
    ├── ContextRing.tsx                  # 绿→蓝→红 HSL 平滑渐变上下文圆环
    ├── ContextInspectorPopover.tsx      # 点击弹出的毛玻璃 Context Inspector 透视卡片
    ├── contextInspectorData.ts          # 缓存命中率、TTL、会话累计与上下文构成分析 Hook
    ├── QuotaBars.tsx                    # 5h / 7d 滚动额度双进度条
    └── useLiveTps.ts                    # 剔除工具耗时与 TTFT 的纯解码 TPS 计算 Hook
```

---

## 📝 更新日志

- **`v1.1.2`** — 修复多项数据统计边界缺陷：`useLiveTps` 严格限定当前 run 的 `turnTokenUsage.outputTokens` 并移除跨 run 与 `tokenUsage` 快照兜底；`QuotaBars` 保留多套餐账号池的容量加权剩余额度（与 `/usage` 页面对齐）；`contextInspectorData` 过滤已回滚 run、退役 `providerThreadId` 与 `promptDropped` 轮次，拆分窗口内与全会话累计工具调用次数，并统一上下文构成百分比分母消除二次缩放失真。
- **`v1.1.1`** — 修复自定义前端在 T3 Code Nightly 版下显示旧稳定版号、误报「1 台机器仍在运行稳定版」且无法切换更新通道的问题：新增 `desktop-version-sync.patch`（优先读取 Electron 桥接实时上报的 `updateState.currentVersion`），并在安装指南与构建步骤中要求显式传入当前 `APP_VERSION`。
- **`v1.1.0`** — 新增点击上下文圆圈弹出的 **Context Inspector 透视卡片**（水位、自动压缩警戒线、Token 与缓存命中/TTL 倒计时、多色上下文构成估算条、历史压缩记录、一键 `/compact` / `/clear` / Fork / Usage）；同步上线 GitHub Pages 在线交互演示页。
- **`v1.0.0`** — 首个稳定版：单行融合进输入框底栏、`TPS → 5h/7d → 上下文圆圈` 顺序、展开态 `@container` 等距铺散、绿→蓝→红 HSL 渐变圆环、剔除工具耗时的纯解码 TPS 算法。

---

<div align="center">
  <sub>MIT License · Made with ❤️ for <a href="https://github.com/pingdotgg/t3code">T3 Code</a></sub>
</div>
