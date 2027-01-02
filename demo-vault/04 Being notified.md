# Being notified

A notifier that interrupts you every hour is a notifier you turn off, so this one is built to be quiet. There is a status bar item you can look at whenever you want, and exactly one notice per release, ever.

## The status bar item

At the bottom of the window the plugin keeps one item. It says **Obsidian: up to date**, or it counts what is behind — **Obsidian: 2 updates** — and it does not change color or move until something actually changes. Before the first successful check it says **Obsidian: not checked**, which is a different statement from "up to date" and is deliberately not dressed up as one.

Clicking it opens the details panel: every stream being watched, what is installed against what is published, and a changelog link for each.

```codescript-toolkit-button
---
caption: Hide the status bar item
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowStatusBarItem: false });
```

Look at the status bar — the item is gone immediately, without waiting for the next check.

```codescript-toolkit-button
---
caption: Show it again
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowStatusBarItem: true });
```

On iOS the item is hidden whatever this setting says, because Obsidian publishes no release feed for iOS and the only honest thing the item could report there is "unknown".

## The ribbon action on a phone or tablet

Mobile Obsidian has no status bar, so there the plugin uses the ribbon instead. While an update is available, the ribbon menu carries an **Obsidian update available** entry that opens the same details panel. Once everything is up to date the entry is removed, not just hidden, so it never sits in the menu saying nothing.

```codescript-toolkit-button
---
caption: Turn the ribbon action off
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowMobileRibbonAction: false });
```

```codescript-toolkit-button
---
caption: Turn it back on
---
await require('/demoSetup.ts').changeSettings(app, { shouldShowMobileRibbonAction: true });
```

On desktop these buttons change nothing you can see, because desktop has the status bar item.

## One notice per version, ever

When a check finds a version it has not told you about, it shows a single notice naming the version, linking its changelog, and offering the ways to take it. Then it writes that version down and never mentions it again — not on the next check, not after a restart, not after a reload. A release you have already been told about is not news.

## What a notice offers you

A notice that only says "1.13.7 is out" leaves you to work out what to do about it, so each one carries the routes as well. On desktop there are two possible routes, and each update gets the ones that actually work for it:

- **Update with new installer (recommended)** — a link to the download page for your operating system and architecture. This is the route that also moves the Electron underneath Obsidian; see [03 The installer and Electron](<./03 The installer and Electron.md>) for why that matters. It is offered for an installer update, and for an app update only when a newer installer is out as well — otherwise the download page would just give you the installer you already have. It is never offered for an insider build: Catalyst builds ship no installer at all.
- **Obsidian's own updater, in `Settings → General`** — `Settings → General` is a link that opens that tab. The sentence names the button you will find there: **Check for updates** normally, or **Relaunch** once Obsidian has already downloaded the update, in which case the notice says so — for example *1.16.0 is downloaded. To install it, press Relaunch in Settings → General.* This replaces the `obsidian.asar` bundle and leaves your installer exactly where it was.

The plugin opens the tab and leaves the button to you. It installs nothing itself, so nothing restarts Obsidian behind your back.

On a phone or tablet you get a single **Update Obsidian** link instead, and both of the routes above are the reason why. There is no installer to replace on mobile — the same reason the panel shows you no Installer row at all — and `Settings → General` with its update button is a desktop tab that does not exist there. The link goes to the same download page, which knows which platform asked. It deliberately does not send you to an app store: the plugin cannot tell whether you installed Obsidian from one, and if you are reading this you are quite likely the sort of person who did not.

### When the new version is a Catalyst build

An insider build is only installable by [Catalyst](https://obsidian.md/help/early-access) supporters, so a notice about one says what is needed rather than offering a route that would not work: *Installing this build needs a Catalyst license, with insider builds switched on in Settings → General.*

On a phone or tablet the second half of that sentence changes, for the same reason the install routes do: there is no `Settings → General` tab on mobile and no insider toggle anywhere in the app. Getting on the channel there runs through Obsidian's own early-access instructions instead — a Catalyst license, the `Discord` badge it grants, and the insider channels, where the download waits as a TestFlight link on iOS and an APK on Android. So the mobile wording names that: *"Installing this build needs a Catalyst license, and the mobile download is reached through Obsidian's insider Discord channels rather than the app store."* The link beside it goes to the page where those steps are written down.

Note what it does **not** say. It never tells you that you have no Catalyst, because the plugin genuinely cannot tell. Obsidian keeps the license itself out of reach of plugins; all that is readable is whether the insider setting is switched on. When it is on you must have a license — Obsidian hides the setting entirely otherwise — so the notice offers the install route. When it is off, that could equally mean you hold a license and simply turned the setting off, and the wording is written to be correct for both readers. On mobile the setting cannot be read at all, so a third reader turns up there — someone already running an insider build — and the mobile sentence describes where the channel is rather than telling that person to go and get on it.

That is easy to describe and hard to see, because by the time you read this the plugin has almost certainly already told you about everything it knows. So this button forgets:

```codescript-toolkit-button
---
caption: Forget which versions I have been told about
---
await require('/demoSetup.ts').forgetAnnouncedVersions(app);
```

```codescript-toolkit-button
---
caption: Now check again
---
require('/demoSetup.ts').runUpdateCheckNow(app);
```

If anything is behind, you get the notices again. Press the check button a second time without forgetting first, and you get none — which is the actual feature.

The record lives in the plugin's own `data.json`, under `notifiedVersions`, as one entry per stream. One entry, not a history: it holds the newest version you were told about and nothing else, so it cannot grow however long the plugin runs.

## Waiting out the hotfix window

A `.0` release is often followed by a `.1` within days. If you would rather hear about a release only once it has survived that window, set a wait: the release stays out of the notice and the status bar count until it has been out that long. A newer release on the same stream starts the wait again, so a hotfix arriving on day six of a seven-day wait is itself held for seven days. The wait is counted per stream, from the date that stream got the release: the insider stream from its early-access date, the app and the installer from the public one.

Nothing is hidden from you if you go and look. The details panel still lists a waiting release as an update, with a line saying when its wait ends. A release that no feed dates is never held, because a wait that cannot end would silently become a filter.

```codescript-toolkit-button
---
caption: Wait a week before announcing a release
---
await require('/demoSetup.ts').changeSettings(app, { releaseWaitInDays: 7 });
```

```codescript-toolkit-button
---
caption: Show the details panel
---
require('/demoSetup.ts').runUpdateCheckNow(app);
```

If the newest release is less than a week old, the panel marks it as waiting and the status bar no longer counts it.

```codescript-toolkit-button
---
caption: Announce releases at once again
---
await require('/demoSetup.ts').changeSettings(app, { releaseWaitInDays: 0 });
```

## How often it looks

By default the plugin checks once an hour, which is what Obsidian's own updater does, plus once when Obsidian starts. You can make it slower, or turn scheduled checks off entirely and use the command when you feel like it — see [05 Settings](<./05 Settings.md>).

```codescript-toolkit-button
---
caption: Check only when I ask
---
await require('/demoSetup.ts').changeSettings(app, { checkIntervalInMinutes: 0 });
```

```codescript-toolkit-button
---
caption: Back to hourly
---
await require('/demoSetup.ts').changeSettings(app, { checkIntervalInMinutes: 60 });
```
