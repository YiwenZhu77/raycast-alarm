# Raycast Alarm — Official Store Submission & Launch Promotion Kit

## Part 1: Official Raycast Store Submission Checklist

`extensions/raycast-alarm` (and `extensions/alarm`) are both available in `raycast/extensions`.
Everything in this repository is prepped (`CHANGELOG.md`, `package-lock.json`, `LICENSE`, 512×512 icon, 171 passing tests, ESLint/Prettier clean). Complete these 3 quick steps to submit the official PR:

1. **Set your registered Raycast handle** in `package.json`:
   - Replace `"author": "yiwenzhu77"` with your exact Raycast Store username (verify at `https://www.raycast.com/<your-handle>`).
   - Run `npm run lint` and confirm 0 errors.
2. **Capture Store screenshots (`2000×1250` PNGs in `metadata/`)**:
   - Run `npm run dev`, open **Manage Alarms** (with 3–4 clean sample alarms + inline quick-add preview), **Alarm Form**, and **Alarm Menu Bar**.
   - Run Raycast's built-in **Capture Window** command to save 2–4 clean `2000×1250` PNGs into `metadata/`.
3. **Publish PR to `raycast/extensions`**:
   - Note on Swift native HUD for Store CI: Raycast Store runs `ray build` on macOS runners (with Xcode installed). Check whether Store reviewers prefer `native/AlarmAlert.swift` compiled via `prebuild` or Raycast's official `swift/` package tooling (`@raycast/api` Swift build). Keep `osascript` UTF-8 fallback intact so the extension works cleanly even without the binary.
   - Run `npx ray publish` (authenticates via Raycast CLI and opens the Store PR automatically).

---

## Part 2: Ready-to-Post Launch Copy

### 1. Raycast Community Slack (`#showcase`)

> Hey everyone! 👋
>
> Raycast's `Timers` extension is awesome for countdowns, but I kept wishing for a true **Alarm** extension—combining **Horo's** one-line keyboard syntax, **Due's** persistent auto-snooze reminders, and a native macOS floating alert that doesn't interrupt your typing.
>
> So I built **Alarm for Raycast** (open source):
> - ⚡ One-line EN + Chinese NLP: `@14:30 design review #work`, `tomorrow 8am standup`, `every tue/thu 8am`, `明早7点半 起床 #日常`
> - 🪟 Bespoke non-activating SwiftUI floating glass HUD (stays on top across Spaces/full-screen without stealing keyboard focus while you type)
> - 🔔 Real Apple Clock ringtones (`Radar`, `Radial`, `Beacon`, etc.) with rising volume + Auto-Snooze
> - 🧭 Smart Menu Bar (`14:30` > 1h away, `42m` within 1h, `<1m` in final min)
> - 🪶 Zero-idle `launchd` scheduler (no background daemon, rings even when Raycast is closed)
>
> Repo: https://github.com/YiwenZhu77/raycast-alarm
> Feedback & PRs welcome!

---

### 2. Reddit (`r/raycastapp` & `r/macapps`)

**Title:** `I built Alarm for Raycast — one-line EN/CN natural language alarms, Due-style auto-snooze, and a floating SwiftUI glass HUD (open source)`

**Body:**
> I've always loved Raycast's `Timers` extension, but wanted a real alarm clock in Raycast—like **Horo**'s keyboard speed meets **Due**'s unmissable persistent reminders.
>
> **What it does:**
> - **Quick Alarm & Inline Quick-Add**: Type `@14:30 standup #work`, `1.5h laundry`, `tomorrow 8am flight`, `every tue/thu 9am`, or Chinese (`明早7点半 起床 #日常`, `半小时后 看实验`).
> - **Non-activating SwiftUI floating glass HUD**: Floats above all Spaces and full-screen apps, never steals focus while you're typing, and never disappears when you click outside.
> - **Real Apple Clock ringtones + Auto-Snooze**: Uses macOS's built-in `Radar`, `Radial`, `Beacon`, `Alarm`, etc. with rising volume. Ignore it and it automatically re-rings without ever disabling recurring schedules.
> - **Zero-idle `launchd` backend**: Uses a single user LaunchAgent that only wakes for your next alarm—zero CPU idle, and works even when Raycast is quit.
> - **Smart Menu Bar**: Shows `14:30` when >60 min away, `42m` within 60 min, `<1m` in the last minute.
>
> Open-source (MIT) with 171 automated tests:
> https://github.com/YiwenZhu77/raycast-alarm
>
> Would love your feedback before I submit it to the official Raycast Store!

---

### 3. V2EX (`/go/macos` 或 `/go/share`)

**标题：** `开源了一个补齐 Raycast 空白的 macOS 原生闹钟扩展：中英文速输 + Due 式防漏看响铃 + SwiftUI 悬浮毛玻璃 HUD`

**正文：**
> 一直在用 Raycast 的 `Timers` 扩展，但它只有倒计时没有真闹钟；macOS 自带时钟又不支持键盘流速输和防漏看。
>
> 所以照着 **Horo（极速单行语法）+ Due（强自然语言 & Auto-Snooze）+ Timers（原生列表/菜单栏）** 的思路，写了一个开源的 **Alarm for Raycast**：
>
> - **中英文一行速输**：呼出 Raycast 直接敲 `明早7点半 起床 #日常`、`30分钟后 看实验`、`每周一、三、五 9:00`、`@14:30 开会 #工作`、`tomorrow 8am standup` 都能直接建好；
> - **原生 SwiftUI 悬浮毛玻璃弹窗**：专门做成了非抢焦点悬浮面板（置顶跨全屏/跨桌面），**打字按空格/回车不会误关，鼠标点别处也不会消失**，点击按钮一次生效；
> - **真闹钟响铃 + Auto-Snooze**：直接调用 macOS 内置苹果时钟铃声库（默认 `Radar`，支持 `Radial`/`Beacon`/`Alarm` 等 12 款真铃声，渐强循环），超时未点自动稍后重响，且周期闹钟漏响绝不会被误禁用；
> - **零常驻 `launchd` 调度**：只维护一个按需唤醒的 LaunchAgent，无闹钟零后台进程，Raycast 关了也能准点响；
> - **克制审美 + Smart 菜单栏**：>60 分钟显示 `14:30`，1 小时内显示 `42m`，最后 1 分钟显示 `<1m`。
>
> 开源地址（MIT，171 项单测与集成测试）：
> https://github.com/YiwenZhu77/raycast-alarm
>
> 欢迎试用拍砖，准备完善截图后提 PR 上 Raycast 官方 Store！

---

### 4. X / Twitter

> Built the missing **Alarm** extension for @raycastapp ⏰
>
> Combines Horo's one-line speed, Due's persistent Auto-Snooze, and a custom floating SwiftUI glass HUD that never steals focus while you type.
>
> - EN + 中文 NLP (`@14:30 review #work`, `tomorrow 8am`, `明早7点半 起床`)
> - Native Apple Clock ringtones (`Radar`, `Radial`, `Beacon`)
> - Zero-idle `launchd` scheduler (rings even when Raycast is closed)
> - Smart Menu Bar
>
> Open source (MIT): https://github.com/YiwenZhu77/raycast-alarm
>
> *(Attach `docs/hud-preview.png`)*

---

### 5. 即刻 / 小红书

> 给 Raycast 做了个真闹钟插件 ⏰（开源免费）
>
> Raycast 的 Timers 一直只有倒计时没闹钟，干脆自己融合 Horo + Due 撸了一个：
> 1️⃣ 键盘一行中英文速输：`明早7点半 起床 #日常`、`半小时后 看实验`、`@14:30 开会`
> 2️⃣ 原生 SwiftUI 深色磨砂玻璃悬浮窗：跨全屏置顶，**打字/动鼠标完全不会误关**
> 3️⃣ 真苹果时钟铃声（默认 Radar，12 款可选）+ 超时自动 Auto-Snooze 防漏看
> 4️⃣ 单 LaunchAgent 零后台常驻 + Smart 菜单栏显示下次闹钟
>
> GitHub 开源地址：github.com/YiwenZhu77/raycast-alarm
> *(配图：`docs/hud-preview.png` + Raycast 列表截图)*
