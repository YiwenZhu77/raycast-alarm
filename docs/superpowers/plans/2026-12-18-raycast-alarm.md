# Raycast Alarm Implementation Plan

> **For agentic workers:** Follow TDD (`write failing test -> verify FAIL -> minimal implementation -> verify PASS -> commit`). All core logic must be covered by Vitest unit tests before UI wiring.

**Goal:** Build a production-grade macOS Raycast Alarm extension (`raycast-alarm`) combining Horo one-line keyboard syntax, Due bilingual NLP + persistent progressive-volume ringing with Auto-Snooze, and Timers-style Raycast list + Smart menu bar UI, backed by a zero-idle macOS `launchd` + Node runner backend.

**Architecture:** Clean 3-layer architecture — (1) pure deterministic domain layer (`src/core/*`) for bilingual parsing, recurrence math, alarm state machine, formatting, and cross-process locked JSON persistence; (2) native macOS backend (`src/backend/*`) deploying a self-contained ESM Node runner orchestrated by a single user LaunchAgent with exact-second wait, progressive `afplay` loop, `display alert` (default Snooze), and safe signal-based bidirectional stop; (3) restrained Raycast React UI (`src/manage-alarms.tsx`, `src/quick-alarm.tsx`, `src/menu-bar-alarms.tsx`, `src/components/AlarmForm.tsx`).

**Tech Stack:** TypeScript, React 19, `@raycast/api` (^2.18.0), `@raycast/utils` (^2.3.3), `@raycast/eslint-config` (^2.2.0), Vitest, macOS `launchd` / `afplay` / `osascript`.

**Spec:** `/Users/yiwen/work/raycast-alarm/docs/PRD.md` (v1.1)

## Global Constraints

- Platform: macOS (verified macOS 26.6, Node v26.12.0, npm 11.20.0, Raycast.app).
- Storage: `~/.config/raycast-alarm/` (overridable via `RAYCAST_ALARM_DATA_DIR` for full test isolation; tests MUST NEVER touch real `~/Library/LaunchAgents` or `~/.config/raycast-alarm`).
- Color restraint: 2 semantic accent colors (`Color.Red` for Ringing ONLY, `Color.Orange` for Snoozed/Auto-Snoozing/Missed) + neutrals (`PrimaryText`, `SecondaryText`). No Purple/Yellow, no hashed tag colors.
- Ringing safety: Default button in `display alert` MUST be `Snooze N min` (derived from `defaultSnoozeMinutes`), second snooze `2N min`, `Dismiss` as cancel button — never accidentally dismiss on Enter.
- Recurring missed safety: Reaching max Auto-Snooze on a recurring alarm MUST log missed, reset `autoSnoozeCount`, and schedule the next regular cycle — NEVER disable it.
- All `package.json` preference dropdown values/defaults must be strings; checkboxes must include `label`.
- Verification gate: `npm test`, `npm run lint`, `npm run build` must all pass with 0 errors before completion.

---

## File Map

- `package.json`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.ts`, `.gitignore`, `README.md`
- `assets/extension-icon.png` (512×512 custom icon)
- `src/core/types.ts` — shared domain types, `SYSTEM_SOUNDS`, `DEFAULT_SETTINGS`
- `src/core/recurrence.ts` + `tests/recurrence.test.ts`
- `src/core/parser.ts` + `tests/parser.test.ts`
- `src/core/state-machine.ts` + `tests/state-machine.test.ts`
- `src/core/formatters.ts` + `tests/formatters.test.ts`
- `src/core/store.ts` + `tests/store.test.ts`
- `src/backend/runner-source.ts` + `src/backend/scheduler.ts` + `tests/scheduler.test.ts`
- `src/lib/preferences.ts`
- `src/components/AlarmForm.tsx`
- `src/manage-alarms.tsx`
- `src/quick-alarm.tsx`
- `src/menu-bar-alarms.tsx`

---

## Tasks

### Task 1: Project Scaffold & Tooling
**Files:** `package.json`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.ts`, `.gitignore`
- Initialize Raycast extension manifest with 3 commands (`manage-alarms`, `quick-alarm`, `menu-bar-alarms`), all 9 preferences from PRD §2.2, `icon: "extension-icon.png"`.
- Install `@raycast/api`, `@raycast/utils`, `vitest`, `@raycast/eslint-config`, `eslint`, `typescript`, `@types/node`, `@types/react`.
- Verify `npx vitest --version` and `npx ray --version`.

### Task 2: Domain Types & Recurrence Engine (TDD)
**Files:** `src/core/types.ts`, `src/core/recurrence.ts`, `tests/recurrence.test.ts`
- **Produces:**
  - `computeNextOccurrence(hour: number, minute: number, second: number, recurrence: RecurrenceRule, after: Date): Date`
  - `formatRecurrenceShort(rule: RecurrenceRule): string | null`
- Test cases: none (same day vs rollover), daily, weekdays (Fri→Mon, Sat→Mon), weekends (Mon→Sat, Sun after→next Sat), weekly (`[1, 3, 5]`, `[2, 4]`, wrap around week), exact-second equality rollover, short labels (`Daily`, `Weekdays`, `Weekends`, `M W F`, `Tue Thu`).

### Task 3: Bilingual NLP & Horo Syntax Parser (TDD)
**Files:** `src/core/parser.ts`, `tests/parser.test.ts`
- **Consumes:** `RecurrenceRule`, `computeNextOccurrence`
- **Produces:** `parseAlarmInput(input: string, now?: Date): ParseResult`
- Test cases (>= 40 assertions covering every table row in PRD §3.2 and §3.3):
  - Horo absolute (`@14:30`, `@9:05`, `@3pm`, `@3:30pm`, `@7am`, `@12am`, `@12pm`, bare `14:30`, `8:30`, `20:30`)
  - Horo & EN relative (`30m`, `1.5h`, `1h15m`, `1h 15m`, `45s`, `1h30m20s`, `in 20m`, `in 1 hour 30 min`, `in 45 seconds`)
  - CN absolute & period (`早上7点`, `明早7点半`, `上午10点15`, `中午12点`, `中午1点`, `下午3点半`, `下午12点`, `晚上9点`, `今晚8点半`, `今晚12点`, `凌晨2点`, `凌晨12点`, `14点30`, `14点半`, `今天 18:30`, `明天 8:00`, `后天 10点`, `周一 9:00`, `下周一 9:00`, `周五下午5点`)
  - CN relative (`30分钟后`, `半小时`, `半小时后`, `一个半小时`, `1个半小时后`, `2个半小时后`, `1小时20分钟后`, `10秒后`, `5分钟`)
  - EN date/weekday (`today 18:30 gym`, `tomorrow 8am standup`, `tomorrow at 7:30am`, `next monday 9am review`, `friday 5pm demo`)
  - Recurrence (`每天 8:00`, `工作日 7:30`, `周末 9:30`, `每周一三五 9:00`, `every day 8:00`, `daily 8am`, `every weekday 7:30`, `every mon,wed,fri 9am`, `every tue/thu 8am`)
  - Tags & Title (`8点 开会 #工作 #Lab`, case-insensitive dedup, `C#` NOT a tag)
  - Rollover vs explicit past (`@08:00` past → tomorrow `rolledOverToTomorrow: true`; `今天8点` past → `past_explicit_time` error)
  - Rejection/ambiguity (`明天` → `missing_time`; `下周一` → `missing_time`; `25:00`, `14:99`, `0m` → `invalid_time`; `v1.5h2`, `C#` → `no_time`; `8点或9点` → `ambiguous`; `""` → `empty`).

### Task 4: Alarm State Machine & Reconciliation (TDD)
**Files:** `src/core/state-machine.ts`, `tests/state-machine.test.ts`
- **Consumes:** `Alarm`, `AlarmSettings`, `ParsedAlarm`, `computeNextOccurrence`
- **Produces:** `makeTriggerToken`, `createAlarmFromParsed`, `createAlarmFromFields`, `dismissAlarm`, `snoozeAlarm`, `autoSnoozeOrMissAlarm`, `skipNextOccurrence`, `toggleAlarm`, `reconcileAlarms`, `findDueAlarms`, `findNextScheduledAlarm`
- Test cases: one-off dismiss→completed, recurring dismiss→next cycle, manual snooze resets `autoSnoozeCount` and clamps against next cycle, auto-snooze increment & unlimited & merge into next cycle, recurring max-auto-snooze logs `lastMissedAt` and stays `scheduled` (never disabled!), skip-next advances recurring alarm, stale `ringing` recovery, >12h overdue marks missed cleanly.

### Task 5: Cross-Process Locked Store (TDD)
**Files:** `src/core/store.ts`, `tests/store.test.ts`
- **Consumes:** `StoreData`, `AlarmSettings`, `RunnerLock`, `StopSignal`
- **Produces:** `getDataDir`, `readStore`, `updateStore`, `readSettings`, `writeSettings`, `readRunnerLock`, `writeRunnerLock`, `clearRunnerLock`, `writeStopSignal`, `readStopSignal`, `clearStopSignal`
- Test cases: creates dir/defaults on fresh `RAYCAST_ALARM_DATA_DIR`, atomic write increments `revision`, lockfile serializes concurrent updates without losing edits, stale lock >10s auto-recovers, conditional `triggerToken` prevents stale runner overwrite after Raycast dismiss/delete, settings persistence round-trip.

### Task 6: Presentation Formatters & List Partitioning (TDD)
**Files:** `src/core/formatters.ts`, `tests/formatters.test.ts`
- **Produces:** `formatTime24`, `formatCountdown`, `formatMenuBarTitle`, `formatHudSuccess`, `formatRowAccessories`, `formatAlertPayload`, `partitionAlarmsForList`
- Test cases: Smart menu bar mode (`>60m` → `14:30`, `42m` rounded up, `<1m`, ringing title truncated <= 12 chars, empty → `undefined`), 24h completed hiding in `Off`, single-alarm section header omission, tag truncation (`first + +2`), inline Quick-Add vs search match ordering (`@` always first, match keeps existing first, no match puts Create first).

### Task 7: Native macOS Runner Script & LaunchAgent Scheduler (TDD)
**Files:** `src/backend/runner-source.ts`, `src/backend/scheduler.ts`, `tests/scheduler.test.ts`
- **Consumes:** `store.ts`, `state-machine.ts`, `formatters.ts`
- **Produces:** `RUNNER_VERSION`, `buildRunnerScript`, `ensureRunnerDeployed`, `buildLaunchAgentPlist`, `syncSchedule`, `stopRingingAlarms`, `previewSound`, `stopSoundPreview`, `uninstallScheduler`, `getHealthStatus`
- Key details:
  - Generated `alarm-runner.mjs` is valid Node ESM syntax (verify with `node --check` in test!).
  - Plist uses detected absolute Node path (`process.execPath` or `/opt/homebrew/bin/node`), `StartCalendarInterval` shifted `-60s` for distant alarms so runner waits drift-safely to exact second without ever firing early.
  - Progressive `afplay` volume ramp (`0.5 -> 0.75 -> 1.0`, escalated on auto-snooze).
  - `osascript` `display alert` with `[Dismiss] [Snooze 2N min] [Snooze N min]`, default button `Snooze N min`, safe AppleScript escaping via env vars, independent Node timeout failsafe.
  - Safe stop via `stop-signal.json` + process command verification before signaling; never self-`bootout` while running.
  - Tests inject a mock `exec` runner and temp `RAYCAST_ALARM_DATA_DIR` + temp `launchAgentsDir` so tests never touch real system LaunchAgents!

### Task 8: Raycast Commands & UI Components
**Files:** `src/lib/preferences.ts`, `src/components/AlarmForm.tsx`, `src/manage-alarms.tsx`, `src/quick-alarm.tsx`, `src/menu-bar-alarms.tsx`
- Wire all 3 commands and `AlarmForm` strictly following PRD §2 and §6 (2-color + neutral palette, `filtering={false}`, inline Quick-Add, `Keyboard.Shortcut.Common.*`, `Skip Next`, sound preview on dropdown `onChange`, `launchCommand` non-fatal background refresh of menu bar, health check / cleanup action).

### Task 9: Multi-AI Code & Aesthetic Review, Polish, and Real Raycast Integration
- Run full `npm test`, `npm run lint`, `npm run build`.
- Dispatch Multi-AI code + UX/aesthetic review (GPT-6.3 Astra + Claude Opus 5.5) against the actual implemented codebase.
- Fix any findings, re-verify `npm test`, `npm run lint`, `npm run build`.
- Test real `alarm-runner.mjs` syntax & isolated dry-run, and connect/load the built extension into local Raycast (`npx ray develop` / Import Extension check).
