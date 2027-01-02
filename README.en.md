# Lambda23 Notia

*Notia — pronounced NOH-tee-a, after the Greek nótia, the warm south wind. A tribute to Notion's visual language; not affiliated with Notion Labs, Inc.*

[简体中文](README.md) · **English** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Español](README.es.md)

> **One of a pair.** This is the plugin half of Lambda23 Notia; the [companion theme](https://community.obsidian.md/themes/lambda23-notia) brings the page-like sidebar, tabs and Bases. Each half works on its own — install both for the full Notia.
>
> Theme and plugin share one version number — current pair: 0.7.1. Update both together.

![Notia: a Bases table restyled to read like a database page, with status, priority and tag pills](https://raw.githubusercontent.com/lambda23kimi/lambda23-notia-theme/main/screenshots/main.png)

The companion plugin for the [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) ([GitHub](https://github.com/lambda23kimi/lambda23-notia-theme))
theme, and it works on its own under other themes too. A page gets a cover
and an icon, properties read at a glance, and the interface bars get out
of the way until you reach for them. As native,
elegant and invisible as I could make it, and never in your way.

![Demo](screenshots/demo.gif)

## Highlights

### ✨ Let Jev pick your emoji

![Smart pick suggesting emoji candidates in the icon picker](screenshots/listing/listing-auto-emoji.png)

Choosing an icon is the kind of small decision I kept putting off, so Jev
picks instead. Jev is System One's fast decision model, and the plugin is
tuned for it by default. Open a page's icon, tap **Smart pick**, and
it reads the note (how much is up to you) and offers a short ranked list
from a curated set of about 250 emoji. Tap one, hit Apply, done. If more
candidates came back, **Other options** pages through them without a
second request. Other models work too; see the first bullet below.

- **Off by default, bring your own endpoint**: you supply the address (System One, or any OpenAI-compatible chat endpoint — a local model server works too), the model name and your API key. Whatever your provider charges per call is between you and them.
- **Where the key lives**: on Obsidian 1.11.4 or newer, in Obsidian's Keychain; on older versions, in the plugin's data file instead, and the settings page tells you so.
- **Address format**: a remote endpoint has to be https — plain http only works for a local server (localhost / 127.0.0.1). For an OpenAI-compatible endpoint, give me a base URL ending in `/v1` (I append `/chat/completions`) or the full `…/chat/completions` address; a bare host gets `/v1/chat/completions` appended, so a provider whose path follows neither shape won't work.
- **Confirmed before anything is sent**: nothing goes out until you tap the button, and the first tap shows the scope and the destination address before anything leaves; change the scope or the URL and it asks again.
- **Three scopes**: title and properties; that plus the outline and first 800 characters (the default); or up to 8,000 characters of body. Properties that look sensitive (keys, tokens, passwords) are always left out.
- **Useful even if you never turn it on**: the picker is still the full system emoji set, with categories, search (English names, plus Chinese keywords for the common set) and a shuffle button.

### 🎨 Generate the cover you want

![The cover picker: vault images and auto-generated covers](screenshots/listing/listing-custom-cover.png)

I didn't want a folder of cover images to sync and go stale, so covers
can be generated instead. The picker has two sides: **Vault images**
browses and searches the images already in your vault, and
**Auto-generate** makes one on the spot — solid, gradient, 2–3 colour
mixes and generated motifs, 35 styles across 12 palettes. The preview
is the 5:1 banner exactly as it will sit on the page, and you can drag
inside it to shift the artwork. Two flavours of random: **Random all**
draws from every type, **Same type** stays in the one you're looking at.

What gets saved is one line of frontmatter:
`cover: "notia-cover:style=hills;palette=warm"`. The plugin
re-renders it locally as SVG every time the page opens. No image file,
no network, works offline; the same line always makes the same cover,
and it syncs like any other line of text. One thing to know: only this
plugin knows how to draw that line, so without the plugin the cover
doesn't render. Your note itself is untouched either way.

## What it does

- **Page cover and icon** — `cover:` / `icon:` frontmatter rendered
  above the title, with hover **Add icon / Add cover** when a page has
  none and **Change** on hover when it has. Reads Banners (`banner:`)
  and Pretty Properties keys too; writes only `cover`/`icon`. The
  picker offers the full system emoji set with categories, search
  and a shuffle button; the cover picker browses the images already
  in your vault or auto-generates a cover, with a live preview. One limitation: emoji search matches English names (the common set also has
  Chinese keywords) — I haven't localized the rest yet. Browsing by
  category and the shuffle button work the same everywhere.
  Commands to set,
  remove, and pick a random cover. **Reposition** (hover the cover)
  enters a drag mode with Save / Cancel, like Notion — the cover
  never moves by accident; the position is stored as
  `coverPosition` percent in frontmatter (Banners' `banner_y`
  is read too). Page icons follow the page everywhere: file
  tree, bookmarks, tab bar, Bases lists, search and backlinks.
- **Semantic property pills** — status and priority get Notion's
  colours (Done green, In progress blue…), other list values hash to a
  stable colour from the same palette. Properties, Bases table,
  kanban, gallery and group headings all agree, and colours refresh
  the moment a value changes. Tags, aliases, lists and links each
  have their own shape.
- **Block handles** — hover a block in Live Preview for the ⋮⋮
  handle. Drag it and the whole block moves with you: a nested list
  carries its subtree, ordered lists renumber themselves, and Esc
  cancels mid-drag. Click instead for the menu — move up/down, copy content,
  copy block link, turn into text, headings (levels 1–6),
  to-do/bulleted/numbered lists, quote, code, math, divider or any
  of Obsidian's 13 callout types, colour the block's text or
  background, add a block above/below, select the whole block,
  delete.
  Every edit is a normal editor
  transaction, so undo just works. Dragging is desktop-only; on
  mobile the handle follows your caret with 44px touch targets and
  the menu's move up/down does the carrying.
- **Block slash menu** — `/` at the start of a line inserts blocks,
  with Chinese, Japanese and pinyin aliases (`/标题`, `/biaoti`,
  `/待办`, `/daiban`, `/見出し`). It stays out of mid-sentence text,
  code blocks, tables and IME composition. If the core Slash commands
  plugin is also on, a notice tells you to turn one of them off.
- **Sidebar touches** — folders and files reveal a `+` to create a
  page beside them (in the folder, for folders); page icons show in
  the tree with aligned labels. On mobile the `+` stays faintly
  visible instead of needing a hover.
- **Auto-hiding interface bars** — the left function area and bottom status bar slide away and
  return when your pointer touches the edge (or keyboard focus lands
  there). The tab bar stays put by default (your tabs are context),
  but it can auto-hide too if you switch it on. On first enable the
  hiding bars peek for a moment and a notice explains the gesture, so
  nothing just vanishes. Desktop only; each bar has its own switch. The floating sidebar and ribbon sit as one quiet card against the window edge, out of the way until you reach for them.

```yaml
---
cover: "notia-cover:style=hills;palette=warm"
icon: 🚀
status: In progress
priority: High
---
```

Everything above is on by default and zero-config (tab-bar auto-hide aside). One opt-in extra needs the Notia theme: page font (default / serif / mono). Every switch is in the
plugin settings, following your app language (10 languages), and
turning a switch off removes everything it added.

## Privacy

No telemetry, no vault index, no accounts. The plugin itself makes
no network requests — with one exception you control: if you set a
cover or icon to an `http(s)://` image URL, Obsidian loads that image
from that host when the page renders, like any remote image in a
note. Vault images and generated covers never touch the network.

The other exception is Smart pick, off by default; what it sends
and where is spelled out in the list above. The **Test connection**
button in settings sends a synthetic test title and your key to the
endpoint you configured, no note content.
Scans only touch what is on screen. On a 5,002-note vault the plugin added about +20 ms to opening a 4,200-line note and +4 ms to note switching vs the theme alone (1.5-CPU VM); opening a Bases view added about +38 ms vs the theme alone; typing and scrolling were unchanged within noise. (Measured on an earlier build of this theme+plugin pair; the current build has not been re-benchmarked yet.) Your Markdown stays
plain Markdown; only colouring a block writes a span class into the
note, clearing the colour in the menu restores the exact original
text, and without the plugin it reads as ordinary text.

## Install

Settings → Community plugins → Browse → search **Lambda23 Notia** → Install and enable. Obsidian 1.9+. For the full look,
pair it with the [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) theme (installed separately).

Questions or ideas are welcome in [GitHub Discussions](https://github.com/lambda23kimi/lambda23-notia/discussions).
