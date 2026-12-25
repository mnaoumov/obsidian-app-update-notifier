# App Update Notifier

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-app-update-notifier)](https://github.com/mnaoumov/obsidian-app-update-notifier/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27app-update-notifier%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/app-update-notifier) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-app-update-notifier?label=Obsidian)](https://github.com/mnaoumov/obsidian-app-update-notifier/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-app-update-notifier)

Tells you about a new app, insider (Catalyst) or installer release, even with automatic updates off. It never installs anything.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-app-update-notifier/blob/HEAD/images/films/update-details.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/mnaoumov/obsidian-app-update-notifier/HEAD/images/films/update-details.png"><img src="images/films/update-details.gif" alt="The status bar says one update is out, a click on it opens the details panel listing the App stream up to date and the Installer stream behind, with changelog links and the new installer route, and the panel closes again" width="600"></picture></a>

<!-- markdownlint-enable MD033 -->

- Watches all three release streams: the app, the insider (Catalyst) build and the installer, which automatic updates never touch.
- A status bar item says what is behind, and a click lists every stream with its changelog link.
- Announces each new version once, ever, optionally after a wait of 1 to 14 days.
- Offers the right way to take each update, and warns when the installer's Electron is below the floor Obsidian checks.

## Quick start

1. Install the plugin from [the official Community Plugins repository](https://community.obsidian.md/plugins/app-update-notifier) and enable it.
2. Look at the status bar: it says `Obsidian: up to date` or how many updates are out. Click it to see every stream.

The documentation is an interactive demo vault, with buttons that run a real check, read what this machine is running, and forget which versions you have already been told about. You can open it by:

1. [Browsing it online](https://mnaoumov.dev/obsidian-app-update-notifier/), with nothing installed.
2. Running the `App Update Notifier: Open demo vault` command, on desktop.
3. Downloading `app-update-notifier-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-app-update-notifier/releases).

## Feature tour

### The three streams

Obsidian's version is three separate answers that move independently: the app bundle that automatic updates replace, the insider build published early to Catalyst license holders, and the installer, which carries Electron and which automatic updates never touch. The details panel lists each watched stream, what is installed against what is published, and a changelog link, even for a Catalyst build with no public release.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-app-update-notifier/blob/HEAD/images/screenshots/screenshot-desktop-2.png"><img src="images/screenshots/screenshot-desktop-2.png" alt="Every stream it watches, with a changelog link on each" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [The three streams](https://mnaoumov.dev/obsidian-app-update-notifier/guides/the-three-streams/)

### When automatic updates are off

Turning off automatic updates also turns off Obsidian's checking. This plugin checks at startup and then hourly, from the same sources Obsidian's own updater reads. A failed check is silent and keeps the last answer, rather than saying "up to date" when it could not tell.

More: [When automatic updates are off](https://mnaoumov.dev/obsidian-app-update-notifier/guides/when-automatic-updates-are-off/)

### The installer and Electron

Obsidian gates features on a minimum Electron version, and only a new installer brings a new Electron. The plugin warns when the bundled Electron is below the floor Obsidian checks, and links the installer for your operating system and architecture.

More: [The installer and Electron](https://mnaoumov.dev/obsidian-app-update-notifier/guides/the-installer-and-electron/)

### Being notified

One notice per new version, ever, with the route to take it: a new installer, or Obsidian's own updater in `Settings → General`. On mobile, which has no status bar, a ribbon action stands in while an update is out. An optional wait keeps a new release out of the notice until it has been out for 1, 3, 7 or 14 days.

More: [Being notified](https://mnaoumov.dev/obsidian-app-update-notifier/guides/being-notified/)

### Settings

Every option in one tab, plus a read-only row reporting what Obsidian's own automatic-updates setting is.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-app-update-notifier/blob/HEAD/images/screenshots/screenshot-desktop-1.png"><img src="images/screenshots/screenshot-desktop-1.png" alt="Every option in one place, plus what Obsidian is set to" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Settings](https://mnaoumov.dev/obsidian-app-update-notifier/guides/settings/)

## Documentation

- [Documentation](https://mnaoumov.dev/obsidian-app-update-notifier/): the demo vault as a website, one guide per feature.
- [The three streams](https://mnaoumov.dev/obsidian-app-update-notifier/guides/the-three-streams/): the app, the insider build and the installer, and where each is read from.
- [When automatic updates are off](https://mnaoumov.dev/obsidian-app-update-notifier/guides/when-automatic-updates-are-off/): what the setting stops, and how the plugin checks instead.
- [The installer and Electron](https://mnaoumov.dev/obsidian-app-update-notifier/guides/the-installer-and-electron/): what an old installer costs, and the Electron you would move to.
- [Being notified](https://mnaoumov.dev/obsidian-app-update-notifier/guides/being-notified/): the status bar, the mobile ribbon action, notices, update routes and the release wait.
- [Settings](https://mnaoumov.dev/obsidian-app-update-notifier/guides/settings/): every option and its default.
- [Debugging](https://mnaoumov.dev/obsidian-lib/guides/debugging/): debug messages for this plugin (id: `app-update-notifier`) are hidden by default.
- [Changelog](https://github.com/mnaoumov/obsidian-app-update-notifier/blob/HEAD/CHANGELOG.md)
- [Contributing](https://github.com/mnaoumov/obsidian-app-update-notifier/blob/HEAD/CONTRIBUTING.md)
- [Beta versions](https://github.com/mnaoumov/obsidian-app-update-notifier/releases): install the latest beta with [BRAT](https://community.obsidian.md/plugins/obsidian42-brat), by clicking [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-app-update-notifier).

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `App Update Notifier` differs |
| --- | --- | --- |
| [`Plugin Update Tracker`](https://community.obsidian.md/plugins/obsidian-plugin-update-tracker) | Community-plugin update checks; release notes; update install; risk statistics; wait before showing; ignore a version | Complements it: watches Obsidian's own app, Catalyst and installer releases instead of plugins; never installs anything |
| [`Update Radar`](https://community.obsidian.md/plugins/update-radar) | Community-plugin and theme update checks; release notes; update, rollback, snooze; abandoned-plugin flags | Complements it: watches Obsidian's own app, Catalyst and installer releases instead of add-ons; never installs anything |

Last searched for similar plugins on 2026-11-21.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-app-update-notifier/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `App Update Notifier: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in. `App Update Notifier: Request a feature` opens the feature request form with the plugin version filled in, and `App Update Notifier: Start a discussion` opens a new question in the repository's Discussions.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-app-update-notifier/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
