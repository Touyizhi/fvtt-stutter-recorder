**English** | [简体中文](README.zh-CN.md)

# FVTT Stutter Recorder

Did the game pause when you selected a token, opened a character sheet, or rolled dice? Click **FPS** on the affected client to see how long the input waited, which callbacks ran, and which windows refreshed.

**Foundry VTT 13.351** · No required modules · Monitoring off by default

## Install

In **Add-on Modules → Install Module**, paste this **Manifest URL**:

```text
https://github.com/Touyizhi/fvtt-stutter-recorder/releases/latest/download/module.json
```

For a manual install, download the `fvtt-stutter-recorder-*.zip` asset from the [latest release](https://github.com/Touyizhi/fvtt-stutter-recorder/releases/latest), not a GitHub *Source code* archive. Extract it into `Data/modules/` so the manifest is at `Data/modules/fvtt-stutter-recorder/module.json`.

## Capture a stutter

1. **GM:** Enable **FVTT 卡顿记录器 (Stutter Recorder)** in **Manage Modules**. After updating, fully reload each client.
2. **On the client that stutters:** Open **Configure Settings → Module Settings → Stutter Recorder → View recent stutters** and click **Start monitoring**. You can also check **Monitor this client** and save. The FPS meter appears in the upper right by default.
3. Repeat the action, then click **FPS**. If the report says **Collecting evidence**, give it a moment. Use **Recent stutters** to compare incidents.
4. Click **Stop monitoring** to stop recording and hide the meter. Reopen **View recent stutters** to read saved reports. Click **Export JSON** to save a copy of your recent history.

The recorder remembers your monitoring preference on this client. To investigate a slow world load, start monitoring **before** reloading. It can’t reconstruct actions that happened while monitoring was off.

## Read a report

Suppose you clicked to roll and waited **180 ms**. If the press spent **160 ms** in the input queue, check what was running before the click. If it queued for only **1 ms** but building the dialog took **160 ms** of synchronous work, start with the dialog’s render steps.

| Report section | What to look for |
| --- | --- |
| Recent stutters | How long the pause lasted. Overlapping signals count only once. |
| Recent trends | Canvas or page FPS, slow frames, and gaps. Time in a hidden tab doesn’t count as dropped frames. |
| Recent actions / Last roll dialog | For a matched input, compare queue time, synchronous work, and when the button was known to be clickable. Unobserved steps stay unknown. |
| Timed calls, callers and evidence | A callback’s time can include child calls. A module appearing near a stutter doesn’t prove it caused it. |

## Performance and privacy

Monitoring adds overhead. Turn it on only while diagnosing a problem. The meter updates the FPS number in place about every 0.75 seconds. Opening or closing the sidebar adjusts the meter without a page-wide CSS check.

- Reports stay in this browser, separated by world and user. It keeps up to 20 recent stutters, fewer if storage fills up. Trends, actions, and load records have separate limits. **Clear local history** clears this client’s records for the current world and user.
- The module doesn’t record your screen or upload reports. Where supported, **Sync to file…** updates a dedicated local JSON file you choose. **Stop syncing** leaves the file on disk.
- **Review exports before sharing.** They can contain timestamps, system and module versions, code paths, function names, and window class names. Share only relevant, redacted excerpts.

## Language and compatibility

The links at the top switch this guide only. Since 0.7.0, the interface follows your Foundry client language: Simplified Chinese (`cn`, `zh`, `zh-cn`, `zh-CN`) or English for other languages. Reload when prompted. Switching languages keeps your history and monitoring preference. Raw v1 JSON, file sync, and API data retain the original field names and Chinese diagnostic text.

Basic FPS and slow-frame recording work independently of the game system. Roll diagnostics depend on the dialog and code path. Development used dnd5e 5.2.5 and Midi-QOL 13.0.63. V14 support hasn’t been verified. The ZIP doesn’t include a standalone desktop sampler. Browser clients don’t need a debugging port.

## Feedback and development

When [reporting a problem](https://github.com/Touyizhi/fvtt-stutter-recorder/issues/new), include your Foundry, system, and module versions, browser or desktop client, GM or player role, steps to reproduce, and whether the problem persists with monitoring off. Don’t upload world saves, personal logs, or complete configurations.

- **Node.js 22.6+:** `npm test` runs the offline tests. The module has no runtime npm dependencies.
- **Optional browser tests:** With Chrome and Playwright installed (`npm install --no-save --package-lock=false playwright`), run `npm run test:browser`. The tests use a simulated client, not a live world.
- **Python 3.9+:** `python tools/package.py` builds `dist/module.json` and the versioned ZIP. To test an extracted ZIP, set `FSR_MODULE_PATH` to the folder containing `module.json` before running the browser tests.
- **Translations:** Keep the keys and placeholders in `lang/en.json` and `lang/cn.json` in sync. The UI displays historical records in the client language.

The [MIT license](LICENSE) covers this repository’s code. This independent module requires a licensed copy of Foundry Virtual Tabletop and includes no Foundry software, game systems, or game assets.
