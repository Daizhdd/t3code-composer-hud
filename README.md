# T3 Code Composer HUD (`v1.1.0`)

面向 **T3 Code** 桌面端（`pingdotgg/t3code`）的轻量级自定义前端 HUD 补丁包。  
零破坏性修改，直接在输入框底部工具栏（回形针附件按钮右侧、模型选择器左侧）一行优雅展示：

- **实时纯解码 TPS**：基于流式文本/思考片段的活跃生成时长计算，自动剔除 `tool_call` 执行等待时间与 TTFT，回合结束后优先按 Provider 上报的 `outputTokens` 精准校准。
- **5h & 7d 额度双进度条**：复用 T3 Code 底层限额数据，自动匹配当前 Provider / 模型，带时间进度节奏刻度线、低额度/超速提醒、悬停重置倒计时、点击直达 `/usage`。
- **上下文圆圈 + 点击透视弹窗（Context Inspector）**：圆圈随占用率沿 **绿 → 蓝 → 红** 平滑 HSL 渐变，平时极简只显示百分比；点击弹出毛玻璃透视卡片，展示精确水位与自动压缩警戒线、输入/缓存命中率/缓存保鲜倒计时/输出/会话累计、上下文构成堆叠条（系统/工具调用次数/回复/用户/思考）、历史压缩记录，以及一键**压缩（`/compact`）**、**清空重开（`/clear`）**、**分叉会话**与**完整用量**快捷按钮。
- **自适应铺散布局**：打开右侧详情栏时紧凑贴合；关闭详情栏全宽展开时自动等距铺散并平滑拉长进度条，零挤压、零重叠。

---

## 目录结构

```text
t3code-composer-hud/
├── README.md
├── AGENT_INSTALL.md             # 给 AI Agent 执行的全自动安装手册
├── composer-hud.patch           # 对官方 ChatView.tsx / ChatComposer.tsx 的最小化挂载补丁
└── custom-hud/
    ├── ComposerStatusHud.tsx      # HUD 布局容器 + TPS 徽章
    ├── ContextRing.tsx            # 绿→蓝→红渐变上下文圆环（可点击弹出透视卡片）
    ├── ContextInspectorPopover.tsx # 上下文透视毛玻璃弹窗与快捷操作
    ├── contextInspectorData.ts    # 上下文构成估算、缓存命中率与压缩记录分析
    ├── QuotaBars.tsx              # 5h / 7d 双额度进度条
    └── useLiveTps.ts              # 纯解码 TPS 计算 Hook
```

---

## 快速安装（推荐：交给你的 AI Agent 一键完成）

把本仓库克隆下来或直接把链接发给你的 Coding Agent（T3 Code / Claude Code / Codex / Antigravity 等）：

```bash
git clone https://github.com/Daizhdd/t3code-composer-hud.git
```

然后对 Agent 说：

> 帮我把 `t3code-composer-hud` 里的 T3 Code 自定义前端 HUD 安装并编译好，严格按照里面的 `AGENT_INSTALL.md` 执行，最后给我可以直接在「使用自定义前端」里填入的 `dist` 绝对路径。

### 桌面端挂载 / 随时还原
- **挂载**：T3 Code 桌面端按 `Alt`（macOS 看顶部菜单栏）→ **查看（View） → 使用自定义前端…（Use Custom Frontend…）** → 填入编译生成的 `.../t3code-custom/apps/web/dist` → **信任并使用**。
- **还原官方原版**：菜单 **查看（View） → 恢复内置前端（Restore Bundled Frontend）** 一键切回。

---

## 版本记录

- **v1.1.0** — 新增点击上下文圆圈弹出的 **Context Inspector 透视卡片**：可视化水位与自动压缩警戒线、Token 与缓存命中率/TTL 倒计时、本会话累计统计、多色上下文构成估算条（含工具调用计数）、压缩历史记录，以及一键 `/compact`、`/clear`、Fork 与跳转 `/usage`。
- **v1.0.0** — 首个稳定可用版：输入框单行融合布局、展开态等距铺散 + 自适应进度条宽度、`TPS → 5h/7d → 上下文圆圈` 顺序、绿→蓝→红 HSL 渐变环、剔除工具耗时的纯解码 TPS 算法。
