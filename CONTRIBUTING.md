# Contributing

Thanks for stopping by. I build this plugin to one rule: as native,
elegant and invisible as I can make it, and never in your way. If a
change keeps that true, I probably want it.

## Where things go

- **Questions, ideas, "wouldn't it be nice if…"** — open a thread in
  [Discussions](https://github.com/lambda23kimi/lambda23-notia/discussions).
  I read those, and it's the best place to check whether an idea fits
  before you spend an evening on it.
- **Something's broken** — file an issue with the bug report
  template. Your Obsidian version, the plugin version, your platform,
  and the steps that trigger it. A screenshot or a tiny test note
  that reproduces it helps more than anything else you could write.
- **Pure looks** — colours, spacing, typography, how a Bases table
  reads — that's the [Notia theme](https://github.com/lambda23kimi/lambda23-notia-theme).
  This repo is the hands (covers, icons, handles, menus); the theme
  is the paint. If you're not sure which side a problem sits on, ask
  in Discussions and I'll point you the right way.

## Setup

```bash
npm install
npm run dev     # esbuild watch
```

Symlink this folder into a test vault as
`.obsidian/plugins/lambda23-notia/`, enable the plugin, and your
builds reload as you save. Please use a throwaway vault, not the one
your notes live in.

## Before opening a pull request

- `npm run build` passes (type-check + production bundle)
- `npm run lint` reports 0 errors and 0 warnings — those are the
  official obsidianmd review rules, so CI will hold you to them
  anyway
- `npm test` passes
- **UI text goes through `src/i18n.ts`** and follows the Obsidian
  app language. English is the default and fallback, sentence case,
  and a new string needs all 10 languages — menus, notices, settings,
  command names and tooltips (aria-labels) included. If you're not
  confident in a translation, say so in the PR; a flagged guess is
  fine, a silent one isn't.
- **CSS classes keep the `notia-` prefix**, so we never collide with
  a theme or another plugin.
- **Native first.** Obsidian's own editor, menus and settings
  components before hand-rolled DOM. Popovers and focus should never
  block the thing underneath, and Esc should do what you'd expect.
- **Every switch cleans up after itself.** Turning a feature off in
  settings removes everything it added — DOM, classes, listeners.
  The default setup should already be the experience; options are
  for taste, not for fixing the defaults.
- **Mobile is not a cut-down desktop.** Same features, shaped for
  touch: 44px targets, nothing hidden behind hover alone, and a
  desktop change must not break the phone (or the other way round).
- **No new network calls or telemetry.** The plugin talks to nobody
  by default; the one opt-in exception is documented in the README's
  Privacy section. If your change needs the network, that's a
  Discussions thread first, not a surprise in a diff.
- `main.js` and `data.json` are build/runtime artifacts and are
  never committed.

Small, focused PRs are easiest for me to review and merge. For
anything that adds a feature or changes behaviour people rely on,
start in Discussions so we can agree on the shape of it first.

## License

This plugin is GPL-3.0, and contributions come in under the same
license. By opening a pull request you agree your change can be
distributed under GPL-3.0, same as the rest of the plugin.
