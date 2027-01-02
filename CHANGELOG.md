# Changelog

## 0.8.0

Paired release: theme 0.8.0 + plugin 0.8.0 — update both together.

- **Recolour property pills**: right-click a property pill and pick
  a colour. The choice is remembered per property value, so every
  pill with that value follows; pick Default to go back to the
  automatic colour. Stored in the plugin settings only — your
  Markdown is never touched. Clear all custom colours in settings.
- **Menu design alignment**: the block menu and the new colour
  menu share one design — 12px corners, spacing groups instead of
  divider lines, red reserved for delete, full keyboard support.
- **Search**: the plugin description now says notion-like, so it
  shows up when you search "notion" in the community directory.

## 0.7.1

Paired release: theme 0.7.1 + plugin 0.7.1 — update both together.

- **Update buttons actually update**: "Update theme" / "Update
  plugin" in settings (and the version notice) now install the
  matching version directly through Obsidian's own installer,
  with a success/failure notice; on failure they open the
  relevant settings page instead of doing nothing.
- **Block menu placement**: the menu now anchors to the block
  handle like Notion — left of the grip, vertically centred on
  it, sliding to stay in the viewport — instead of opening in
  the centre of the screen.

## 0.7.0

Paired release: theme 0.7.0 + plugin 0.7.0 — update both together.

- **Block menu, rebuilt**: clicking the ⋮⋮ handle now opens a
  centred menu. Turn into covers text, headings 1–6, to-do,
  bulleted and numbered lists, quote, code, math, divider
  (inserted below the block, never replacing it) and callouts —
  all 13 official callout types in a submenu. The current type
  is checked, the way Notion does it.
- **Colour**: text and background colour in nine colours each,
  written into the Markdown as a span class and removed exactly
  when cleared. Tables, embeds, raw HTML and code blocks are
  left alone.
- **Add above/below, select whole block, copy content, copy
  block link, delete** — all in the same menu, all undoable.
- **Theme fixes**: readable line length is honoured again in
  reading view; bare URLs are full blue and links in done tasks
  are grey with a single strikethrough; cover offset recomputes
  when readable line length toggles.
- **Settings**: the theme version is rechecked on every settings
  open, and the install buttons work again.

## 0.6.0

Paired release: theme 0.6.0 + plugin 0.6.0. From this version the
theme and plugin share one version number — update both together.

- **Version check**: if the companion theme is older than the
  plugin, Notia says so once, with a button straight to the
  theme's community page. The settings page shows the same state
  at the top.
- **Dark pills, fixed**: a wikilink value inside a pill (say
  `type: [[Notes]]`) no longer renders as underlined link text on
  a muddy tint. Dark fills are solid and muted now, no ring, and
  the pill text keeps its colour — in properties and Bases alike.
  Theme and plugin both carry the fix, which is exactly why the
  versions are paired from here on.

## 0.5.0

- **Drag blocks by the handle**: on desktop, grab the ⋮⋮ handle and
  the whole block moves with you, with a drop indicator showing
  where it will land. A nested list carries its subtree, ordered
  lists renumber themselves, and Esc cancels mid-drag. On mobile,
  move up/down in the block menu does the carrying.
- **Cover picker, redone**: one side browses and searches the
  images already in your vault; the other auto-generates a cover —
  solid, gradient, 2–3 colour mixes and generated motifs, 35 styles
  across 12 palettes. The preview is the 5:1 banner exactly as it
  will sit on the page, and you can drag inside it to shift the
  artwork. Random comes in two flavours: draw from every type, or
  stay in the type you're looking at.
- **Block menu, completed**: copy is now two honest entries —
  **Copy content** and **Copy block link** — and move up/down move
  whole blocks reliably, list subtrees included.
- **Smart pick**: the emoji picker button has a clearer name. Same
  feature, same rules — off by default, your own endpoint, and
  nothing is sent until you tap it and confirm.
- **Theme fixes** (0.5.30): other plugins' toolbar buttons are no
  longer inflated by Notia's button styling (gogoga Mind Map is the
  one I caught), the right sidebar toggle blends into its header on
  frameless macOS, Bases cells no longer flash a hover overlay,
  gallery cards sit calmer, and dark-mode property pills are softer
  with a faint ring. The floating sidebar and ribbon got a polish
  pass too.

## 0.4.19

- **The pair is now obvious**: Lambda23 Notia is a plugin plus a
  companion theme. If the theme is not active, the plugin says so
  once — on first enable, and once after upgrading — with a
  button that opens the theme's install page. The settings tab
  carries the same offer as a banner at the top until the theme
  is active, and both READMEs lead with the pairing.
- Notice buttons are readable again on the always-dark notice
  background, and get a 44px touch target on mobile.

## 0.4.18

- **Floating ribbon and traffic lights fixed**: the first
  floating-ribbon icon is clickable again (the window drag strip
  was swallowing its clicks), the icon stack is centred and the
  card hugs its icons instead of stretching the full window
  height. The first sidebar tab no longer hides under the macOS
  traffic lights in windowed mode; in fullscreen, where the
  lights are gone, the tab strip moves back to the left edge.
- **Tabs scroll instead of squashing**: overflowing tabs keep a
  readable width and scroll horizontally (wheel included), and
  the active tab scrolls itself into view.
- **Breadcrumbs and Bases**: the Breadcrumbs view-controls row
  folds behind a ⋯ caret, multi-up trails stack one per line,
  and generated covers now render in Bases gallery cards.
  Search, backlink and outgoing-link rows get page icons in the
  same slot as the file tree, without inventing glyphs on
  section headings.
- **Block gutter**: the per-block `+` button is gone; the ⋮⋮
  handle stays.
- **Relative date colours removed**: colouring a date by its
  distance from today guessed too much — whether a date is a
  deadline, and whether the task is done, depends on your own
  property names. The setting and its strings are gone.
- Settings: page font moved into the Page group; wording fixes
  in Chinese and the auto-emoji copy.

## 0.4.17

- **Plugin ID renamed** to `lambda-notia` (community directory IDs
  cannot contain digits). Name, settings and data are unchanged;
  if you installed a pre-release build by hand, move its folder to
  `.obsidian/plugins/lambda-notia/`.

## 0.4.16

- **Ambient cover extension**: the cover no longer meets the
  page top in a visible line. Instead of a flat main-colour
  gradient painted above it, the cover image itself is blurred
  and mask-faded upward into the page ground (the way Apple
  Music extends artwork, and banner plugins fade the image
  rather than painting over the page), the cover's top edge
  feathers into that layer, and a whisper of grain dithers the
  rest. The top of the page returns to clean ground with only
  a colour shadow near the cover; Breadcrumbs' rows sit in it
  as one surface. Works for image, generated and gradient
  covers, light and dark; no cover, no change.

## 0.4.14

- **Block handles hug the block**: the + / grip handles now anchor
  to the block's visual start (bullet, checkbox, heading text)
  instead of the content column edge, so nested list items no
  longer leave the handles floating an indent or three away in a
  blank strip. The fold-chevron zone is reserved only on lines
  that actually fold; plain paragraphs get a tight 6px gap.

## 0.4.13

- **Cover main-colour tint**: the zone above the cover —
  properties, and other plugins' page-top rows such as
  Breadcrumbs' trail — now takes the cover's main colour as a
  soft gradient that melts into the cover, instead of sitting
  on plain page white cut off from it. Generated covers use
  their palette, gradient presets their stops, image covers a
  sampled dominant colour (vault files read locally; remote
  images only when the server allows CORS, otherwise the page
  top simply stays plain). The tint scrolls away with the
  content and mixes far less colour in dark mode, so text and
  controls stay readable. No cover, no tint.

## 0.4.12

- **Experience audit round (theme 0.5.23)**: the slash-conflict
  notice shows once, with a settings banner that turns either
  menu off in one click; removing/replacing a cover or icon,
  deleting or converting a block, and saving a cover position
  all offer Undo. The old cover-and-icon switch splits into
  separate Page cover / Page icon switches (existing settings
  migrate), and the file-tree new-page button and empty-page
  placeholder get their own working switches. Both settings
  surfaces (declarative and legacy) show the same items, and
  emoji auto-pick folds away while it is off.
- **Picker, one write model**: picking an emoji, gradient,
  vault image or auto-pick candidate only previews it — Apply
  is the single write everywhere. Vault images sort newest
  first with search and paging; internal preset/generated
  tokens no longer appear in the input; submitting disables
  the footer and failures stay in the picker with a message.
  Clicking the page icon or cover opens its picker, and the
  file menu gains Remove icon / Remove cover.
- **Cover and handles**: the cover's top edge blends upward
  into the page with a soft gradient; block handles get
  pointer/grab cursors and tooltips, move up/down grey out at
  the document edges, and stale-handle or clipboard failures
  say so instead of failing silently. Auto-hiding bars wake
  instantly at the very edge and cache layout rects instead
  of forcing reflow on every pointer move.
- **Motion system**: one curve, three durations (80/160/240ms)
  across plugin and theme, reduced-motion zeroes the
  variables in one place, appear/disappear fades with a small
  displacement, pressed scale is 0.97, pill colours
  cross-fade, and shadow transitions become opacity.

## 0.4.8

- **Add/change icon and cover from the ⋯ menu**: the view-header
  more-options menu (and the file-tree / tab-header context menus,
  which share the file-menu event) now carry Add icon / Add cover —
  Change icon / Change cover when already set — so mobile, where
  the hover add-bar never shows, has a first-class entry point.
  Markdown files only, and only while the page cover and icon
  setting is on. The change labels are now translated in all
  10 languages (ko/es/fr/de/pt/ru previously fell back to English).

## 0.4.6

- **Audit P1/P2 round + list guides back** (theme 0.5.17): empty
  values are truly empty everywhere — no "Empty" or M/D/YYYY
  scaffolding in the properties panel or Bases until the value is
  edited, and no grey placeholder block on empty cards/kanban
  (the empty rule now outranks the status/priority pill rules);
  the Bases empty group ("None") stays quiet grey instead of
  hashing green; cards group chevrons shrink to the pill's height
  (they centred 9px low, 7px on mobile) and stay faintly visible
  like the list's; multi-line text properties show in full on
  mobile (the app's 3-line clamp is lifted) and align their first
  line with the label on desktop; the reading-view page header
  stamps in the same frame the title lands instead of trailing
  the scan queue; fully-empty list rows keep their column tracks
  via inert placeholders (the app omits empty properties from the
  row); multi-select pills no longer widen on hover — the remove
  × overlays dissolving text, so neighbours never shift; narrow
  search sidebars ellipsise file titles on one line; deck files
  (pptx/key/…) wear monitor-play instead of the plain monitor
  glyph 'presentation' aliases to; nested-list indentation guides
  return in editor and reading view, light and dark.

## 0.4.5

- **Make-your-own cover generator**: the cover picker gains a
  **Make your own** tab beside Presets — live preview, shuffle,
  12 styles (hills, waves, contour, arch, night sky, dots, ridge,
  blobs, gradient, grid, bauhaus, flow), 12 palettes plus custom
  three colours, seed with dice, density/undulation/scale sliders,
  fine-tune (shift, ratio, corners, grain, vignette, sun/moon) and
  an optional title overlay (off by default). The cover is stored
  as one `notia-cover:…` parameter line in frontmatter and
  re-generated locally as SVG on every render — zero image files,
  zero network, same seed same cover. Parameter parsing is a
  strict whitelist (unknown keys/values rejected, numbers clamped,
  title text escaped). Cancel writes nothing; only Apply writes.
  Mobile: bottom sheet, 44px targets, 16px inputs. All copy in
  the 10 UI languages.

## 0.4.4

- **List group headings finish the rhythm** (theme 0.5.16): the
  app's 15.57px indentation-guide margin no longer shifts rows
  right of the group pill (chip and pill share a left edge, tags
  stop clipping off the pane); the collapse chevron's 42px box
  shrinks to 24px so the group row is truly 42px, and it stays
  faintly visible instead of hover-only; group pills colour on
  list-only scans (they stayed grey while the same value coloured
  in its rows); no blue focus ring around the whole list, and no
  stuck hover band on touch.

## 0.4.3

- **Bases list view, Notion rhythm** (theme 0.5.15): rows tighten
  from 44px to 40px with a hairline divider; the initial chip
  shrinks from a 28px grey tile to a quiet 24px slot with an inset
  ring; the 300px fixed tag track yields (208px, dissolving edge)
  so titles stop starving, dates right-align tabular, and empty
  status/tag values keep their column track instead of knocking
  the row out of alignment. Group headings fit the 42px group
  row exactly (pill centred, left edge aligned with the rows'
  chip, hover wash), and view tabs become Notion text tabs —
  muted inactive, dark active with a 2px underline — replacing
  the segmented control. Mobile rows grow to 48px touch height
  with narrower status/date tracks so titles keep half the phone
  width; light and dark share the same geometry.

## 0.4.2

- **Page header in reading view + no-inline-title states**
  (bugs 36/37): the cover/icon/add bar now renders in both the
  editor and reading containers and follows mode toggles; with
  the inline title off, actions no longer overflow onto the
  properties in any cover/icon combination, and hovering or
  tapping the properties reveals them when there is no title.
- **File-type icons everywhere**: .base, .canvas, PDF, image,
  audio, video, archive, JSON, spreadsheet and code files wear
  their own glyph — the same one in the file tree, bookmarks,
  tab bar and search/backlink rows. Plain pages keep file-text,
  page emoji/image icons still win.
- Theme 0.5.14: Bases group rows fit their fixed height (bug 35),
  empty Bases values show no placeholder block and pills centre
  on the row; alignment round — property icon/label/value,
  folder icons, search-field glyphs, pill remove × (desktop and
  mobile) share one centre line; list bullets are 6px and
  centred on the text in both modes; mobile reading view keeps
  the 20px page margin; mobile search fields are 40px/16px.

## 0.4.1

- **Icon / cover picker redesign** (unslop treat): one quiet
  popover surface — no bordered grid box, no two rows of category
  pills (single scrolling text-tab row), uniform 32px controls and
  40px emoji cells, auto-pick candidates share the grid cell,
  footer remove/cancel/apply grouped at the bottom (and no longer
  shoved off-screen on phones), current icon ringed in the grid,
  search empty state, vault-path live preview, no keyboard pop-up
  on mobile open. Copy rewritten in all 10 languages
  (✨ Pick for me / 帮我选, shorter category names, hints live in
  the input placeholder). No behaviour or data changes.
- Theme 0.5.13: picker buttons excluded from the generic button
  dress so the popover keeps its own quiet fills.

## 0.4.0

- **Cover reposition** (Notion model): hover an image cover and
  press Reposition to enter drag mode — vertical drag with a
  centred hint, Save position / Cancel, arrow keys nudge, Enter
  saves, Esc cancels. Outside the mode the cover is inert, so a
  casual drag cannot shift it. Position is stored as
  `coverPosition` (0–100 percent) in frontmatter; Banners'
  `banner_y` and Note Banners' `banner-pos` are read for
  compatibility, and removing the cover removes the position.
- **Relative date colours**: dates in properties and Bases
  (table, cards, kanban, list) are coloured by distance —
  overdue deadlines red, today orange, tomorrow yellow-brown;
  non-deadline dates stay neutral.
  Locale-rendered dates (12/29/2026) parse too. Own switch,
  on by default.
- **Page icons everywhere** (bug 34): bookmarks now map rows to
  the core plugin's items by position, so custom bookmark
  titles and duplicate basenames show the right page icon and
  follow live icon changes, like the tab bar and file tree.
  Same treatment for Bases list chips (page icon, initial only
  as fallback) and search / backlink / outgoing rows.

## 0.3.3

- A markdown page docked in the left or right sidebar now carries
  its page icon in the sidebar tab strip (bug 33). The tab-icon
  scan only stamped root markdown leaves and the file-properties
  panel, so a sidebar page kept the native file glyph whatever
  page was active in the root — the earlier "current tab type"
  explanation was wrong. Identity is now the view type, not the
  dock: every markdown leaf is stamped, other sidebar panels
  (backlinks, outline…) stay native. Verified cold: inactive
  deferred sidebar pages show their emoji before first activation.
- Settings copy: 界面 / 自动隐藏功能区 / 左侧功能区 /
  自动隐藏底部状态栏 (all 10 languages synced).
- The full-width page setting is removed — Obsidian's own
  readable-line-length setting already controls this. Theme
  0.5.12 drops the matching body class.

## 0.3.2

- File-properties tab icon survives switching to a Bases/Canvas
  tab (bug 30): the panel keeps showing the last markdown page,
  but the icon logic took the active .base file, failed the
  markdown check and wiped the icon back to the native glyph.
  Now: pinned panel → its own file; markdown page active → that
  page; otherwise → the file the panel is actually showing.
- Block handles no longer overlap the heading/list fold chevron
  (bug 28): the gutter reserves the fold-indicator zone left of
  the text column.
- Theme 0.5.11: folders show a folder glyph instead of a chevron
  — closed when collapsed, open when expanded (bug 29). Bases
  filter/sort/group/properties menus get one Notion-style row
  spec: equal 32px segments, readable property/operator labels
  (bug 31).

## 0.3.1

- File-properties tab icon actually follows the active page now (bug 25): a deferred panel carries a stale persisted file, which shadowed the active-page fallback. Pinned panels keep their own file.
- Plain pages keep one tab icon before and after clicking (bug 27): the same document glyph as the file list, even after the app redraws the tab slot on activation.
- Icon scans no longer stall when the window is hidden or occluded (requestAnimationFrame never fires there); a timer-based queue replaces it.
- Theme 0.5.10: dropdown chevrons render once, right-aligned, in both color schemes (bug 26) — the shared form rule no longer resets the app's chevron background layers.

## 0.3.0

- ✨ Auto-pick emoji (opt-in, off by default): the emoji picker gains an auto-pick button that asks your own model — System One fast-decision protocol or any OpenAI-compatible endpoint — and shows top candidates to tap. Configure Base URL and model in settings; the API key lives in Obsidian's Keychain (SecretStorage, 1.11.4+; older builds fall back to a plugin-data field with a warning). Send scope is configurable (title+properties / +outline+800 chars / up to 8000 chars), sensitive-looking properties are always excluded, first use discloses exactly what goes where, and nothing is sent until you tap

## 0.2.9

- File-properties tab now carries the page icon even before the panel is first activated (deferred leaves report a placeholder view type and may carry no file in their state; the panel follows the active page)

## 0.2.8

- Search-result collapse arrow no longer sits on the title
  (bug 22, theme 0.5.9): the app parks the arrow at the row's
  padding edge, exactly where the label starts; it now sits in
  the reserved slot. Same explicit-slot fix for backlink/outgoing
  rows, graph controls join the shared row spec, and the mobile
  row padding can no longer reclaim the search slot.
- The file-properties panel tab carries the page icon (bug 23):
  that panel is the page itself. Other sidebar panels stay
  native, and root tabs are now guarded by view type, so a
  backlink/outline panel dragged into the root area is not
  stamped either.
- Full emoji picker: the whole Unicode set (~3,800) with
  categories, search (English names + common Chinese aliases)
  and a shuffle button, replacing the 16-emoji grid.
- 19 built-in covers (13 soft gradients + 6 quiet patterns,
  all offline CSS) and a "Random page cover" command.
- Bookmark icons restore when the page icon is removed or the
  match stops being unique; settings warn when another
  Notion-style plugin is enabled (double-drawn covers/icons).

## 0.2.7

- Page icons stay in the root tab bar (bug 21): sidebar leaves
  (backlinks, outline, file properties…) also carry the active
  file, so the tab-icon scan stamped the page icon over the
  sidebar tab icons. The scan now touches root leaves only and
  restores any sidebar slot it previously stamped.
- Theme 0.5.7: the whole top bar is one geometry — sidebar tab
  strips and the root tab bar share height and tab-bar grey,
  sidebar tabs are square 32px buttons (the app's 20px inner
  strip left the active wash a 28x12px slice behind the icon),
  and the root tab strip no longer clips the first/last card
  edges (app inner-strip margin/overflow owned at higher
  specificity).

## 0.2.6

- Round-3 dual-review repair with theme 0.5.5. Tab page icons
  actually show now: Obsidian hides the icon slot on markdown tabs
  with a high-specificity rule that beat the plugin's, so the
  emoji sat in the DOM invisible; the plugin rule now outranks it.
  Image icons also survive the app re-rendering the slot (its own
  glyph no longer counts as "filled"), and tab-header mutations
  re-trigger the icon scan.
- Theme: window buttons sit transparent on any ground (the grey
  block over white pages / white block over modals is gone); tab
  cards get a stronger outline, clearer dark hierarchy, a hover
  state that stays below the active card, and 36px height; Bases
  tag cells dissolve over a wider fade, the table's horizontal
  scrollbar is a thin line, gallery/kanban titles keep their
  descenders, and the mobile table is a full-bleed sheet instead
  of a frame cut off mid-scroll.
- Side panes truly share one geometry (40px label column in file
  tree, search, bookmarks, outline, all properties, file
  properties, outgoing, backlinks and tags — measured, not
  eyeballed); the tag pane uses the same # language as tag pills;
  file extensions hug their file name; callouts carry per-type
  tints and icon colours; the floating ribbon's top icon centres
  on the sidebar tab row.

## 0.2.5

- Surface-complete polish round with theme 0.5.4 (bugs 15-20):
  every side pane (file tree, search, bookmarks, outline, all
  properties, file properties, outgoing, backlinks, tags) shares
  one 12px inset and 40px label gutter, so icons are never clipped
  at the pane edge and counts never hug the right edge; tabs are
  real layered cards (quiet inactive cards, lifted active card, no
  inset grey strips); the floating ribbon's top toggle is one
  square icon on the same ground as the rest; the floating status
  bar is an inset card; window buttons no longer wear a grey block
  over the white page.
- One page icon everywhere: file tree, bookmarks and the tab bar
  all show the page's emoji/image icon in the same 16px slot, with
  the same faint file glyph as fallback (restored deferred tabs
  included).
- Bases: table card scrolls sideways instead of slicing pills,
  list status pills get their padding back, gallery/kanban card
  titles keep their descenders; mobile property pills wrap.

## 0.2.4

- Launch-material pass with theme 0.5.3: fresh demo GIF and
  screenshots, README fact fixes (http(s) cover URLs, opt-in page
  font / full-width, honest performance notes), manifest
  description now starts with a verb.

## 0.2.3

- Dev-vault style sweep fixes, with theme 0.5.2: the page cover/icon
  header no longer ends up below the properties after toggling
  between reading and editing; the Add icon / Add cover reveal times
  out after a tap instead of staying on screen; mobile Bases card
  pills fit the fixed card height again instead of clipping; mobile
  note tables scroll sideways with readable columns, and Bases table
  columns start narrower on phones.

## 0.2.2

- The tab bar no longer auto-hides by default — tabs are context, so
  they stay put; the ribbon and status bar still slide away and
  return at the edge. Tab-bar auto-hide remains a settings switch.

## 0.2.1

- Review round fixes, with theme 0.5.1: Bases list rows breathe at
  44px with aligned title/status/date/tags columns, a 28px initial
  chip and uniform 24px status pills (including a grey
  "Not started"); tags take a stable pastel colour from their name
  everywhere — properties, Bases and page text agree.
- Filled number properties no longer show a ghost "Empty"; turning
  switches off or unloading removes every injected chip, pill and
  class, and recycled virtual rows drop stale colours.
- The file tree shares one gutter for folders and files; the
  auto-hidden ribbon floats inset with rounded corners and shadow;
  Bases table loses its vertical grid and blue focus frame, kanban
  columns are transparent and content-height with "+ New" following
  the last card; dark mode is neutral grey with translucent pills.

## 0.2.0

- Second aesthetic round, with theme 0.5.0: neutral-grey palette
  (the warm cast is gone), white-card tabs, a static always-visible
  "Add property" row, fit-content pastel pills everywhere, and a
  redesigned Bases list (icon chip with the title initial, semantic
  status/priority pills, quiet meta text).
- Bases view tabs are now a segmented control; auto-hidden ribbon
  reveals on the sidebar grey instead of a white slab; block handles
  are borderless ghost buttons; cover gradients are desaturated;
  empty-value placeholders no longer appear on filled number fields.

## 0.1.1

- Audit round 2: plugin buttons no longer render as white boxes under
  the Notia theme; Bases tabs never duplicate the native dropdown
  and have their own switch; turning any switch off removes everything
  it injected; pill colours refresh on value edit; covers no longer
  overflow horizontally; mobile cover height, add-bar, pill ×, 44px
  block handles and faint sidebar + fixed.
- First enable peeks the auto-hiding chrome and explains the edge
  gesture; a notice warns when core Slash commands is also on.
  Hover timing: 13px edge, 120ms intent delay, 600ms hide.
- Slash menu: line-start only (list/quote prefixes and Chinese
  sentence punctuation allowed), never in code/tables/inline code,
  pinyin aliases, per-item descriptions.
- Block handles: boundary-safe block ranges, move up/down, red
  Delete, + opens the slash menu, stale-text guard.
- Cover/icon: symmetric compatible keys, change/remove on hover,
  emoji grid, gradient cover tokens, vault image picker, URL preview.
- Settings converged (empty hint follows slash menu; sidebar + shares
  the cover/icon switch) with a theme status card.

## 0.1.0

- First release: auto-hiding chrome with hover/focus reveal, page
  cover and icon (Banners/Pretty Properties compatible keys), semantic
  property pills across properties and Bases, block handles, block
  slash menu with Chinese/Japanese aliases and IME guard, Bases view
  tabs, sidebar new-page button and page icons, empty-page hint.
- Settings follow the app language (10 languages), display() and
  declarative definitions.
