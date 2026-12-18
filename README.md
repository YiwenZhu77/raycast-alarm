# Alarm for Raycast

Set alarms in English or Chinese on macOS. After setup, a single user LaunchAgent starts a standalone Node runner near the next alarm. Raycast does not need to stay open for an already scheduled alarm.

## Local install

Install Raycast, the Xcode Command Line Tools (Swift), and Node.js 22 or newer on macOS, then run these commands from the project root.

```sh
npm ci
npm run dev
```

Wait for the successful build and search Raycast for **Manage Alarms**. You can also run Raycast's **Import Extension** and select this directory after installing dependencies. Enable **Alarm Menu Bar** in Extensions if desired. Stop the development watcher with Ctrl+C. Run `npm run dev` again after changing runner code to regenerate its bundled asset.

## Keyboard workflow

**Quick Alarm** accepts a single argument. In **Manage Alarms**, type the same input to preview a new alarm. Existing matches come first. Use **⌘↵** to create directly or prefix the time with **@** to put Create first.

| Input                                             | Result                      |
| ------------------------------------------------- | --------------------------- |
| `@14:30 design review #work`                      | Next 14:30, tagged work     |
| `1h15m tea`, `in 45 seconds`, `半小时后 看实验`   | Countdown                   |
| `明早7点半 起床 #日常`, `tomorrow at 8am standup` | Tomorrow morning            |
| `每周一三五 9:00`, `every tue/thu 8am`            | Selected weekdays           |
| `weekdays 7:30`, `周末 9:30`                      | Weekday or weekend schedule |

Bare times use a 24-hour clock. A past time rolls to tomorrow unless you explicitly say today. Search by title, time or tag. Use the dropdown for active, off and tag filters.

| Manage Alarms                                   | Shortcut     |
| ----------------------------------------------- | ------------ |
| Dismiss ringing / edit active / enable inactive | ↵            |
| New / edit / duplicate                          | ⌘N / ⌘E / ⌘D |
| Toggle / snooze                                 | ⌘T / ⌘S      |
| Skip next recurring occurrence                  | ⇧⌘K          |
| Delete with confirmation                        | ⌃X           |

Raycast reserves ⌘K for Actions and ⌘, for app preferences. Use ⇧⌘, for extension preferences in the menu. The menu also offers ⌘D to dismiss, ⌘S to snooze, ⌘N to create, ⌘O to manage and four countdown presets.

## Ringing and recovery

Return in the native alert snoozes for the configured interval. Space snoozes for twice that interval. Escape dismisses. Radar is the default at 100% target volume. Sound previews last up to four seconds. If a ringtone is unavailable, playback falls back to a matching system sound or Hero. Simultaneous alarms share one alert and a rising sound loop. Respond to individual alarms in Raycast or use the dialog for all remaining alarms. Ignored alerts retry according to Auto-Snooze preferences. Missed recurring alarms keep their regular schedule. Completed one-offs disappear from Off after 24 hours.

The Mac must be awake and signed in to ring on time. Sleep can delay delivery, and full-screen apps, Focus, a locked screen, muted output and notification permissions can limit alerts. Alarms more than 12 hours late are marked missed. The menu refreshes about once a minute and can lag behind the runner.

## Maintenance

Use **Check Scheduler** or **Repair Scheduler** in Manage Alarms, especially after moving Node. Before removing the extension, turn off all alarms and run **Remove Scheduler**. This removes the user job and runner while retaining data in `~/.config/raycast-alarm/`. The only job is `~/Library/LaunchAgents/com.raycast-alarm.scheduler.plist`.

`npm test` builds the standalone ESM asset and runs Vitest with temporary directories and simulated system processes. `npm run typecheck`, `npm run lint` and `npm run build` check TypeScript, Raycast metadata/style and the distribution build. Full Raycast lint requires a registered Raycast author. The local manifest uses the project owner's GitHub handle until a Raycast username is confirmed.
