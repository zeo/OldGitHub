# OldGitHub

The 2012-2013 GitHub layout, rebuilt as a Chromium and Firefox extension.

<p align="center">
  <img src=".github/screenshot-dark.jpg" width="49%" alt="OldGitHub - dark theme" />
  <img src=".github/screenshot-light.jpg" width="49%" alt="OldGitHub - light theme" />
</p>

It restyles `github.com`, and the header on `gist.github.com`, in light and dark. It uses your existing GitHub session, with no OAuth and no server of its own. If you hit the `api.github.com` limits, you can add a read-only personal access token in the extension's options.

## Install

### Chrome and Chromium

[Install OldGitHub from the Chrome Web Store](https://chromewebstore.google.com/detail/oldgithub/fngbdioldibhjiefnjlilndhmgpanhck), or build it locally (requires Node `>=22.12.0`):

```sh
npm install && npm run build
```

Load `dist/` in Chrome via `chrome://extensions` -> "Load unpacked".

### Firefox (desktop, version 140 or newer)

1. Download the `-firefox.xpi` file from the [GitHub release](https://github.com/zeo/OldGitHub/releases/tag/v1.2.0). Save it as a file; don’t try to install it by opening the download.
2. In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select the downloaded `.xpi`.
3. Open or refresh GitHub while signed in. Pin OldGitHub from the Extensions menu if you want its toolbar toggle. Settings are available from the add-on’s menu.

The GitHub download is unsigned. Firefox removes it on restart; repeat step 2 after reopening Firefox. Signed-out pages remain native. No browser settings need to change.

## Pages covered

Dashboard, profile, repos (home/tree/blob/commits/issues/PRs/wiki/releases/actions/projects/security/insights/settings), notifications, search, explore, trending, topics, collections, sponsors browse, user and repo settings, hovercards.

When you are signed out, OldGitHub does nothing and GitHub looks normal. When you are signed in, pages that are React-only forms (`/new`, `/import`, create-issue / create-discussion / create-release / fork dialog) and embedded apps (Codespaces, Copilot) get the 2013 header with GitHub's own page below it, so forms still submit.

## Develop

```sh
npm run dev          # vite watch into dist/ plus the reload server on localhost:7878
npm run typecheck    # tsc --noEmit
npm run lint         # oxlint src scripts
npm test             # run isolated test suites via node --test
npm run pack         # check, build, and package the Chromium ZIP
npm run pack:firefox # check, build, and package the unsigned Firefox XPI
```

The dev build adds `http://localhost:7878/*` plus a background poller that reloads the extension on rebuild. `npm run build` strips both.

## License

MIT. See the [privacy policy](PRIVACY.md) for the data OldGitHub handles inside the browser.
