# Raycast Alarm — 产品需求与技术设计文档 (PRD v1.1)

- **文档版本**：v1.1（已合入多 AI 功能工程审阅 GPT-6.3 Astra 与交互审美审阅 Claude Opus 5.5 结论）
- **日期**：2026-12-18
- **工作区**：`/Users/yiwen/work/raycast-alarm`
- **目标平台**：macOS（已验证 macOS 26.6 + Node 26.12 + Raycast）
- **技术栈**：TypeScript, React 19, `@raycast/api` (^2.18.0), `@raycast/utils` (^2.3.3), Vitest, macOS `launchd` + `afplay` + `osascript`

---

## 1. 产品背景与核心目标

Raycast Store 中的热门扩展 `Timers` 长期只有倒计时与秒表，缺乏真正好用的**闹钟（Alarm）**能力；而 macOS 自带「时钟」App 缺乏键盘流极速录入、自然语言解析和防漏看持续提醒。

**Raycast Alarm** 融合三款标杆产品的核心体验，打造**键盘极速、绝不漏看、审美克制**的 macOS Raycast 原生闹钟扩展：

1. **Horo 的极速单行语法**：`@14:30`、`@3pm`、`30m`、`1h15m`、`#标签` 一行速输。
2. **Due 的双语自然语言 + 防漏看持续响铃**：支持中英文自然语言（`14:30 开会`、`30分钟后 看实验`、`明早7点半 起床`、`tomorrow 8am standup`、`in 20m`），到点触发渐强循环响铃 + 原生交互弹窗（默认按钮为 Snooze 防打字误关闭）+ 未响应自动 Auto-Snooze。
3. **Timers for Raycast 的原生列表与菜单栏**：Raycast 内一站式速建/管理/开关/编辑/跳过下次/删除/Snooze，菜单栏以 Smart 模式克制展示下一个闹钟并支持一键响应。

---

## 2. 命令架构与偏好设置

### 2.1 Raycast Commands（3 个精简命令）

| Command Name | Title | Mode | 职责 |
| --- | --- | --- | --- |
| `manage-alarms` | Manage Alarms | `view` | 主管理视图：`filtering={false}` 自主过滤 + 实时 Inline Quick-Add 预览；分区列表；表单创建/编辑；全键盘流操作 |
| `quick-alarm` | Quick Alarm | `no-view` | 接收必填 `query` 参数（placeholder: `30m tea · 7:30am standup · 明早7点`），瞬时创建并弹 HUD；解析失败弹友好提示并可一键打开管理表单 |
| `menu-bar-alarms` | Alarm Menu Bar | `menu-bar` (`interval: "1m"`) | 菜单栏以 Smart 模式显示下一个闹钟；响铃中红色闹铃+截断标题；下拉支持响铃处理、即将到来闹钟管理、快捷预设与打开主视图 |

> **菜单栏刷新策略**：`interval: "1m"` 允许系统后台调度漂移，因此所有状态变更命令（创建/编辑/开关/Snooze/Dismiss）执行后均尝试调用 `launchCommand({ name: "menu-bar-alarms", type: LaunchType.Background })` 立即刷新，且捕获异常（若用户未启用菜单栏命令，不得影响主流程）；所有菜单项点击执行前均实时重新读取磁盘最新状态。

### 2.2 扩展级偏好设置 (`preferences` in `package.json`)

所有 `dropdown` 值为字符串并在运行时校验转换，所有 `checkbox` 提供必填 `label`。每次 Raycast 命令运行时，都会将当前解析后的有效偏好持久化写入 `~/.config/raycast-alarm/settings.json`，确保脱离 Raycast 独立运行的后台 Node Runner 读取到完全一致的配置（修改默认设置仅影响未单独覆写该字段的闹钟及新闹钟）。

| Key | Type | Default | 选项与说明 |
| --- | --- | --- | --- |
| `defaultSound` | `dropdown` | `"Glass"` | 14 种 macOS `/System/Library/Sounds/*.aiff`（Basso, Blow, Bottle, Frog, Funk, Glass, Hero, Morse, Ping, Pop, Purr, Sosumi, Submarine, Tink） |
| `soundVolume` | `dropdown` | `"0.8"` | `"0.4"` / `"0.6"` / `"0.8"` / `"1.0"`（循环响铃从目标音量的 50% 渐强至目标音量） |
| `ringDurationSeconds` | `dropdown` | `"45"` | `"30"` / `"45"` / `"60"` / `"90"`（单轮响铃与弹窗等待超时秒数） |
| `autoSnoozeEnabled` | `checkbox` | `true` | `label: "Enable Auto-Snooze"` — 未响应时自动稍后重响 |
| `autoSnoozeIntervalMinutes` | `dropdown` | `"5"` | `"1"` / `"3"` / `"5"` / `"10"` / `"15"` |
| `autoSnoozeMaxCount` | `dropdown` | `"5"` | `"3"` / `"5"` / `"10"` / `"unlimited"` |
| `defaultSnoozeMinutes` | `dropdown` | `"5"` | `"5"` / `"10"` / `"15"`（弹窗默认 Snooze 按钮为 `N min`，次选 Snooze 为 `2N min`，完全统一） |
| `menuBarDisplayMode` | `dropdown` | `"smart"` | `"smart"`（>60m 显示 `14:30`，≤60m 显示向上取整 `42m`，<1m 显示 `<1m`） / `"time"`（始终 `14:30`） / `"icon-only"`（仅单色图标） |
| `hideMenuBarWhenEmpty` | `checkbox` | `false` | `label: "Hide when no active alarms"` |

---

## 3. 双语自然语言与 Horo 语法解析规范 (`src/core/parser.ts`)

纯函数 `parseAlarmInput(input: string, now?: Date): ParseResult`，零 IO，支持注入 `now`。

### 3.1 返回结构

```ts
export interface ParsedAlarm {
  title: string;
  tags: string[];
  hour: number;
  minute: number;
  second: number;
  triggerAt: Date;
  recurrence: RecurrenceRule;
  isRelative: boolean;
  rolledOverToTomorrow: boolean;
  /** 是否显式带 @ 前缀或明确时间语法，用于 Manage Alarms 搜索/创建意图隔离 */
  explicitCreate: boolean;
}

export type ParseResult =
  | { ok: true; value: ParsedAlarm }
  | { ok: false; code: "empty" | "no_time" | "invalid_time" | "missing_time" | "past_explicit_time" | "ambiguous"; message: string };
```

### 3.2 支持语法矩阵

1. **Horo 绝对时间**：`@14:30`、`@9:05`、`@3pm`、`@3:30pm`、`@7am`、`@12am`、`@12pm`；裸时间 `14:30`、`08:00`、`3pm`、`3:30 pm`
2. **Horo & 英文相对倒计时**：`30m`、`1.5h`、`1h15m`、`1h 15m`、`45s`、`2h`、`1h30m20s`、`in 20m`、`in 2 hours`、`in 1.5h`、`in 1 hour 30 min`、`in 45 seconds`
3. **中文绝对时间与日期**：`早上7点`、`明早7点半`、`上午10点15`、`中午12点`、`下午3点半`、`晚上9点`、`今晚8点半`、`凌晨2点`、`14点30`、`14点半`、`14点`、`今天 18:30`、`明天 8:00`、`后天 10点`、`周一 9:00`、`下周一 9:00`、`周五下午5点`
4. **中文相对倒计时**：`30分钟后`、`半小时`、`半小时后`、`一个半小时`、`1个半小时后`、`2个半小时后`、`1小时后`、`1小时20分钟后`、`10秒后`、`5分钟`
5. **英文自然语言日期与星期**：`today 18:30 gym`、`tomorrow 8am standup`、`tomorrow at 7:30am`、`next monday 9am review`、`friday 5pm demo`
6. **重复规律**：
   - 中文：`每天 8:00`、`工作日 7:30`、`周末 9:30`、`每周一 10点`、`每周一三五 9:00`
   - 英文：`every day 8:00`、`daily 8am`、`every weekday 7:30`、`weekdays 7:30`、`weekends 9:30`、`every mon,wed,fri 9am`、`every tue/thu 8am`、`every monday 10am`
7. **标签提取**：`#工作`、`#Lab`、`#stand-up`（要求 `#` 前为字符串开头或空白，避免把 `C#` 误识别为标签；按大小写不敏感去重并保留首次出现的写法）。

### 3.3 冻结的歧义与边界规则（验收用例）

| 输入 | 预期解析结果 |
| --- | --- |
| `下午12点` | `12:00`（不变成 24:00） |
| `凌晨12点` | `00:00` |
| `今晚12点` / `晚上12点` | 次日 `00:00` |
| `8:30`、`20:30` | 严格 24 小时制（08:30、20:30），不猜测下午 |
| `今天8点`（当前已过 08:00） | `ok: false, code: "past_explicit_time"`，禁止静默顺延明天 |
| `@08:00` 或 `08:00`（无显式「今天」，当前已过） | 自动顺延至明天 `08:00`，`rolledOverToTomorrow: true` |
| `明天`、`下周一`（缺少具体时刻） | `ok: false, code: "missing_time"`，提示补充时间 |
| `半小时`、`1.5h`、`一个半小时` | 分别解析为 `+30m`、`+90m`、`+90m` |
| `every tue/thu 8am` | `weekly` `[2, 4]` `08:00` |
| `8点 开会 #工作 #Lab` | `08:00`、标题 `开会`、标签 `["工作", "Lab"]` |
| `C#`、`v1.5h2` | 返回 `no_time`（不误触发部分匹配、不把 `C#` 拆成标签） |
| `8点或9点` | 返回 `ambiguous`（检测多时间歧义，禁止误建） |
| `25:00`、`14:99`、`0m` | 返回 `invalid_time` |

---

## 4. 数据模型、跨进程事务与状态机

### 4.1 持久化与并发安全 (`src/core/store.ts`)

- 目录：`~/.config/raycast-alarm/`（支持 `RAYCAST_ALARM_DATA_DIR` 环境变量覆写，测试完全隔离）。
- 文件布局：
  - `alarms.json`：`{ version: 1, revision: number, alarms: Alarm[], updatedAt: string }`
  - `settings.json`：持久化的有效偏好设置（供独立 Runner 读取）
  - `store.lock/`：基于 `fs.mkdirSync` 的跨进程短时互斥目录锁（写入 PID + 时间戳；锁等待指数/短间隔重试上限 2s；超过 10s 的陈旧死锁自动安全清理）。
  - `runner.lock.json`：当前活跃响铃 Runner 的元数据（`pid`, `sessionId`, `startedAt`, `alarmIds`）。
  - `stop-signal.json`：Raycast UI 下发给活跃 Runner 的定向停止/变更指令（`sessionId`, `dismissIds`, `snoozeIds`, `requestedAt`），避免仅凭旧 PID 误杀复用的无关进程！
- **事务写流程**：获取 `store.lock/` → 重新读取最新 `alarms.json` → 执行变更回调（支持按 `triggerToken` 条件提交，若用户在弹窗期间已修改/删除该闹钟则跳过过期写回） → `revision += 1` → 写 `.tmp` 并 `fs.renameSync` 原子替换 → 释放锁。

### 4.2 核心类型 (`src/core/types.ts`)

```ts
export type RecurrenceKind = "none" | "daily" | "weekdays" | "weekends" | "weekly";

export interface RecurrenceRule {
  kind: RecurrenceKind;
  daysOfWeek?: number[]; // 0=Sun..6=Sat
}

export type AlarmStatus =
  | "scheduled"
  | "ringing"
  | "snoozed"
  | "auto_snoozing"
  | "missed"
  | "completed"
  | "disabled";

export interface Alarm {
  id: string;
  title: string;
  tags: string[];
  enabled: boolean;
  status: AlarmStatus;
  hour: number;
  minute: number;
  second: number;
  recurrence: RecurrenceRule;
  nextTriggerAt: string | null;
  /** 防止过期弹窗覆盖新状态 & 防止同一触发点重复响铃的幂等令牌 */
  triggerToken: string | null;
  /** 是否跳过下一次周期触发（用于 Skip Next 展示与恢复） */
  skippedUntil?: string | null;
  sound?: string;
  volume?: number;
  autoSnoozeEnabled?: boolean;
  autoSnoozeIntervalMinutes?: number;
  autoSnoozeMaxCount?: number | "unlimited";
  autoSnoozeCount: number;
  ringingSessionId?: string | null;
  ringingSince?: string | null;
  lastTriggeredAt?: string | null;
  lastMissedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
```

### 4.3 状态机与周期闹钟规则 (`src/core/state-machine.ts`)

1. **Dismiss（关闭）**：
   - 一次性闹钟：`enabled = false`, `status = "completed"`, `nextTriggerAt = null`, `completedAt = now`, `autoSnoozeCount = 0`。
   - 周期闹钟：`enabled = true`, `status = "scheduled"`, `autoSnoozeCount = 0`, `nextTriggerAt = computeNextOccurrence(alarm, now)`。
2. **Manual Snooze（手动稍后提醒）**：
   - `status = "snoozed"`, `autoSnoozeCount = 0`（手动确认后重置自动重试计数），`nextTriggerAt = now + minutes`。
   - 若周期闹钟的 Snooze 目标时间已跨越下一次常规周期点，取常规周期与 Snooze 中较早的有效未来时间，不产生重复条目。
3. **Auto-Snooze（超时未响应）**：
   - 若开启 Auto-Snooze 且（`maxCount === "unlimited"` 或 `autoSnoozeCount < maxCount`）：
     - `nextCandidate = now + intervalMinutes`
     - 若为周期闹钟且 `nextCandidate >= nextRegularOccurrence`：合并至常规周期点（`status = "scheduled"`, `autoSnoozeCount = 0`），避免重叠。
     - 否则：`autoSnoozeCount += 1`, `status = "auto_snoozing"`, `nextTriggerAt = nextCandidate`。
   - 若未开启 Auto-Snooze 或已达上限：
     - 一次性闹钟：`status = "missed"`, `enabled = false`, `nextTriggerAt = null`, `lastMissedAt = now`。
     - **周期闹钟（关键修复）**：绝不永久禁用！记录 `lastMissedAt = now`，发送 Missed 通知，重置 `autoSnoozeCount = 0`，将状态恢复为 `scheduled` 并排期至下一个常规周期点！
4. **Skip Next（周期闹钟跳过下次）**：
   - 仅对启用中的周期闹钟可用，直接将 `nextTriggerAt` 推进至当前 `nextTriggerAt` 之后的下一次周期触发点。
5. **崩溃/休眠恢复 (`reconcileAlarms`)**：
   - 每次读取、同步或 Runner 启动时运行：
     - 若某闹钟处于 `ringing` 但对应的 `runner.lock.json` 不存在或进程已死且超过宽限期（5s），自动恢复：若可 Auto-Snooze 则转入下一步，否则标记 `missed`（周期闹钟恢复下次排期）。
     - 若有闹钟的 `nextTriggerAt` 已过期超过 12 小时（例如合盖数天），不突兀补响，直接按 missed 规则处理并保留通知记录；12 小时内刚过期的由 Runner 补响并在弹窗标注 `Scheduled for HH:MM — your Mac was asleep`。

---

## 5. 原生 `launchd` 调度与防漏看响铃后端

### 5.1 调度生命周期 (`src/backend/scheduler.ts`)

- **Runner 脚本部署**：将内置纯 ESM 脚本部署至 `~/.config/raycast-alarm/bin/alarm-runner.mjs`（记录版本注释，仅在内容变化时覆写），运行器使用当前探测到的绝对 `node` 路径（如 `/opt/homebrew/bin/node`）写入 plist，杜绝 `launchd` 缺少 `PATH` 问题。
- **单一 User LaunchAgent**：`~/Library/LaunchAgents/com.raycast-alarm.scheduler.plist`，Label = `com.raycast-alarm.scheduler`。
- **精确调度策略（避免自杀 `bootout` 与分钟/秒级盲区）**：
  - 每次闹钟集合变更调用 `syncSchedule({ caller: "raycast" | "runner" })`：
  - 计算所有启用闹钟中最早的 `nextTriggerAt`。
  - 若无待触发闹钟：若 `caller === "raycast"`，执行 `launchctl bootout gui/<uid>/com.raycast-alarm.scheduler`（仅在服务不存在时容忍非零退出）并删除 plist。
  - 若有待触发闹钟（距离现在 `deltaMs`）：
    - **远端（`deltaMs > 75_000`）**：将 `StartCalendarInterval` 设为 `nextTriggerAt - 60s`（提前 1 分钟唤醒，解决无秒字段问题，由 Runner 墙钟精确等待至目标毫秒，**绝不提前 1 秒响铃**）。
    - **近端（`deltaMs <= 75_000`）**：将 `StartCalendarInterval` 设为目标分钟兜底，同时在 `caller === "raycast"` 时直接通过 `launchctl kickstart -k gui/<uid>/com.raycast-alarm.scheduler`（或带独立 session lock 的 detached Runner）即时唤醒等待精确秒数。
    - 写入 plist 后，若 `caller === "raycast"` 则 `bootout`（容忍未加载）→ `bootstrap gui/<uid> <plist>` → 用 `launchctl print gui/<uid>/com.raycast-alarm.scheduler` 核验加载成功；若 `caller === "runner"`（Runner 正在自身进程内完成排期）则通过极短延迟的独立子进程更新 plist + reload，严禁 Runner 进程在运行中途 `bootout` 自身导致信号中断！

### 5.2 响铃、渐强音频、弹窗与安全停止 (`src/backend/runner-script.ts`)

1. **批量同时到期**：同一触发窗口（`<= 1500ms`）内多个到期闹钟合并为一次响铃会话（共享音频循环 + 汇总弹窗，标题 `2 alarms`，正文列出各闹钟时间与名称）；若用户在 Raycast 内单独关闭其中 1 个，音频持续播放直到该会话内最后一个闹钟被处理。
2. **渐强循环 `afplay`**：
   - 第 1 轮音量 = `targetVolume * 0.5`，每轮递增至 `0.75` → `1.0 * targetVolume`（Auto-Snooze 重响时每多 1 次起始音量提高一档，既克制又不漏听）。
   - 每播放完间隔 `600ms` 检查 `stopping` 标志后才启动下一次，收到停止信号先置 `stopping = true` 再杀 `afplay` 子进程并等待退出（超时 1s `SIGKILL`）。
3. **原生置顶交互弹窗 (`display alert`)**：
   - 先 `activate` 当前前端对话载体（注意：诚实说明 macOS 全屏/锁屏/专注模式下系统可能限制抢焦点，不承诺绝对穿透锁屏）。
   - 使用 `display alert`（粗体标题 + 清晰正文），不采用 `with icon caution` 的黄色错误三角。
   - **按钮顺序（macOS 右侧为默认回车按钮）**：
     - `[Dismiss] [Snooze 2N min] [Snooze N min]`，`default button "Snooze N min"`，`cancel button "Dismiss"`，`giving up after <ringDurationSeconds>`。
     - **核心安全设计**：用户正在打字时误按 `Enter` 只会延迟 N 分钟，绝不会把闹钟永久关掉；真正关闭需要明确点击 `Dismiss` 或按 `Esc`。
   - 独立 Node 超时兜底定时器（`ringDurationSeconds + 5s`）：即使 `osascript` 异常卡死或失败，也能准时终止音频并按 Auto-Snooze 状态机推进。
4. **安全双向停止（来自 Raycast UI）**：
   - Raycast 执行 Dismiss/Snooze 时，先在事务锁内更新 `alarms.json`，若闹钟正在响铃且存在 `runner.lock.json`：写入 `stop-signal.json`（匹配 `sessionId`），同时校验目标进程仍为本插件的 `alarm-runner.mjs` 后再发送 `SIGUSR1`（刷新/按需停止）或 `SIGTERM`（全部停止），绝不盲杀复用 PID！

---

## 6. 视觉美学、信息层级与文案规范 (Raycast Craft)

### 6.1 克制的 2 色 + 中性色彩系统

彻底拒绝彩虹色，颜色只表示「需要关注」：

| 状态 | Icon | Tint |
| --- | --- | --- |
| Ringing | `Icon.Bell` | `Color.Red`（全扩展唯一红色） |
| Snoozed / Auto-Snoozing | `Icon.Clock` / `Icon.Repeat` | `Color.Orange`（通过文案 `snoozed` / `auto 2/5` 区分，不用第三种颜色） |
| Missed | `Icon.Bell` | `Color.Orange` + 文本 accessory `Missed` |
| Scheduled | `Icon.Alarm` | 无着色（`Color.PrimaryText`） |
| Off / Completed | `Icon.BellDisabled` | `Color.SecondaryText` |
| Inline Quick-Add 预览行 | `Icon.PlusCircle` | 无着色 |
| Tags 胶囊 | — | 统一中性色 `Color.SecondaryText`（不按哈希随机染色） |

### 6.2 `Manage Alarms` 列表与 Inline Quick-Add 规范

- **列表行结构**（不开启 Detail 面板，保证 1–15 条扫描极快）：
  - `title`：补零 24 小时制时间（如 `07:30`），形成天然左对齐时间列。
  - `subtitle`：闹钟名称（如 `起床`）。
  - `accessories`（最多 3 项，从右至左）：
    1. 倒计时 / 状态文案（`in 14h`、`Tomorrow`、`Fri`、`auto 2/5`、`Missed`）
    2. 重复标识（`Icon.Repeat` + 简短标签如 `Daily`、`Weekdays`、`M W F`）
    3. 标签（仅显示第 1 个 `#tag`，超出显示 `+N`）
- **分区逻辑**：
  - `Ringing`（仅非空时显示）→ `Next 24 Hours` → `Later` → `Off`（一次性已完成闹钟 24 小时后自动从 `Off` 隐藏）。
  - 当总条目仅有 1 条（且未在搜索创建）时省略分区标题，界面更呼吸透气。
  - 顶部 `searchBarAccessory` 下拉筛选：`All` / `Active` / `Off` + 现有 `#tags`。
- **Inline Quick-Add 意图隔离 (`filtering={false}`)**：
  - 搜索词为空：展示全部分区闹钟。
  - 解析成功：
    - 若带 `@` 显式创建，或无匹配现有闹钟：`Create` 分区置于最顶部，Enter 直接创建；预览行复刻真实闹钟行形态（`Icon.PlusCircle`、`title: "07:30"`、`subtitle: "起床"`、accessories 显示 `Tomorrow · in 14h 12m` + `#日常`，顺延至明天时附带 tooltip `Today's 14:30 has passed`）。
    - 若无 `@` 且存在匹配现有闹钟：先展示匹配的现有闹钟，`Create` 行紧随其后（或按 `⌘Enter` 在任意行直接按搜索词速建），绝不劫持搜索回车。
  - 解析为 `invalid_time` / `past_explicit_time` / `missing_time` / `ambiguous`：在无匹配时展示一条柔和提示行（如 `Invalid time — try 7:30am or 30m`），普通文本过滤不报错。
- **快捷键规范 (`Keyboard.Shortcut.Common.*`)**：
  - `Enter`（上下文主动作）：Ringing → `Dismiss`；Scheduled → `Edit Alarm`；Off → `Turn On`
  - `⌘N` New Alarm Form、`⌘E` Edit、`⌘D` Duplicate、`⌘T` Toggle On/Off、`⌘S` Snooze 子菜单、`⇧⌘K` Skip Next（周期闹钟，避开 Raycast 保留的 `⌘K`）、`⌃X` Delete（`Action.Style.Destructive` + `confirmAlert`）
- **空状态**：单个 `List.EmptyView`，图标使用扩展图标，标题 `No alarms yet`，描述 `Type above — "7:30am standup", "30m tea", "明早7点 #日常"`，Action 提供 `New Alarm… ⌘N`。

### 6.3 表单 (`AlarmForm`) 细节

- 时间输入使用文本输入框并实时走 `parseAlarmInput`，通过 `info` 实时展示解析预览（Raycast 无纯时间 DatePicker）。
- 重复支持快捷模式（None / Daily / Weekdays / Weekends / Custom）+ `Form.TagPicker` 周一至周日多选。
- 铃声 `Dropdown` 切换 `onChange` 时自动试听（先终止上一次试听进程再播新铃声）。

### 6.4 菜单栏 (`Alarm Menu Bar`) 规范

- 标题：
  - 响铃中：红色 `Icon.Bell` + 闹钟名（截断至 12 字符）
  - Smart 模式（默认）：`>60m` 显示 `14:30`；`≤60m` 显示向上取整 `42m`；`<1m` 显示 `<1m`；无闹钟仅显示单色模板图标（不显示 `No alarms`）
- 下拉菜单：
  - `Ringing — <title>`（仅响铃时：Dismiss `⌘D` / Snooze N min `⌘S` / Snooze 2N min）
  - `Missed`（仅存在时：条目 + Clear All）
  - `Next`（最多 5 条，每条子菜单：Skip Next / Turn Off / Edit…）
  - `Quick Alarm ›`（子菜单：5 min / 15 min / 30 min / 1 hour）
  - `New Alarm… ⌘N` / `Open Manage Alarms ⌘O` / `Preferences… ⇧⌘,`（避开 Raycast 保留的 `⌘,`）

### 6.5 文案规范 (统一清爽英文 UI，支持中英文内容展示)

- Quick Alarm HUD 成功：`Alarm set · 07:30 tomorrow — in 14h 12m`
- Quick Alarm HUD 跨日顺延：`Alarm set · 14:30 tomorrow (today's has passed)`
- Quick Alarm 失败 Toast：`Couldn't read "xyz" — try 30m, 7:30am, 明早7点`（附带 `Open Manage Alarms` 按钮）
- Ringing Alert 标题：`07:30  起床`（多闹钟合并：`2 alarms`）
- Ringing Alert 正文：`#日常 · Weekdays` / `Reminder 2 of 5` / `Scheduled for 07:30 — your Mac was asleep`
- Auto-Snooze 通知：`起床 — ringing again at 07:35 (2/5)`
- Missed 通知：`Missed: 07:30 起床`

### 6.6 扩展品牌图标方向 (`assets/extension-icon.png`, 512×512)

- 现代 macOS Squircle 圆角方形画布（留适当外边距），背景为深午夜墨靛渐变（`#2B2F5A` → `#14162B`），顶部/边缘带 1px 8–10% 白色微光描边以确保在 Raycast 深色模式下不融于背景。
- 中心为极简双铃闹钟剪影：温润象牙白表盘（`#F6F1E7`）+ 10 点与 2 点方向两枚简洁铃铛（无支脚、无数字、无刻度），指针定格在 `7:30`（呼应 `明早7点半` 核心体验），时针与铃锤采用单一珊瑚橙（`#FF7A45`）点缀；柔和左上主光与铃铛接触阴影，16/24/32/64px 均极度清晰可辨。
- 三个命令共用此图标；菜单栏空闲态使用 Raycast 单色模板图标。

---

## 7. 验证与接入标准

1. **TDD 单元测试（Vitest）**：`parser`、`recurrence`、`state-machine`、`store`（含并发锁与 `triggerToken` 幂等）、`scheduler`（plist 生成、提前 1 分钟计算、Runner 脚本生成）、`formatters`（Smart 菜单栏、相对时间、行格式化）全部覆盖，0 failures。
2. **构建与 Lint**：`npm run lint`（`@raycast/eslint-config`）0 errors，`npm run build`（`ray build`）exit 0。
3. **本机 Raycast 真实接入**：使用 `npx ray develop` / Raycast 扩展编译接入本机正在运行的 `/Applications/Raycast.app`，并通过安全隔离测试验证 Runner 响铃脚本与 `launchd` 调度生成无误。
