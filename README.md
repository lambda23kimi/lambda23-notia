# Lambda23 Notia

*Notia — pronounced NOH-tee-a, after the Greek nótia, the warm south wind: present, but never in your way. A tribute to Notion's visual language; not affiliated with Notion Labs, Inc.*

[English](README.md) · [简体中文](README.zh.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Español](README.es.md)

![Lambda23 Notia](screenshots/final-cover.png)

The companion plugin for the [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) ([GitHub](https://github.com/lambda23kimi/lambda23-notia-theme))
theme — and it works on its own under other themes too. I built it so a page
can have a cover and an icon, properties can be read at a glance, and
the interface bars can get out of the way until you reach for it. As native,
elegant and invisible as I could make it, and never in your way.

![Demo](screenshots/demo.gif)

## Two features I especially like

### ✨ Pick for me — let a model choose the page emoji

![Pick for me suggesting emoji candidates in the icon picker](screenshots/listing/listing-auto-emoji.png)

Choosing an icon is the kind of small decision I kept putting off, so I
taught the picker to ask a model. Open a page's icon, tap **✨ Pick for
me**, and it reads the note — how much is up to you — and offers a short
ranked list from a curated set of about 250 emoji. Tap one, hit Apply,
done. If more candidates came back, **Other options** pages through them
without a second request.

- **Off by default, bring your own endpoint**: you supply the address (System One, or any OpenAI-compatible chat endpoint — a local model server works too), the model name and your API key. Whatever your provider charges per call is between you and them; the plugin adds no account and no middleman.
- **Where the key lives**: on Obsidian 1.11.4 or newer, in Obsidian's Keychain; on older versions, in the plugin's data file instead, and the settings page tells you so.
- **Address format**: a remote endpoint has to be https — plain http only works for a local server (localhost / 127.0.0.1). For an OpenAI-compatible endpoint, give me a base URL ending in `/v1` (I append `/chat/completions`) or the full `…/chat/completions` address; a bare host gets `/v1/chat/completions` appended, so a provider whose path follows neither shape won't work.
- **Confirmed before anything is sent**: nothing goes out until you tap the button, and the first tap shows the scope and the destination address before anything leaves; change the scope or the URL and it asks again.
- **Three scopes**: title and properties; that plus the outline and first 800 characters (the default); or up to 8,000 characters of body. Properties that look sensitive (keys, tokens, passwords) are always left out.
- **Useful even if you never turn it on**: the picker is still the full system emoji set, with categories, search (English names, plus Chinese keywords for the common set) and a shuffle button.

### 🎨 Generate the cover you want

![The Custom cover generator with live preview, styles and palettes](screenshots/listing/listing-custom-cover.png)

I didn't want a folder of cover images to sync and go stale, so covers
can be generated instead. In the cover picker's **Custom** tab you get a
live preview and real controls: 12 styles (hills, waves, contour, arch,
night sky, dots, ridge, blobs, gradient, grid, bauhaus, flow), 12
palettes or your own three colours, a seed with a shuffle button,
density / undulation / scale / shift sliders, ratio and corner radius,
grain, vignette and sun-or-moon toggles, and an optional title and
subtitle with their own font, position, colour, size, spacing, backing
plate and shadow.

What gets saved is one line of frontmatter —
`cover: "notia-cover:style=hills;palette=warm;seed=…"` — and the plugin
re-renders it locally as SVG every time the page opens. No image file,
no network, works offline; the same seed always makes the same cover,
and it syncs like any other line of text. The honest boundary: only
this plugin knows how to draw that line, so without the plugin the
cover simply doesn't render — your note itself is untouched either way.


## What it does

- **Auto-hiding interface bars** — the left function area and bottom status bar slide away and
  return when your pointer touches the edge (or keyboard focus lands
  there). The tab bar stays put by default — your tabs are context —
  but it can auto-hide too if you switch it on. On first enable the
  hiding bars peek for a moment and a notice explains the gesture, so
  nothing just vanishes. Desktop only; each bar has its own switch.
- **Page cover and icon** — `cover:` / `icon:` frontmatter rendered
  above the title, with hover **Add icon / Add cover** when a page has
  none and **Change** on hover when it has. Reads Banners (`banner:`)
  and Pretty Properties keys too; writes only `cover`/`icon`. The
  picker offers the full system emoji set with categories, search
  and a shuffle button, 19 built-in gradient/pattern covers, images
  already in your vault, and a live preview. One limitation to know
  about: emoji search matches English names (the common set also has
  Chinese keywords) — I haven't localized the rest yet. Browsing by
  category and the shuffle button work the same everywhere. The
  **Custom** tab generates a cover from parameters instead of an
  image file — see the featured section above. Commands to set,
  remove, and pick a random cover. **Reposition** (hover the cover)
  enters a drag mode with Save / Cancel, like Notion — the cover
  never moves by accident; the position is stored as
  `coverPosition` percent in frontmatter (Banners' `banner_y`
  is read too). Page icons follow the page everywhere: file
  tree, bookmarks, tab bar, Bases lists, search and backlinks.
- **Relative date colours** — dates are coloured by distance:
  overdue deadlines red, today orange, tomorrow stands out, in properties and Bases. Its own switch.
- **Semantic property pills** — status and priority get Notion's
  colours (Done green, In progress blue…), other list values hash to a
  stable colour from the same palette. Properties, Bases table,
  kanban, gallery and group headings all agree, and colours refresh
  the moment a value changes. Tags, aliases, lists and links each
  have their own shape.
- **Block handles** — hover a block in Live Preview for the `+` /
  ⋮⋮ handle: add below (opens the slash menu), copy, duplicate, move
  up/down, turn into heading/to-do/quote/list, delete. Every edit is
  a normal editor transaction, so undo just works. On mobile the
  handle follows your caret with 44px touch targets.
- **Block slash menu** — `/` at the start of a line inserts blocks,
  with Chinese, Japanese and pinyin aliases (`/标题`, `/biaoti`,
  `/待办`, `/daiban`, `/見出し`). It stays out of mid-sentence text,
  code blocks, tables and IME composition. If the core Slash commands
  plugin is also on, a notice tells you to turn one of them off.
- **Sidebar touches** — folders and files reveal a `+` to create a
  page beside them (in the folder, for folders); page icons show in
  the tree with aligned labels. On mobile the `+` stays faintly
  visible instead of needing a hover.
- **Empty-page hint** — a quiet "Type / for commands" on empty pages
  (follows the slash-menu switch).

```yaml
---
cover: gradient-dawn
icon: 🚀
status: In progress
priority: High
---
```

Cover preset tokens (13 gradients like `gradient-dawn`, plus quiet
patterns like `pattern-dots`, `pattern-grid`, `pattern-hills`) are plain
frontmatter text; uninstall and they are harmless.

Everything above is on by default and zero-config (tab-bar auto-hide aside). One opt-in extra needs the Notia theme: page font (default / serif / mono). Every switch is in the
plugin settings, following your app language (10 languages), and
turning a switch off removes everything it added.

## Privacy

No telemetry, no vault index, no accounts. The plugin itself makes
no network requests — with one exception you control: if you set a
cover or icon to an `http(s)://` image URL, Obsidian loads that image
from that host when the page renders, like any remote image in a
note. Vault images and gradient covers never touch the network.

One more opt-in exception: ✨ Auto-pick emoji is off by default.
If you enable it and tap Auto-pick in the emoji picker, the plugin
sends the scope you chose in settings (title and properties, plus
outline and the first 800 characters by default, or up to 8000
characters) to the Base URL you configured — nowhere else — with
your API key — from Obsidian's Keychain on Obsidian 1.11.4 or
newer; on older versions the key is stored in the plugin's data file
and the settings page tells you so. A remote endpoint has to be
https; plain http only works for a local server (localhost /
127.0.0.1). Sensitive-looking properties (keys, tokens, passwords)
are always left out, and the first tap shows the scope that will be
sent and the destination address before anything leaves. The
**Test connection** button in settings sends a synthetic test title
and your key to the endpoint you configured — no note content.
Scans only touch what is on screen. On a 5,002-note vault the plugin added about +20 ms to opening a 4,200-line note and +4 ms to note switching vs the theme alone (1.5-CPU VM); opening a Bases view added about +38 ms vs the theme alone; typing and scrolling were unchanged within noise. (Measured on an earlier build of this theme+plugin pair; the current build has not been re-benchmarked yet.) Your Markdown stays
plain Markdown; uninstall and your notes are exactly as you left them.

## Install

Settings → Community plugins → Browse → search **Lambda23 Notia** → Install and enable. Obsidian 1.9+. For the full look,
pair it with the [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) theme (installed separately).

Questions or ideas: GitHub Discussions is open. GPL-3.0.
