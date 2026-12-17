# DSH Skill Manager

[![CI and release](https://github.com/caelaxie/dsh-skill-manager/actions/workflows/release.yml/badge.svg)](https://github.com/caelaxie/dsh-skill-manager/actions/workflows/release.yml)

Choose which skills DeepSeek Harness can use in each session. Set defaults for future sessions in **Settings → Skills**.

## Install on Desktop

Use DeepSeek Harness 0.3.x (0.3.0-rc.1 or later, before 0.4.0). Open the desktop app once to initialize the profile. Quit the app fully before you install the plugin. If you installed the earlier unscoped build, remove it with `dsh plugin --profile desktop remove dsh-skill-manager` first.

For a local build, follow [Build and test](#build-and-test). For a published version, download the archive and `SHA256SUMS` from the [latest GitHub release](https://github.com/caelaxie/dsh-skill-manager/releases/latest). Run these commands in the download directory.

```sh
shasum -a 256 -c SHA256SUMS
dsh plugin --profile desktop add --offline "$PWD"/caelaxie-dsh-skill-manager-*.tgz
```

Reopen DeepSeek Harness. For DSH Web, replace `desktop` with `web` and restart the web server.

## Change skills in a session

1. Open **Skills** next to **Statistics**. [View the session tab](docs/session.png).
2. Choose **Loaded** to see which skills DSH has used in this conversation. Choose **All** to see every skill DSH found for this session.
3. Select a skill name to inspect its description, source, and location.
4. Change **Available** to control future loads in this session. The change takes effect on the next step. Select **Undo** to revert the change.

Turning a skill off leaves previous instructions in the conversation. **Loaded** records successful skill tool calls, PTC skill calls, and explicit slash invocations. Ordinary file reads do not count. After context compaction, the marker still records the original load.

DSH can cache slash suggestions. If a suggestion looks stale, reconnect the client. DSH checks availability when it resolves a skill.

## Set defaults

1. Open **Settings → Skills** or select **New session defaults** on the session tab. [View the settings page](docs/settings.png).
2. Search by name or filter by source. Turn off any skills you want to exclude from new sessions.
3. Select **Done**. Each change saves immediately. Create a new session to check the defaults.

Existing sessions keep their settings. DSH loads instructions on demand. Enabling a skill makes it available through its supported invocation methods. The agent preset and working directory determine which skills DSH can find. Settings uses the default preset and directory.

DSH Skill Manager saves disabled skill names by session and for new sessions in `$DSH_HOME/dsh-skill-manager/preferences.sqlite`. The default location is `~/.dsh/dsh-skill-manager/preferences.sqlite`. Profiles that share a DSH home share these preferences. The plugin leaves skill files unchanged.

## Build and test

Use Node.js 22.19 or later and pnpm 10.33.3. The package uses TypeScript and Vite. Run these commands from the project directory.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm pack --pack-destination dist
```

To install your local build, run `dsh plugin --profile desktop add --offline "$PWD/dist/caelaxie-dsh-skill-manager-$(node -p 'require("./package.json").version').tgz"` from the project directory.

The pack command runs `pnpm build`, which checks types and builds the host and client bundles.

Run `pnpm test:host` with the DSH CLI and Google Chrome installed. The test rebuilds the package and installs it in a temporary DSH Web profile. It uses an offline model and a test skill. It checks the tab order, loaded history, Undo, settings, and session isolation.

## Remove the plugin

Quit DSH, run the command for your profile, and reopen DSH. Removal preserves saved preferences.

```sh
dsh plugin --profile desktop remove @caelaxie/dsh-skill-manager
```

## Releases

Use Conventional Commits on `main`. After CI passes, Release Please opens or updates a release pull request for changes such as `feat:` and `fix:`. Review the version and changelog before merging. The merge triggers CI again. GitHub Actions attaches the archive tested in DSH Web and its SHA-256 checksum to the GitHub release.

To enable npm publishing, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `@caelaxie/dsh-skill-manager`. Select `caelaxie/dsh-skill-manager` and `release.yml`, allow direct publishing, and leave the environment blank. Set the GitHub Actions repository variable `NPM_PUBLISH` to `true`. The publish job uses GitHub OIDC to publish the same archive with provenance.

If an upload fails, rerun the failed job. To retry an existing release, run **CI and release** from its version tag. The workflow verifies the commit, package name, version, and checksum. It refuses to replace an existing asset with different contents.

## License

[Apache License, Version 2.0](LICENSE)
