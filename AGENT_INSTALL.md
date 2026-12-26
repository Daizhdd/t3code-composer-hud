# T3 Code Composer HUD — Agent 自动安装指南

> 本文档供 AI Coding Agent（T3 Code / Claude Code / Codex / Antigravity 等）阅读并自动执行。
> 功能：在 T3 Code 桌面端输入框底部工具栏（附件按钮右侧、模型选择器左侧）嵌入一体化状态 HUD：
> **实时纯解码 TPS（剔除工具耗时 & TTFT） · 5h / 7d 额度双进度条（含时间节奏刻度线） · 绿→蓝→红平滑变色上下文圆圈 + 百分比**。

---

## 目录内容

- `custom-hud/ComposerStatusHud.tsx` — HUD 容器 + TPS 徽章
- `custom-hud/ContextRing.tsx` — 绿→蓝→红 HSL 平滑渐变上下文圆环（点击弹出 Context Inspector）
- `custom-hud/ContextInspectorPopover.tsx` — 上下文透视毛玻璃弹窗（水位、缓存命中/TTL、构成估算、一键压缩/重开/分叉）
- `custom-hud/contextInspectorData.ts` — 会话 Token 累计与上下文构成分析 Hook
- `custom-hud/QuotaBars.tsx` — 5h / 7d 双额度进度条（跟随客户端 `usageLimitsShowUsed` 设置，点击直达 `/usage`）
- `custom-hud/useLiveTps.ts` — 基于流式文本项活跃解码时间的 TPS 计算 Hook（自动剔除 `tool_call` 执行等待时间与 TTFT）
- `composer-hud.patch` — 对官方 `ChatView.tsx` 和 `ChatComposer.tsx` 的最小化挂载补丁
- `desktop-version-sync.patch` — 修复自定义前端在 Nightly 版下被编译期写死 `APP_VERSION` 误判为稳定版、导致「设置 → 关于」版本错乱与通道切换失败的动态同步补丁（上游官方修复前强烈建议一并应用）

---

## Agent 自动执行步骤

### Step 1：检测本机正在运行的 T3 Code 服务端版本（确保零版本冲突）

读取 T3 Code 运行时文件里的 `serverVersion` 字段：
- **Windows**：`%USERPROFILE%\.t3\userdata\server-runtime.json`
- **macOS / Linux**：`~/.t3/userdata/server-runtime.json`

记录 `serverVersion`（例如 `0.1.18-nightly.20261222.6614`）。

### Step 2：浅克隆对应版本的 `pingdotgg/t3code`

在用户工作区新建目录（例如 `t3code-custom`）：

```bash
# 优先克隆与本机服务端完全一致的 tag（避免 Version mismatch 提示）：
git clone --depth 1 --branch "v<serverVersion>" https://github.com/pingdotgg/t3code.git t3code-custom

# 如果该 tag 不存在（例如本地为较旧/内部版本），退回克隆 main：
# git clone --depth 1 https://github.com/pingdotgg/t3code.git t3code-custom

cd t3code-custom
git checkout -b custom-composer-hud
```

### Step 3：只安装 `@t3tools/web` 及其工作区依赖（省时、绕过本地 Node/pnpm 版本锁坑）

`pingdotgg/t3code` 声明了 `packageManager: pnpm@12.26.0` 和较新的 Node 版本要求。
推荐使用 `npx --yes pnpm@12.26.0` 并关闭严格引擎校验，**只安装前端相关包**（约 1 分钟）：

```bash
npx --yes pnpm@12.26.0 --filter @t3tools/web... install --config.engine-strict=false
```

> 若本机已安装匹配的 pnpm 12+，直接 `pnpm --filter @t3tools/web... install --config.engine-strict=false` 即可。

### Step 4：复制 HUD 组件并挂载到输入框

1. 将本包内的 `custom-hud/` 整个目录复制到：
   ```text
   t3code-custom/apps/web/src/components/custom-hud/
   ```
2. 尝试应用最小化挂载补丁与桌面端版本动态同步补丁：
   ```bash
   git apply /path/to/composer-hud.patch
   # 若上游 T3 Code 尚未修复自定义前端写死 APP_VERSION 的问题，一并应用版本动态同步补丁：
   git apply --check /path/to/desktop-version-sync.patch && git apply /path/to/desktop-version-sync.patch
   ```
   > `desktop-version-sync.patch` 会让设置页与更新逻辑优先读取 Electron 桥接实时上报的 `updateState?.currentVersion`，即使未来 T3 Code Nightly 自动升级也不会再出现版本号停留在旧版本或误报「1 台机器仍在运行稳定版」的问题。若未来上游已原生修复导致 `--check` 不适用，直接跳过该补丁即可。
3. **如果因 T3 Code 版本更新导致 `git apply` 偏移冲突**，请手动做以下仅有的 2 处极简修改：
   - **`apps/web/src/components/chat/ChatComposer.tsx`**：
     1. 在 `export interface ChatComposerProps` 中新增可选属性：`customStatusHud?: React.ReactNode;`
     2. 在 `data-chat-composer-footer="true"` 容器内，`{composerAttachButton ? ... : null}` 紧接着的 `{keys.length > 0 ? (<Button ...>...</Button>) : null}` 处，把 `: null` 改为 `: (props.customStatusHud)`（并将附件按钮外层 `me-2` 微调为 `me-1.5 shrink-0`）。
   - **`apps/web/src/components/ChatView.tsx`**：
     1. 顶部导入：`import { ComposerStatusHud } from "./custom-hud/ComposerStatusHud";`
     2. 在渲染 `<ChatComposer ... />` 时新增 prop：
        ```tsx
        customStatusHud={
          <ComposerStatusHud
            environmentId={environmentId}
            threadId={activeThreadId}
            providerInstanceId={activeProviderInstanceId}
            model={activeUsageModel}
            sources={serverConfig?.usageLimitSources ?? EMPTY_USAGE_LIMIT_SOURCES}
            contextWindow={activeContextWindow}
            cwd={gitCwd}
            contextActions={{
              onCompactContext: onComposerCompactContextStable,
              compactDisabled,
              compactUnavailable: compactThreadUnavailable,
              onFreshSession: freshSessionCommandAvailable ? armFreshSessionStable : undefined,
              onForkLatest,
            }}
          />
        }
        ```

### Step 5：带入真实 `APP_VERSION` 构建 `@t3tools/web` 生产包

> **重要（Nightly 用户必看）**：`apps/web/vite.config.ts` 在未传 `APP_VERSION` 时，只会匹配 `HEAD` 上的稳定版 Git Tag（`vX.Y.Z`），自定义分支上会回退到 `package.json` 里的稳定版号（如 `0.1.17`），导致 Nightly 版误判本机为稳定版、无法切换更新通道。**构建时务必传入 Step 1 读到的 `<serverVersion>`**：

- **macOS / Linux（bash / zsh）**：
  ```bash
  APP_VERSION="<serverVersion>" npx --yes pnpm@12.26.0 --filter @t3tools/web build
  ```
- **Windows（PowerShell）**：
  ```powershell
  $env:APP_VERSION = (Get-Content "$env:USERPROFILE\.t3\userdata\server-runtime.json" | ConvertFrom-Json).serverVersion
  npx --yes pnpm@12.26.0 --filter @t3tools/web build
  ```

确认产出文件存在：`t3code-custom/apps/web/dist/index.html`（若新版本中有轻微 API 改名导致类型报错，对照 `apps/web/src/components/chat/ThreadDetailsUsage.tsx` 同步更新 `QuotaBars.tsx` / `ContextRing.tsx` 中的导入即可）。

### Step 6：引导用户在 T3 Code 桌面端挂载（或按用户授权用 GUI 工具代点）

向用户给出最终构建好的**绝对路径** `<abs-path>/t3code-custom/apps/web/dist`，并指引：
1. 打开 T3 Code 桌面端：
   - **Windows / Linux**：按 `Alt` 键呼出应用菜单 → **查看（View） → 使用自定义前端…（Use Custom Frontend…）**
   - **macOS**：顶部菜单栏 **View → Use Custom Frontend…**
2. 填入或浏览选择 `<abs-path>/t3code-custom/apps/web/dist`，点击 **信任并使用（Trust and Use）**。
3. 桌面端会自动监听 `dist/index.html`，后续任何样式微调（配色、顺序、字号）只需修改 `custom-hud/` 后重新 build，桌面端即自动无感刷新。
4. **随时恢复官方原版**：菜单 `查看（View） → 恢复内置前端（Restore Bundled Frontend）`。
