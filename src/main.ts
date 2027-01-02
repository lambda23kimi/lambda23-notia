import * as obsidianModule from 'obsidian';
import {
	App, EditorSuggest, getLanguage, MarkdownView, Modal, Notice,
	Platform, Plugin, PluginSettingTab, requestUrl,
	Setting, setIcon, TFile,
} from 'obsidian';
import type {
	Editor, EditorPosition, EditorSuggestContext, EditorSuggestTriggerInfo,
	SettingDefinition, SettingDefinitionItem, WorkspaceLeaf,
} from 'obsidian';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import {
	resolveLanguage, translate,
} from './i18n';
import type { SupportedLanguage, TranslationKey } from './i18n';
import {
	applyBlockColor, blockColorable, blockColorOf, BLOCK_COLORS,
	blockIdOnOwnLine, blockRange, buildDragBlocks, CALLOUT_TYPES,
	blockKindOf, calloutTypeOf, convertBlockLines, convertToCallout,
	COVER_GRADIENTS, COVER_KEYS,
	dragBlockAt, ICON_KEYS, insertBlankBlock, insertDividerBelow,
	isInFencedBlock, isSelectKey, isSystemKey, minimalTextEdit, moveBlockStep,
	parseCoverValue,
	stripBlockId,
	parseIconValue, pickField, pillColorForValue, pillColorKey,
	resolvePillColor, sanitizePillColors,
	PILL_COLORS, slashTrigger, tagColorForName,
	isEmptyPropertyValue, COVER_POSITION_KEYS, parseCoverPosition,
	coverPositionAfterDrag,
	fileTypeIconName, headingAnchorText, compareVersions,
} from './logic';
import type {
	BlockColor, BlockKind, CalloutType, ColorDimension, PillColor,
} from './logic';
import { EMOJI_GROUPS } from './emoji-data';
import { BlockDragController, blockDragDecorations } from './block-drag';
import {
	COVER_GRADIENT_STYLES, COVER_MIX_STYLES, COVER_NEW_GENERATED_STYLES,
	COVER_PALETTES, COVER_SOLID_STYLES, DEFAULT_COVER_PARAMS,
	LEGACY_COVER_STYLES, coverStyleFamily, coverStyleHasOrb,
	coverSvgDataUri, coverSwatchDataUri, serializeGeneratedCover,
} from './cover-gen';
import type {
	CoverGenParams, CoverPalette, CoverStyle, CoverStyleFamily,
} from './cover-gen';
import {
	COVER_SOLID_COLORS, coverMixColors, coverPaletteRamp,
} from './cover-extra';
import {
	buildNoteState, buildOpenAiBody, buildSystemOneBody,
	classifyHttpStatus, endpointFor, parseOpenAiResponse,
	parseSystemOneResponse,
} from './auto-emoji';
import type {
	AutoEmojiProtocol, AutoEmojiScope, EmojiPick,
} from './auto-emoji';

type PageFont = 'default' | 'serif' | 'mono';

const CALLOUT_LABEL_KEYS: Record<CalloutType, TranslationKey> = {
	note: 'calloutNote', abstract: 'calloutAbstract', info: 'calloutInfo',
	todo: 'calloutTodo', tip: 'calloutTip', success: 'calloutSuccess',
	question: 'calloutQuestion', warning: 'calloutWarning',
	failure: 'calloutFailure', danger: 'calloutDanger', bug: 'calloutBug',
	example: 'calloutExample', quote: 'calloutQuote',
};

const COLOR_LABEL_KEYS: Record<BlockColor, TranslationKey> = {
	gray: 'colorGray', brown: 'colorBrown', orange: 'colorOrange',
	yellow: 'colorYellow', green: 'colorGreen', blue: 'colorBlue',
	purple: 'colorPurple', pink: 'colorPink', red: 'colorRed',
};

interface BlockSnapshot {
	text: string;
	from: number;
	to: number;
	/** Zero-based inclusive document line indexes. */
	startLine: number;
	endLine: number;
}

interface NotiaSettings {
	autoHideRibbon: boolean;
	autoHideTabbar: boolean;
	autoHideStatusBar: boolean;
	pageFont: PageFont;
	propertyPills: boolean;
	/** User-chosen pill colours: pillColorKey -> colour. */
	pillColors: Record<string, PillColor>;
	pageCover: boolean;
	pageIcon: boolean;
	blockHandles: boolean;
	slashMenu: boolean;
	sidebarNewPage: boolean;
	emptyPlaceholder: boolean;
	/** Auto-pick emoji (opt-in, off by default). */
	autoEmojiEnabled: boolean;
	autoEmojiProtocol: AutoEmojiProtocol;
	autoEmojiBaseUrl: string;
	autoEmojiModel: string;
	/** Keychain secret name only; the key itself never lands here. */
	autoEmojiSecretId: string;
	/** Legacy fallback for Obsidian without SecretStorage. */
	autoEmojiApiKey: string;
	autoEmojiScope: AutoEmojiScope;
	/** Internal: scope|baseUrl the send disclosure was confirmed for. */
	autoEmojiConsentedFor: string;
	/** Internal: first-run chrome peek + notice already shown. */
	seenChromeHint: boolean;
	/** Internal: slash-conflict notice already shown once. */
	seenSlashConflict: boolean;
	/** Internal: companion-theme hint already shown once. */
	seenThemeHint: boolean;
	/** Internal: plugin version the theme-outdated notice was
	 * last shown for (once per plugin version, never nagged). */
	themeNoticeFor: string;
}

const DEFAULT_SETTINGS: NotiaSettings = {
	autoHideRibbon: true,
	autoHideTabbar: false,
	autoHideStatusBar: true,
	pageFont: 'default',
	propertyPills: true,
	pillColors: {},
	pageCover: true,
	pageIcon: true,
	blockHandles: true,
	slashMenu: true,
	sidebarNewPage: true,
	emptyPlaceholder: true,
	autoEmojiEnabled: false,
	autoEmojiProtocol: 'systemone',
	autoEmojiBaseUrl: '',
	autoEmojiModel: '',
	autoEmojiSecretId: '',
	autoEmojiApiKey: '',
	autoEmojiScope: 'standard',
	autoEmojiConsentedFor: '',
	seenChromeHint: false,
	seenSlashConflict: false,
	seenThemeHint: false,
	themeNoticeFor: '',
};

type ChromeBar = 'ribbon' | 'tabbar' | 'status-bar';

/** Partial scans: a Bases list scroll must not rescan the sidebar. */
type ScanKind = 'all' | 'pills' | 'list' | 'sidebar' | 'tags' | 'bc'
	| 'headers';

/** Minimal shape of the undocumented metadata type manager. */
interface MetadataTypeManagerLike {
	getTypeInfo?: (key: string) => { expected?: { type?: string } } | undefined;
	getAssignedWidget?: (key: string) => string | null;
}

export default class NotiaPlugin extends Plugin {
	settings: NotiaSettings = { ...DEFAULT_SETTINGS };
	lang: SupportedLanguage = 'en';
	private observer: MutationObserver | null = null;
	private scanTimer: number | null = null;
	private scanKinds = new Set<ScanKind>();
	private scanFollowUp: number | null = null;
	private hideTimers: Partial<Record<ChromeBar, number>> = {};
	private pinnedByFocus = new Set<ChromeBar>();
	private gutterEl: HTMLElement | null = null;
	private blockMenuEl: HTMLElement | null = null;
	private blockMenuCleanup: (() => void) | null = null;
	private gutterView: EditorView | null = null;
	private gutterLine = -1;
	private gutterText = '';
	private blockDrag: BlockDragController | null = null;
	private revealTimers: Partial<Record<ChromeBar, number>> = {};
	private coverObserver: ResizeObserver | null = null;
	private coverObserved = new WeakSet<HTMLElement>();
	/** Cover header parent (sizer / cm-content) -> its pane, so a
	 * parent resize can recompute the cover offset for that pane. */
	private coverParentPane = new WeakMap<HTMLElement, HTMLElement>();
	/** Last seen width per observed element: height-only changes
	 * (typing, scrolling content growth) never move the cover. */
	private coverWidths = new WeakMap<HTMLElement, number>();
	private rectCache = new WeakMap<Element, { rect: DOMRect; at: number }>();
	private basenameCache: Map<string, TFile[]> | null = null;
	private themeHintTimer: number | null = null;
	/** Cached companion-theme version, read once at load. */
	themeVersion: string | null = null;
	settingTab: NotiaSettingTab | null = null;

	t(key: TranslationKey, params?: Record<string, string>): string {
		return translate(this.lang, key, params);
	}

	async onload(): Promise<void> {
		await this.loadSettings();
		this.lang = resolveLanguage(getLanguage());
		this.settingTab = new NotiaSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		this.registerCommands();
		this.registerFileMenu();
		this.applyBodyClasses();
		this.registerChromeHover();
		this.registerDomObserver();
		this.registerEditorSuggest(new BlockSlashSuggest(this.app, this));
		this.blockDrag = new BlockDragController({
			indentUnit: () => this.indentUnitChars(),
			onStale: () => new Notice(this.t('blockChanged')),
			onDrop: () => this.hideGutter(),
		});
		this.registerEditorExtension([
			...blockDragDecorations,
			this.blockGutterExtension(),
			this.emptyPlaceholderExtension(),
		]);
		const refresh = () => {
			this.refreshPageHeaders();
			// Tab/bookmark/file-tree page icons follow the layout.
			this.queueScan('sidebar');
			this.queueScan('bc');
		};
		this.registerEvent(this.app.workspace.on('layout-change', refresh));
		this.registerEvent(this.app.workspace.on('active-leaf-change', refresh));
		// The tab strip scrolls when tabs overflow; when the active tab
		// was created off-screen (or a new tab lands at the far end),
		// the app does not bring it into view by itself.
		const revealTab = () => window.setTimeout(() => this.revealActiveTab(), 0);
		this.registerEvent(this.app.workspace.on('layout-change', revealTab));
		this.registerEvent(this.app.workspace.on('active-leaf-change', revealTab));
		this.registerEvent(this.app.workspace.on('active-leaf-change',
			() => this.closeBlockMenu()));
		this.registerEvent(this.app.workspace.on('file-open', () => {
			this.closeBlockMenu();
			refresh();
			this.queueScan('pills');
			this.closeBreadcrumbTools();
		}));
		this.registerEvent(this.app.workspace.on('resize', refresh));
		this.registerDomEvent(window, 'resize', refresh);
		// Tab strip: a plain mouse wheel scrolls the overflowing row
		// left/right (horizontal trackpad gestures keep their native path).
		this.registerDomEvent(document, 'wheel', (evt: WheelEvent) => {
			if (evt.defaultPrevented || evt.ctrlKey) return;
			const target = evt.target as Element | null;
			const strip = target?.closest?.(
				'.mod-root .workspace-tab-header-container-inner',
			) as HTMLElement | null;
			if (!strip || strip.scrollWidth <= strip.clientWidth + 1) return;
			if (Math.abs(evt.deltaY) <= Math.abs(evt.deltaX)) return;
			evt.preventDefault();
			strip.scrollLeft += evt.deltaY;
		}, { passive: false });
		// Breadcrumbs controls are folded behind a ⋯ beside the trail;
		// a click outside the block (or Esc) folds them away again.
		this.registerDomEvent(document, 'pointerdown', (evt) => {
			const target = evt.target as Element | null;
			if (target?.closest?.('.BC-page-views.notia-bc-open, .notia-bc-tools-toggle')) return;
			this.closeBreadcrumbTools();
		});
		this.registerDomEvent(document, 'keydown', (evt) => {
			if (evt.key === 'Escape') this.closeBreadcrumbTools();
		});
		// Right-click a property pill to recolour it (Notion-style);
		// left-click editing stays fully native. Intercept in the
		// capture phase at window level so Obsidian's own pill
		// context menu (edit / copy / remove) does not open on top;
		// Shift+right-click (and the menu's More row) bring it back.
		this.registerDomEvent(window, 'contextmenu', (evt) => {
			if (!this.settings.propertyPills || evt.shiftKey) return;
			const target = evt.target as Element | null;
			const pill = target?.closest?.(
				'[data-notia-pill-property]',
			) as HTMLElement | null;
			if (!pill?.dataset.notiaPillProperty
				|| !pill.dataset.notiaPillValue) return;
			evt.preventDefault();
			evt.stopImmediatePropagation();
			this.openPillColorMenu(
				pill, pill.dataset.notiaPillProperty,
				pill.dataset.notiaPillValue, evt.clientX, evt.clientY,
			);
		}, { capture: true });
		this.registerEvent(this.app.metadataCache.on('changed', () => {
			refresh();
			this.queueScan('pills');
			this.queueScan('sidebar');
		}));
		this.registerEvent(this.app.metadataCache.on('resolved', refresh));
		const dropBasenames = () => { this.basenameCache = null; };
		this.registerEvent(this.app.vault.on('create', dropBasenames));
		this.registerEvent(this.app.vault.on('delete', dropBasenames));
		this.registerEvent(this.app.vault.on('rename', dropBasenames));
		this.app.workspace.onLayoutReady(() => {
			this.applyBodyClasses();
			this.scanDocument();
			this.refreshPageHeaders();
			window.setTimeout(() => this.refreshPageHeaders(), 400);
			// Restored tab headers populate after layout-ready;
			// sweep again so their page icons land too.
			window.setTimeout(() => this.scanDocument(), 600);
			window.setTimeout(() => this.scanDocument(), 1800);
			window.setTimeout(() => this.revealActiveTab(), 700);
			this.firstRunGuidance();
		});
	}

	/**
	 * First enable: peek the auto-hiding bars for 1.5s so they do not
	 * simply vanish, explain the edge gesture once, and warn if the
	 * core Slash commands plugin would double up with our menu.
	 */
	/** Core Slash commands plugin state, if reachable. */
	coreSlashEnabled(): boolean {
		const core = (this.app as unknown as {
			internalPlugins?: { plugins?: Record<string, { enabled?: boolean }> };
		}).internalPlugins?.plugins?.['slash-command'];
		return !!core?.enabled;
	}

	slashConflict(): boolean {
		return this.settings.slashMenu && this.coreSlashEnabled();
	}

	/** One-click fix from the settings banner: turn the core plugin
	 * off (defensive internal API), or Notia's own menu. */
	async resolveSlashConflict(side: 'core' | 'notia'): Promise<boolean> {
		if (side === 'notia') {
			this.settings.slashMenu = false;
			await this.applySettings();
			return true;
		}
		const internal = (this.app as unknown as {
			internalPlugins?: {
				plugins?: Record<string, {
					enabled?: boolean;
					disable?: () => Promise<void> | void;
				}>;
				disablePlugin?: (id: string) => Promise<void> | void;
			};
		}).internalPlugins;
		try {
			const core = internal?.plugins?.['slash-command'];
			if (core?.disable) await core.disable();
			else if (internal?.disablePlugin) {
				await internal.disablePlugin('slash-command');
			} else return false;
		} catch {
			return false;
		}
		return !this.coreSlashEnabled();
	}

	/** Notice with an Undo button for irreversible actions. */
	undoNotice(message: string, undo: () => void | Promise<void>): void {
		const fragment = createFragment();
		fragment.createSpan({ text: message });
		const btn = fragment.createEl('button', {
			cls: 'notia-undo-btn', text: this.t('undo'),
			attr: { type: 'button' },
		});
		const notice = new Notice(fragment, 8000);
		btn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			btn.disabled = true;
			void Promise.resolve(undo())
				.then(() => notice.hide())
				.catch(() => {
					btn.disabled = false;
					new Notice(this.t('saveFailed'));
				});
		});
	}

	/** Is the companion Lambda23 Notia theme the active theme? */
	notiaThemeActive(): boolean {
		const customCss = (this.app as unknown as {
			customCss?: { theme?: string };
		}).customCss;
		return customCss?.theme === 'Lambda23 Notia'
			|| customCss?.theme === 'lambda23-notia';
	}

	/** Install/update the companion theme to this plugin's
	 * version through Obsidian's own theme installer
	 * (customCss.installTheme, the same call the theme browser
	 * makes). A synthetic obsidian://show-theme anchor click
	 * silently does nothing inside the app, and the old
	 * fallback skipped itself whenever Settings was already
	 * open — exactly where this button lives. If the internal
	 * call is unavailable or fails, land on Settings →
	 * Appearance, one click from Manage themes. */
	openThemeInstall(): void {
		const customCss = (this.app as unknown as {
			customCss?: {
				installTheme?: (
					info: { name: string; repo: string },
					version: string) => Promise<void>;
				setTheme?: (name: string) => void;
			};
		}).customCss;
		if (!customCss?.installTheme) {
			new Notice(this.t('themeUpdateFailed'));
			this.openSettingsTab('appearance');
			return;
		}
		const wasActive = this.notiaThemeActive();
		void customCss.installTheme(
			{ name: 'Lambda23 Notia',
				repo: 'lambda23kimi/lambda23-notia-theme' },
			this.manifest.version,
		).then(async () => {
			// Fresh install: switch to it so "Get theme" ends
			// with the theme on. Update: it reloads in place.
			if (!wasActive) customCss.setTheme?.('Lambda23 Notia');
			await this.readThemeVersion();
			// Repaint the settings banner so it stops saying
			// the versions mismatch once they match.
			this.settingTab?.refreshThemeBanner();
			// installTheme resolves even when the download
			// failed inside Obsidian, so trust the manifest
			// on disk, not the promise.
			if (this.themeVersion === this.manifest.version) {
				new Notice(this.t(
					wasActive ? 'themeUpdated' : 'themeInstalled',
					{ version: this.manifest.version }));
			} else {
				new Notice(this.t('themeUpdateFailed'));
				this.openSettingsTab('appearance');
			}
		}).catch(() => {
			new Notice(this.t('themeUpdateFailed'));
			this.openSettingsTab('appearance');
		});
	}

	/** Update this plugin to the theme's version through
	 * Obsidian's own plugin installer; same reasoning and
	 * fallback as openThemeInstall. */
	openPluginInstall(): void {
		const target = this.themeVersion;
		const plugins = (this.app as unknown as {
			plugins?: {
				installPlugin?: (
					repo: string, version: string,
					manifest: { id: string; name: string },
				) => Promise<boolean>;
			};
		}).plugins;
		if (!target || !plugins?.installPlugin) {
			new Notice(this.t('pluginUpdateFailed'));
			this.openSettingsTab('community-plugins');
			return;
		}
		void plugins.installPlugin(
			'lambda23kimi/lambda23-notia', target,
			{ id: this.manifest.id, name: this.manifest.name },
		).then((ok) => {
			if (ok) {
				new Notice(this.t('pluginUpdated',
					{ version: target }));
			} else {
				new Notice(this.t('pluginUpdateFailed'));
				this.openSettingsTab('community-plugins');
			}
		}).catch(() => {
			new Notice(this.t('pluginUpdateFailed'));
			this.openSettingsTab('community-plugins');
		});
	}

	private openSettingsTab(tabId: string): void {
		const setting = (this.app as unknown as {
			setting?: {
				open: () => void;
				openTabById: (id: string) => void;
			};
		}).setting;
		setting?.open();
		setting?.openTabById(tabId);
	}

	/** Companion theme version from its manifest, or null when
	 * the theme is not installed / unreadable. Theme and plugin
	 * share one version number, so anything older than the
	 * plugin is a mismatch worth one notice. */
	async readThemeVersion(): Promise<string | null> {
		const adapter = this.app.vault.adapter;
		const configDir = this.app.vault.configDir;
		for (const folder of ['Lambda23 Notia', 'lambda23-notia']) {
			try {
				const raw = await adapter.read(
					`${configDir}/themes/${folder}/manifest.json`);
				const manifest = JSON.parse(raw) as { version?: string };
				if (manifest.version) {
					this.themeVersion = manifest.version;
					return manifest.version;
				}
			} catch {
				// Not installed under this folder name; try next.
			}
		}
		// Unreadable now means unknown: drop any cached version
		// so a deleted manifest stops nagging with the old value.
		this.themeVersion = null;
		return null;
	}

	/** True when the active companion theme is older than this
	 * plugin. Unknown version (unreadable manifest) never nags. */
	themeOutdated(): boolean {
		return this.themeMismatch() === 'theme-old';
	}

	/** Pairing state. Theme and plugin share one version number,
	 * so any difference is a mismatch, in either direction. */
	themeMismatch(): 'missing' | 'theme-old' | 'plugin-old'
		| 'ok' | 'unknown' {
		if (!this.notiaThemeActive()) return 'missing';
		if (this.themeVersion === null) return 'unknown';
		const cmp = compareVersions(
			this.themeVersion, this.manifest.version);
		if (cmp < 0) return 'theme-old';
		if (cmp > 0) return 'plugin-old';
		return 'ok';
	}

	/** Re-read the theme version from disk. Returns true when
	 * the pairing state changed, so callers can re-render.
	 * Called on every settings open: the load-time cache goes
	 * stale the moment the user updates one side. */
	async refreshThemeVersion(): Promise<boolean> {
		const before = this.themeMismatch();
		await this.readThemeVersion();
		return this.themeMismatch() !== before;
	}

	/** One notice per plugin version when the theme lags behind,
	 * with a button straight to the theme's community page. */
	private async themeVersionHint(delayMs: number): Promise<void> {
		if (this.settings.themeNoticeFor === this.manifest.version) return;
		await this.readThemeVersion();
		if (!this.themeOutdated()) return;
		const show = () => {
			this.settings.themeNoticeFor = this.manifest.version;
			void this.saveSettings();
			const fragment = createFragment();
			fragment.createSpan({
				text: this.t('themeOutdated', {
					theme: this.themeVersion ?? '',
					plugin: this.manifest.version,
				}),
			});
			const btn = fragment.createEl('button', {
				cls: 'notia-undo-btn', text: this.t('updateTheme'),
				attr: { type: 'button' },
			});
			const notice = new Notice(fragment, 10000);
			btn.addEventListener('click', (evt) => {
				evt.stopPropagation();
				this.openThemeInstall();
				notice.hide();
			});
		};
		if (delayMs > 0) window.setTimeout(show, delayMs);
		else show();
	}

	/** One-time companion prompt: plugin installed, theme not
	 * active. Shown once ever, never nagged again; the settings
	 * banner carries the same offer permanently. */
	private themePairHint(delayMs: number): void {
		if (this.settings.seenThemeHint) return;
		if (this.notiaThemeActive()) {
			// Pair already complete: never prompt, even if the
			// user switches theme away later.
			this.settings.seenThemeHint = true;
			void this.saveSettings();
			return;
		}
		const show = () => {
			this.themeHintTimer = null;
			// Mark seen only when the notice actually shows, so
			// quitting during the delay does not lose the prompt.
			this.settings.seenThemeHint = true;
			void this.saveSettings();
			const fragment = createFragment();
			fragment.createSpan({ text: this.t('themeHint') });
			const btn = fragment.createEl('button', {
				cls: 'notia-undo-btn', text: this.t('getTheme'),
				attr: { type: 'button' },
			});
			const notice = new Notice(fragment, 10000);
			btn.addEventListener('click', (evt) => {
				evt.stopPropagation();
				this.openThemeInstall();
				notice.hide();
			});
		};
		if (delayMs > 0) this.themeHintTimer = window.setTimeout(show, delayMs);
		else show();
	}

	private firstRunGuidance(): void {
		// Slash conflict: warn once ever; afterwards the settings
		// banner carries the one-click fix, no startup nagging.
		const slashNoticeComing = this.slashConflict()
			&& !this.settings.seenSlashConflict;
		if (slashNoticeComing) {
			this.settings.seenSlashConflict = true;
			void this.saveSettings();
			new Notice(this.t('slashConflict'), 8000);
		}
		// Companion hint waits out any first-run notice (slash
		// conflict and/or chrome) so notices never stack.
		const chromeNoticeComing = !this.settings.seenChromeHint
			&& !Platform.isMobile;
		this.themePairHint(slashNoticeComing || chromeNoticeComing ? 8500 : 0);
		void this.themeVersionHint(
			slashNoticeComing || chromeNoticeComing ? 8500 : 0);
		if (this.settings.seenChromeHint || Platform.isMobile) return;
		this.settings.seenChromeHint = true;
		void this.saveSettings();
		const bars = (['ribbon', 'tabbar', 'status-bar'] as ChromeBar[])
			.filter((bar) => this.barEnabled(bar));
		if (!bars.length) return;
		for (const bar of bars) this.reveal(bar);
		new Notice(this.t('firstRunChrome'), 8000);
		window.setTimeout(() => {
			for (const bar of bars) this.scheduleHide(bar);
		}, 1500);
	}

	onunload(): void {
		if (this.themeHintTimer) window.clearTimeout(this.themeHintTimer);
		this.themeHintTimer = null;
		this.observer?.disconnect();
		this.observer = null;
		if (this.scanTimer) window.clearTimeout(this.scanTimer);
		this.scanTimer = null;
		if (this.scanFollowUp) window.clearTimeout(this.scanFollowUp);
		this.scanFollowUp = null;
		for (const timer of Object.values(this.hideTimers)) {
			if (timer) window.clearTimeout(timer);
		}
		for (const timer of Object.values(this.revealTimers)) {
			if (timer) window.clearTimeout(timer);
		}
		this.coverObserver?.disconnect();
		this.coverObserver = null;
		this.setBodyVar('--notia-tabbar-h', null);
		this.blockDrag?.destroy();
		this.blockDrag = null;
		this.closeBlockMenu();
		this.gutterEl?.remove();
		this.gutterEl = null;
		const body = document.body;
		body.removeClasses([
			'notia-autohide-ribbon', 'notia-autohide-tabbar',
			'notia-autohide-status-bar', 'notia-reveal-ribbon',
			'notia-reveal-tabbar', 'notia-reveal-status-bar',
			'notion-font-serif', 'notion-font-mono',
			'notia-nav-icons',
		]);
		this.cleanupInjected();
	}

	async loadSettings(): Promise<void> {
		const data = (await this.loadData()) as
			(Partial<NotiaSettings> & { coverIcon?: boolean }) | null;
		this.settings = { ...DEFAULT_SETTINGS, ...(data ?? {}) };
		this.settings.pillColors = sanitizePillColors(this.settings.pillColors);
		delete (this.settings as unknown as Record<string, unknown>)['fullWidth'];
		delete (this.settings as unknown as Record<string, unknown>)['turnOrder'];
		// coverIcon split into pageCover + pageIcon: a stored
		// legacy value seeds both unless the new keys exist.
		if (data && typeof data.coverIcon === 'boolean') {
			if (typeof data.pageCover !== 'boolean') {
				this.settings.pageCover = data.coverIcon;
			}
			if (typeof data.pageIcon !== 'boolean') {
				this.settings.pageIcon = data.coverIcon;
			}
		}
		delete (this.settings as unknown as Record<string, unknown>)['coverIcon'];
		// Enum whitelist: hand-edited data.json must not drift.
		if (!['systemone', 'openai'].includes(
			this.settings.autoEmojiProtocol)) {
			this.settings.autoEmojiProtocol = 'systemone';
		}
		if (!['title', 'standard', 'full'].includes(
			this.settings.autoEmojiScope)) {
			this.settings.autoEmojiScope = 'standard';
		}
		// Once the Keychain exists, a legacy plaintext key must
		// not linger in data.json.
		if (this.hasSecretStorage() && this.settings.autoEmojiApiKey) {
			this.settings.autoEmojiApiKey = '';
			await this.saveSettings();
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Re-apply everything a settings change can affect. Turning a
	 * switch off removes everything it injected — no leftovers. */
	async applySettings(): Promise<void> {
		await this.saveSettings();
		this.applyBodyClasses();
		if (!this.settings.propertyPills) this.clearPills();
		if (!this.settings.pageIcon) {
			this.clearTabIcons();
			document.querySelectorAll('.notia-nav-icon, .notia-tree-icon')
				.forEach((el) => el.remove());
			document.querySelectorAll('.notia-tree-row')
				.forEach((el) => el.removeClass('notia-tree-row'));
		}
		if (!this.settings.pageCover) {
			document.querySelectorAll<HTMLElement>('.notia-bases-cover')
				.forEach((cover) => {
					cover.removeClass('notia-bases-cover');
					cover.setCssProps({ '--notia-cover-image': '' });
					delete cover.dataset.notiaCover;
				});
		}
		if (!this.settings.sidebarNewPage) {
			document.querySelectorAll('.notia-new-page-btn')
				.forEach((el) => el.remove());
		}
		// Hidden property rows re-derive in scanDocument from the
		// cover/icon switches; unhide first so turning a switch
		// off never leaves a row stranded invisible.
		document.querySelectorAll('.notia-hidden-prop')
			.forEach((el) => el.removeClass('notia-hidden-prop'));
		this.scanDocument();
		this.refreshPageHeaders();
		if (!this.settings.blockHandles) this.hideGutter();
		this.refreshEditors();
	}

	/**
	 * Remove everything the pill system injected: colour classes,
	 * list chips, list column classes, Empty labels and type classes.
	 * Switch-off and unload must leave the DOM as it was found.
	 */
	private clearPills(): void {
		document.querySelectorAll(
			'.notia-pill, .cm-hashtag[class*="notia-pill--"]',
		).forEach((el) => this.uncolourPill(el));
		document.querySelectorAll('.notia-list-chip')
			.forEach((el) => el.remove());
		document.querySelectorAll('.notia-list-placeholder')
			.forEach((el) => el.remove());
		document.querySelectorAll('[class*="notia-list-col-"]').forEach((el) => {
			for (const cls of Array.from(el.classList)) {
				if (cls.startsWith('notia-list-col-')) el.removeClass(cls);
			}
		});
		document.querySelectorAll('.notia-empty-value').forEach((el) => {
			el.removeClass('notia-empty-value');
			el.removeAttribute('data-empty-label');
		});
		document.querySelectorAll('[data-empty-label]')
			.forEach((el) => el.removeAttribute('data-empty-label'));
		document.querySelectorAll('[class*="notia-prop-type-"]').forEach((el) => {
			for (const cls of Array.from(el.classList)) {
				if (cls.startsWith('notia-prop-type-')) el.removeClass(cls);
			}
		});
	}


	/** Remove every node/class this plugin injected (unload). */
	private cleanupInjected(): void {
		this.clearTabIcons();
		this.clearPills();
		document.querySelectorAll(
			'.notia-page-header, .notia-new-page-btn, '
			+ '.notia-nav-icon, .notia-tree-icon, .notia-block-gutter',
		).forEach((el) => el.remove());
		document.querySelectorAll('.notia-tree-row')
			.forEach((el) => el.removeClass('notia-tree-row'));
		document.querySelectorAll('.notia-has-cover')
			.forEach((el) => el.removeClass('notia-has-cover'));
		document.querySelectorAll<HTMLElement>('.notia-bases-cover')
			.forEach((cover) => {
				cover.removeClass('notia-bases-cover');
				cover.setCssProps({ '--notia-cover-image': '' });
				delete cover.dataset.notiaCover;
			});
		document.querySelectorAll('.notia-hidden-prop')
			.forEach((el) => el.removeClass('notia-hidden-prop'));
	}

	/** Set/remove one CSS variable on body without clobbering the
	 * rest of the inline style (e.g. Obsidian's --zoom-factor). */
	private setBodyVar(name: string, value: string | null): void {
		const body = document.body;
		const current = body.getAttribute('style') ?? '';
		const kept = current.split(';').map((part) => part.trim())
			.filter((part) => part && !part.startsWith(`${name}:`));
		if (value) kept.push(`${name}: ${value}`);
		if (kept.length) body.setAttribute('style', kept.join('; '));
		else body.removeAttribute('style');
	}

	applyBodyClasses(): void {
		const body = document.body;
		const desktop = !Platform.isMobile;
		body.toggleClass('notia-autohide-ribbon', desktop && this.settings.autoHideRibbon);
		body.toggleClass('notia-autohide-tabbar', desktop && this.settings.autoHideTabbar);
		body.toggleClass('notia-autohide-status-bar', desktop && this.settings.autoHideStatusBar);
		body.toggleClass('notion-font-serif', this.settings.pageFont === 'serif');
		body.toggleClass('notion-font-mono', this.settings.pageFont === 'mono');
		// File-tree gutter: plugin icon slot replaces the theme's
		// label padding, so folder/file labels share one gutter.
		body.toggleClass('notia-nav-icons', this.settings.pageIcon);
		this.measureTabbar();
	}

	private measureTabbar(): void {
		// Split panes each have a tab bar; use the tallest root one.
		let height = 0;
		document.querySelectorAll('.mod-root .workspace-tab-header-container')
			.forEach((bar) => {
				height = Math.max(height, bar.getBoundingClientRect().height);
			});
		if (height > 0) {
			this.setBodyVar('--notia-tabbar-h', `${Math.round(height)}px`);
		}
	}

	private registerCommands(): void {
		const fileCommand = (
			id: string, name: TranslationKey,
			run: (file: TFile) => void,
			enabled: () => boolean = () => true,
		) => {
			this.addCommand({
				id,
				name: this.t(name),
				checkCallback: (checking) => {
					const file = this.app.workspace.getActiveFile();
					if (!enabled()) return false;
					if (!file || file.extension !== 'md') return false;
					if (!checking) run(file);
					return true;
				},
			});
		};
		fileCommand('set-page-cover', 'cmdSetCover',
			(f) => this.openValueModal(f, 'cover'),
			() => this.settings.pageCover);
		fileCommand('remove-page-cover', 'cmdRemoveCover',
			(f) => void this.removeField(f, 'cover'),
			() => this.settings.pageCover);
		fileCommand('set-page-icon', 'cmdSetIcon',
			(f) => this.openValueModal(f, 'icon'),
			() => this.settings.pageIcon);
		fileCommand('remove-page-icon', 'cmdRemoveIcon',
			(f) => void this.removeField(f, 'icon'),
			() => this.settings.pageIcon);
		fileCommand('random-page-cover', 'cmdRandomCover', (f) => {
			const tokens = Object.keys(COVER_GRADIENTS);
			const token = tokens[Math.floor(Math.random() * tokens.length)];
			if (token) void this.writeField(f, 'cover', token)
				.catch(() => new Notice(this.t('saveFailed')));
		}, () => this.settings.pageCover);
		this.addCommand({
			id: 'toggle-auto-hiding-chrome',
			name: this.t('cmdToggleChrome'),
			callback: () => {
				const anyOn = this.settings.autoHideRibbon
					|| this.settings.autoHideTabbar || this.settings.autoHideStatusBar;
				this.settings.autoHideRibbon = !anyOn;
				this.settings.autoHideTabbar = !anyOn;
				this.settings.autoHideStatusBar = !anyOn;
				void this.applySettings();
			},
		});
	}

	/**
	 * Add/change icon + cover in the file menu — the ⋯ more-options
	 * menu in the view header (the mobile entry point, where the
	 * hover add-bar never shows), and equally the file-tree and
	 * tab-header context menus, which share this event.
	 */
	private registerFileMenu(): void {
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			if (!this.settings.pageCover && !this.settings.pageIcon) return;
			if (!(file instanceof TFile) || file.extension !== 'md') return;
			const frontmatter = this.app.metadataCache
				.getFileCache(file)?.frontmatter;
			const hasIcon = !!pickField(frontmatter, ICON_KEYS);
			const hasCover = !!pickField(frontmatter, COVER_KEYS);
			menu.addSeparator();
			if (this.settings.pageIcon) {
				menu.addItem((item) => item
					.setTitle(this.t(hasIcon ? 'changeIcon' : 'addIcon'))
					.setIcon('smile')
					.onClick(() => this.openValueModal(file, 'icon')));
				if (hasIcon) {
					menu.addItem((item) => item
						.setTitle(this.t('cmdRemoveIcon'))
						.setIcon('trash')
						.onClick(() => void this.removeField(file, 'icon')
							.catch(() => new Notice(this.t('saveFailed')))));
				}
			}
			if (this.settings.pageCover) {
				menu.addItem((item) => item
					.setTitle(this.t(hasCover ? 'changeCover' : 'addCover'))
					.setIcon('image')
					.onClick(() => this.openValueModal(file, 'cover')));
				if (hasCover) {
					menu.addItem((item) => item
						.setTitle(this.t('cmdRemoveCover'))
						.setIcon('trash')
						.onClick(() => void this.removeField(file, 'cover')
							.catch(() => new Notice(this.t('saveFailed')))));
				}
			}
		}));
	}

	// ─── Auto-hiding chrome ──────────────────────────────────────────

	private barElement(bar: ChromeBar): Element | null {
		if (bar === 'ribbon') return document.querySelector('.workspace-ribbon');
		if (bar === 'tabbar') {
			return document.querySelector('.mod-root .workspace-tab-header-container');
		}
		return document.querySelector('.status-bar');
	}

	private barEnabled(bar: ChromeBar): boolean {
		if (Platform.isMobile) return false;
		if (bar === 'ribbon') return this.settings.autoHideRibbon;
		if (bar === 'tabbar') return this.settings.autoHideTabbar;
		return this.settings.autoHideStatusBar;
	}

	private reveal(bar: ChromeBar): void {
		const timer = this.hideTimers[bar];
		if (timer) { window.clearTimeout(timer); delete this.hideTimers[bar]; }
		document.body.addClass(`notia-reveal-${bar}`);
	}

	/** Reveal after a short intent delay so edge grazes do not
	 * flash; a pointer pressed to the very edge (deep) is intent
	 * enough and reveals at once. */
	private revealWithIntent(bar: ChromeBar, deep = false): void {
		if (deep || document.body.hasClass(`notia-reveal-${bar}`)) {
			this.cancelIntent(bar);
			this.reveal(bar);
			return;
		}
		if (this.revealTimers[bar]) return;
		this.revealTimers[bar] = window.setTimeout(() => {
			delete this.revealTimers[bar];
			this.reveal(bar);
		}, 70);
	}

	/** Cached layout rect: pointer-move paths must not force a
	 * reflow per frame. 300ms is fresh enough for edge zones;
	 * resize/layout changes drop the cache outright. */
	private cachedRect(el: Element): DOMRect {
		const hit = this.rectCache.get(el);
		const now = performance.now();
		if (hit && now - hit.at < 300) return hit.rect;
		const rect = el.getBoundingClientRect();
		this.rectCache.set(el, { rect, at: now });
		return rect;
	}

	private cancelIntent(bar: ChromeBar): void {
		const timer = this.revealTimers[bar];
		if (timer) { window.clearTimeout(timer); delete this.revealTimers[bar]; }
	}

	/** Hide 600ms after leaving; pointer movement elsewhere must not
	 * keep resetting the countdown, so an armed timer is left alone. */
	private scheduleHide(bar: ChromeBar): void {
		this.cancelIntent(bar);
		if (this.pinnedByFocus.has(bar)) return;
		if (!document.body.hasClass(`notia-reveal-${bar}`)) return;
		if (this.hideTimers[bar]) return;
		this.hideTimers[bar] = window.setTimeout(() => {
			delete this.hideTimers[bar];
			if (!this.pinnedByFocus.has(bar) && !this.chromePinned()) {
				document.body.removeClass(`notia-reveal-${bar}`);
			}
		}, 600);
	}

	/** Menus, popovers, modals and drags keep the chrome put. */
	private chromePinned(): boolean {
		return !!document.querySelector(
			'.menu, .suggestion-container, .modal-container, .popover, '
			+ '.workspace-leaf-resize-handle.is-active',
		);
	}

	private registerChromeHover(): void {
		this.registerDomEvent(window, 'resize', () => {
			this.rectCache = new WeakMap();
		});
		const hideAll = () => {
			for (const bar of ['ribbon', 'tabbar', 'status-bar'] as ChromeBar[]) {
				this.scheduleHide(bar);
			}
		};
		this.registerDomEvent(document, 'mouseleave', hideAll);
		this.registerDomEvent(window, 'blur', hideAll);
		let queued = false;
		this.registerDomEvent(document, 'mousemove', (evt: MouseEvent) => {
			if (queued || Platform.isMobile) return;
			queued = true;
			window.requestAnimationFrame(() => {
				queued = false;
				this.onPointerMove(evt.clientX, evt.clientY);
			});
		});
		this.registerDomEvent(document, 'focusin', (evt: FocusEvent) => {
			for (const bar of ['ribbon', 'tabbar', 'status-bar'] as ChromeBar[]) {
				if (!this.barEnabled(bar)) continue;
				const el = this.barElement(bar);
				if (el && evt.target instanceof Node && el.contains(evt.target)) {
					this.pinnedByFocus.add(bar);
					this.reveal(bar);
				}
			}
		});
		// Keyboard tab switching / commands: keep the tab bar visible
		// briefly so the user can see where focus went.
		this.registerDomEvent(document, 'keydown', (evt: KeyboardEvent) => {
			if ((evt.ctrlKey || evt.metaKey)
				&& (evt.key === 'Tab' || /^[1-9]$/.test(evt.key))) {
				if (this.barEnabled('tabbar')) {
					this.reveal('tabbar');
					window.setTimeout(() => this.scheduleHide('tabbar'), 1200);
				}
			}
		});
		this.registerDomEvent(document, 'focusout', (evt: FocusEvent) => {
			for (const bar of ['ribbon', 'tabbar', 'status-bar'] as ChromeBar[]) {
				const el = this.barElement(bar);
				if (!el) continue;
				const next = evt.relatedTarget;
				if (!(next instanceof Node) || !el.contains(next)) {
					this.pinnedByFocus.delete(bar);
					this.scheduleHide(bar);
				}
			}
		});
	}

	private onPointerMove(x: number, y: number): void {
		const rootEl = document.querySelector('.mod-root');
		const root = rootEl ? this.cachedRect(rootEl) : null;
		const edge = 13;
		const deep = 4;
		const zones: Record<ChromeBar, boolean> = {
			ribbon: x <= edge,
			tabbar: y <= edge && (!root || (x >= root.left && x <= root.right)),
			'status-bar': y >= window.innerHeight - edge,
		};
		const deepZones: Record<ChromeBar, boolean> = {
			ribbon: x <= deep,
			tabbar: y <= deep && (!root || (x >= root.left && x <= root.right)),
			'status-bar': y >= window.innerHeight - deep,
		};
		// The pinned check walks the DOM; only pay for it when a
		// bar is actually showing.
		const anyRevealed = (['ribbon', 'tabbar', 'status-bar'] as ChromeBar[])
			.some((bar) => document.body.hasClass(`notia-reveal-${bar}`));
		const pinned = anyRevealed && this.chromePinned();
		for (const bar of ['ribbon', 'tabbar', 'status-bar'] as ChromeBar[]) {
			if (!this.barEnabled(bar)) continue;
			const revealed = document.body.hasClass(`notia-reveal-${bar}`);
			if (!revealed && !zones[bar]) {
				this.cancelIntent(bar);
				continue;
			}
			const el = revealed ? this.barElement(bar) : null;
			const rect = el ? this.cachedRect(el) : null;
			const overBar = !!rect && x >= rect.left && x <= rect.right
				&& y >= rect.top && y <= rect.bottom;
			if ((pinned && revealed) || overBar) this.reveal(bar);
			else if (zones[bar]) this.revealWithIntent(bar, deepZones[bar]);
			else this.scheduleHide(bar);
		}
	}

	// ─── DOM observer: pills + sidebar buttons ───────────────────────

	/**
	 * Narrow observer: editor typing and canvas pan/zoom mutate the
	 * DOM constantly and must never trigger a scan. Only metadata,
	 * Bases, file-tree and toolbar insertions queue a partial scan,
	 * coalesced per animation frame, with one trailing follow-up so
	 * values the app fills in after insertion (number inputs, list
	 * measurements) are re-read once they settle.
	 */
	private registerDomObserver(): void {
		this.observer = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				if (mutation.type === 'characterData') {
					const parent = mutation.target.parentElement;
					if (!parent) continue;
					if (parent.closest('.bases-list-item')) {
						this.queueScan('list');
					} else if (parent.closest('.cm-hashtag')) {
						this.queueScan('tags');
					} else if (parent.closest(
						'.metadata-input-longtext, .multi-select-pill, '
						+ '.bases-group-value, .bases-cards-line, '
						+ '.bases-kanban-card-line',
					)) {
						this.queueScan('pills');
					}
					continue;
				}
				// Recycled virtual rows swap text nodes in place:
				// no element is added, but the row's meaning changed.
				const target = mutation.target;
				if (target.instanceOf(Element)) {
					// The app re-renders a tab's icon slot in place on
					// title/state changes (an <svg> swapped inside the
					// header, no header node added): without this the
					// page icon it wiped never comes back until the
					// next layout event.
					if (target.closest(
						'.workspace-tab-header, .tree-item-self.bookmark, '
						+ '.nav-file-title, .search-result-file-title',
					)) {
						this.queueScan('sidebar');
						continue;
					}
					if (target.closest('.bases-list-item')) {
						this.queueScan('list');
						continue;
					}
					if (target.closest('.BC-page-views')) {
						// Breadcrumbs' Svelte re-renders wipe our fold caret.
						this.queueScan('bc');
						continue;
					}
					if (target.closest(
						'.metadata-property, .bases-td, '
						+ '.bases-cards-property, .bases-kanban-card-property',
					)) {
						this.queueScan('pills');
						continue;
					}
				}
				for (const node of Array.from(mutation.addedNodes)) {
					if (!node.instanceOf(Element)) continue;
					if (node.hasClass('notia-new-page-btn')
						|| node.hasClass('notia-page-header')
						|| node.hasClass('notia-block-gutter')
						|| node.hasClass('notia-list-chip')) continue;
					// Relevance first: the properties panel lives inside
					// .cm-editor, so a blanket editor skip would starve
					// it. Typing/canvas nodes match nothing and skip.
					const kind = this.scanKindFor(node);
					if (kind === 'headers') {
						// Mode toggles swap the inline title into the
						// reading container; queueing this behind the
						// 16ms scan timer (plus its 400ms trailing
						// pass) left the reading view bare-headed for
						// a visible beat. Stamp the header in the
						// same frame the title lands.
						this.refreshPageHeadersNow();
					} else if (kind) this.queueScan(kind);
				}
			}
		});
		this.observer.observe(document.body, {
			childList: true, subtree: true, characterData: true,
		});
	}

	/** Which partial scan an inserted subtree needs, if any. */
	private scanKindFor(node: Element): ScanKind | null {
		const matches = (selector: string): boolean =>
			node.matches(selector) || !!node.querySelector(selector);
		// Mode toggles swap the inline title between editor and
		// reading containers without a layout event: the page
		// header must follow it into the new container.
		if (matches('.inline-title, .mod-header')) return 'headers';
		if (matches('.bases-list-item')) return 'list';
		if (matches('.nav-folder-title, .nav-file-title, '
			+ '.workspace-tab-header, .tree-item-self.bookmark, '
			+ '.search-result-file-title')) {
			return 'sidebar';
		}
		if (matches('.markdown-rendered a.tag, .cm-hashtag-end')) {
			return 'tags';
		}
		if (matches(
			'.metadata-property, .bases-td, .bases-cards-property, '
			+ '.bases-kanban-card-property, .bases-group-heading',
		)) return 'pills';
		if (matches('.BC-page-views')) return 'bc';
		return null;
	}

	private queueScan(kind: ScanKind = 'all'): void {
		this.scanKinds.add(kind);
		if (this.scanTimer) return;
		// Timer, not requestAnimationFrame: rAF never fires while
		// the window is hidden/occluded, which wedged the queued
		// flag and silently dropped every later scan — page icons
		// the app had wiped never came back (bugs 25/27).
		this.scanTimer = window.setTimeout(() => {
			this.scanTimer = null;
			const kinds = new Set(this.scanKinds);
			this.scanKinds.clear();
			this.scanDocument(kinds);
			// One trailing pass: the app populates some values after
			// insertion (number inputs read empty on first scan).
			if (!this.scanFollowUp) {
				this.scanFollowUp = window.setTimeout(() => {
					this.scanFollowUp = null;
					this.scanDocument(kinds);
				}, 400);
			}
		}, 16);
	}

	scanDocument(kinds: Set<ScanKind> = new Set(['all'])): void {
		const all = kinds.has('all');
		if (all || kinds.has('bc')) this.scanBreadcrumbTools();
		if (kinds.has('tags') && this.settings.propertyPills) {
			this.scanTextTags();
		}
		// Hidden raw cover/icon rows follow their own switches,
		// even with pills off (otherwise the raw fields reappeared
		// in the properties panel).
		if (all || kinds.has('pills') || kinds.has('list')) {
			const hide = (keys: readonly string[], on: boolean) => {
				const lower = keys.map((key) => key.toLowerCase());
				document.querySelectorAll('.metadata-property')
					.forEach((row) => {
						const key = (row.getAttribute('data-property-key')
							?? '').toLowerCase();
						if (lower.includes(key)) {
							row.toggleClass('notia-hidden-prop', on);
						}
					});
			};
			hide([...COVER_KEYS, ...COVER_POSITION_KEYS],
				this.settings.pageCover);
			hide(ICON_KEYS, this.settings.pageIcon);
		}
		if (all || kinds.has('pills')) this.scanBasesCovers();
		if ((all || kinds.has('pills')) && this.settings.propertyPills) {
			this.scanPills();
		}
		if (all || kinds.has('sidebar')) {
			if (this.settings.sidebarNewPage) this.scanSidebarButtons();
			if (this.settings.pageIcon) this.scanSidebarIcons();
		}
		if (kinds.has('headers')) this.refreshPageHeaders();
	}

	/**
	 * Breadcrumbs (third-party) draws a full view-controls row above the
	 * trail; it is rarely needed, so fold it behind a quiet ⋯ button at
	 * the block's top-right. One click opens it in place, click outside
	 * or Esc folds it back. Only DOM we add is the button itself.
	 */
	private scanBreadcrumbTools(): void {
		document.querySelectorAll('.BC-page-views').forEach((bc) => {
			const row = bc.querySelector('select.dropdown')?.parentElement;
			if (!row || !row.classList.contains('bc:justify-between')) return;
			// Svelte re-renders wipe the class and the button; re-assert both.
			row.addClass('notia-bc-controls');
			const existing = bc.querySelector('.notia-bc-tools-toggle');
			if (existing) {
				if (!existing.classList.contains('notia-bc-dots')) {
					setIcon(existing as HTMLElement, 'ellipsis');
					existing.classList.add('notia-bc-dots');
				}
				return;
			}
			const open = bc.classList.contains('notia-bc-open');
			const trail = bc.querySelector('.BC-trail-view');
			const btn = (trail ?? bc).createEl('button', {
				cls: 'notia-bc-tools-toggle notia-bc-dots',
				attr: {
					type: 'button',
					'aria-label': this.t('bcTools'),
					'aria-expanded': open ? 'true' : 'false',
				},
			});
			setIcon(btn, 'ellipsis');
			btn.addEventListener('click', (evt) => {
				evt.preventDefault();
				evt.stopPropagation();
				const willOpen = !bc.classList.contains('notia-bc-open');
				this.closeBreadcrumbTools();
				if (willOpen) bc.classList.add('notia-bc-open');
				btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
			});
		});
	}

	private closeBreadcrumbTools(): void {
		document.querySelectorAll('.BC-page-views.notia-bc-open').forEach((bc) => {
			bc.classList.remove('notia-bc-open');
			bc.querySelector('.notia-bc-tools-toggle')
				?.setAttribute('aria-expanded', 'false');
		});
	}

	private propertyType(key: string): string {
		try {
			const manager = (this.app as unknown as {
				metadataTypeManager?: MetadataTypeManagerLike;
			}).metadataTypeManager;
			return manager?.getTypeInfo?.(key)?.expected?.type
				?? manager?.getAssignedWidget?.(key)
				?? 'text';
		} catch {
			return 'text';
		}
	}


	private pillMenuEl: HTMLElement | null = null;
	private pillMenuTrigger: HTMLElement | null = null;
	private pillMenuCleanup: (() => void) | null = null;

	private closePillColorMenu(restoreFocus = false): void {
		const trigger = this.pillMenuTrigger;
		this.pillMenuCleanup?.();
		this.pillMenuCleanup = null;
		this.pillMenuEl?.remove();
		this.pillMenuEl = null;
		this.pillMenuTrigger = null;
		if (restoreFocus && trigger?.isConnected) {
			// Focus normally so Obsidian stays in sync (typing still
			// edits and saves the property); a focused text pill also
			// pops its value-suggestion list, so dismiss that without
			// moving focus.
			trigger.focus({ preventScroll: true });
			const doc = trigger.ownerDocument;
			const win = doc.defaultView ?? window;
			let tries = 0;
			const dismissSuggestion = (): void => {
				if (doc.activeElement !== trigger) return;
				if (doc.querySelector('.suggestion-container')) {
					trigger.dispatchEvent(new KeyboardEvent('keydown', {
						key: 'Escape', code: 'Escape',
						bubbles: true, cancelable: true,
					}));
					return;
				}
				if (++tries < 4) win.setTimeout(dismissSuggestion, 10);
			};
			win.setTimeout(dismissSuggestion, 10);
		}
	}

	/** Notion-style swatch grid for one pill value. */
	private openPillColorMenu(
		pill: HTMLElement, property: string, value: string,
		x: number, y: number,
	): void {
		this.closePillColorMenu();
		const doc = pill.ownerDocument;
		const win = doc.defaultView ?? window;
		const current = this.settings.pillColors[
			pillColorKey(property, value)];
		const root = doc.body.createDiv({
			cls: 'notia-block-menu notia-pill-menu',
			attr: { role: 'menu', tabindex: '-1' },
		});
		const panel = root.createDiv({ cls: 'notia-block-menu-panel' });
		this.pillMenuEl = root;
		this.pillMenuTrigger = pill;
		if (!pill.hasAttribute('tabindex')) pill.setAttribute('tabindex', '-1');
		const grid = panel.createDiv({
			cls: 'notia-block-menu-swatches notia-pill-menu-swatches',
		});
		const addSwatch = (colour: PillColor | null): void => {
			const label = colour
				? this.t(COLOR_LABEL_KEYS[colour]) : this.t('colorDefault');
			const active = (colour ?? undefined) === current;
			const item = grid.createEl('button', {
				cls: 'notia-block-menu-swatch'
					+ (active ? ' is-active' : '')
					+ (colour ? '' : ' is-default'),
				attr: {
					type: 'button', tabindex: '-1', role: 'menuitemradio',
					'aria-checked': String(active), 'aria-label': label,
					title: label,
				},
			});
			item.createSpan({
				cls: 'notia-block-menu-chip'
					+ (colour ? ` notia-pill--${colour}` : ''),
				text: 'A',
			});
			if (active) {
				const check = item.createSpan({
					cls: 'notia-block-menu-swatch-check',
				});
				setIcon(check, 'check');
			}
			item.addEventListener('click', () => {
				void this.setPillColor(property, value, colour);
				this.closePillColorMenu(true);
			});
		};
		addSwatch(null);
		for (const colour of PILL_COLORS) addSwatch(colour);
		// Native actions (edit / copy / remove) stay one click away,
		// but only list pills have a native context menu; a text
		// pill's More row would click into nothing.
		if (pill.classList.contains('multi-select-pill')) {
		panel.createDiv({ cls: 'notia-block-menu-separator' });
		const more = panel.createEl('button', {
			cls: 'notia-block-menu-item notia-pill-menu-more',
			attr: { type: 'button', role: 'menuitem', tabindex: '-1' },
		});
		const moreIcon = more.createSpan({ cls: 'notia-block-menu-icon' });
		setIcon(moreIcon, 'more-horizontal');
		more.createSpan({
			cls: 'notia-block-menu-label', text: this.t('pillMenuMore'),
		});
		more.addEventListener('click', () => {
			this.closePillColorMenu();
			pill.dispatchEvent(new MouseEvent('contextmenu', {
				bubbles: true, cancelable: true, view: win,
				clientX: x, clientY: y, button: 2, shiftKey: true,
			}));
		});
		}
		// Anchor at the cursor, clamped into the viewport.
		const rect = panel.getBoundingClientRect();
		const left = Math.max(8, Math.min(x, win.innerWidth - rect.width - 8));
		const top = Math.max(8, Math.min(y, win.innerHeight - rect.height - 8));
		root.setCssProps({ left: `${left}px`, top: `${top}px` });
		const onPointer = (evt: PointerEvent): void => {
			if (!(evt.target as Element | null)?.closest?.('.notia-pill-menu')) {
				this.closePillColorMenu();
			}
		};
		const onKey = (evt: KeyboardEvent): void => {
			if (evt.key === 'Escape') {
				evt.preventDefault();
				this.closePillColorMenu(true);
				return;
			}
			if (evt.key === 'Enter') {
				const focused = doc.activeElement as HTMLElement | null;
				if (focused?.closest?.('.notia-pill-menu')) {
					evt.preventDefault();
					focused.click();
				}
				return;
			}
			if (evt.key === ' ') {
				// Native buttons activate Space on keyup; clicking on
				// keydown opens the native menu (More row) only for
				// the keyup to close it again. Swallow keydown and
				// activate in onKeyUp below.
				if (doc.activeElement?.closest?.('.notia-pill-menu')) {
					evt.preventDefault();
				}
				return;
			}
			const swatches = Array.from(
				panel.querySelectorAll<HTMLButtonElement>('.notia-block-menu-swatch'));
			const buttons = Array.from(
				panel.querySelectorAll<HTMLButtonElement>('button'));
			if (evt.key === 'Tab') {
				evt.preventDefault();
				if (!buttons.length) return;
				const idx = buttons.indexOf(
					doc.activeElement as HTMLButtonElement);
				const delta = evt.shiftKey ? -1 : 1;
				const next = idx < 0 ? 0
					: (idx + delta + buttons.length) % buttons.length;
				buttons[next]?.focus();
				return;
			}
			if (evt.key !== 'ArrowDown' && evt.key !== 'ArrowUp'
				&& evt.key !== 'ArrowLeft' && evt.key !== 'ArrowRight'
				&& evt.key !== 'Home' && evt.key !== 'End') return;
			evt.preventDefault();
			if (!swatches.length) return;
			if (evt.key === 'Home') {
				swatches[0]?.focus();
				return;
			}
			if (evt.key === 'End') {
				swatches[swatches.length - 1]?.focus();
				return;
			}
			// Five columns of swatches: left/right step one, up/down
			// step a whole row, wrapping at the ends.
			const columns = 5;
			const idx = swatches.indexOf(
				doc.activeElement as HTMLButtonElement);
			const delta = evt.key === 'ArrowLeft' ? -1
				: evt.key === 'ArrowRight' ? 1
					: evt.key === 'ArrowUp' ? -columns : columns;
			const next = idx < 0
				? (delta > 0 ? 0 : swatches.length - 1)
				: (idx + delta + swatches.length) % swatches.length;
			swatches[next]?.focus();
		};
		const onKeyUp = (evt: KeyboardEvent): void => {
			if (evt.key !== ' ') return;
			const focused = doc.activeElement as HTMLElement | null;
			if (focused?.closest?.('.notia-pill-menu')) {
				evt.preventDefault();
				// The More row opens Obsidian's native menu during
				// this click; keep the keyup from reaching it, or
				// the native menu treats Space as its own activation
				// and closes instantly.
				evt.stopImmediatePropagation();
				focused.click();
			}
		};
		const onScroll = (): void => this.closePillColorMenu();
		doc.addEventListener('pointerdown', onPointer, true);
		doc.addEventListener('keydown', onKey, true);
		doc.addEventListener('keyup', onKeyUp, true);
		win.addEventListener('resize', onScroll);
		this.pillMenuCleanup = () => {
			doc.removeEventListener('pointerdown', onPointer, true);
			doc.removeEventListener('keydown', onKey, true);
			doc.removeEventListener('keyup', onKeyUp, true);
			win.removeEventListener('resize', onScroll);
		};
		const initial = panel.querySelector<HTMLElement>(
			'.notia-block-menu-swatch.is-active',
		) ?? panel.querySelector<HTMLElement>('button');
		initial?.focus();
	}

	private async setPillColor(
		property: string, value: string, colour: PillColor | null,
	): Promise<void> {
		const key = pillColorKey(property, value);
		if (colour) this.settings.pillColors[key] = colour;
		else delete this.settings.pillColors[key];
		await this.saveSettings();
		this.queueScan('pills');
	}

	/** Clear every custom pill colour; returns how many were removed. */
	async clearPillColors(): Promise<number> {
		const count = Object.keys(this.settings.pillColors).length;
		if (!count) return 0;
		this.settings.pillColors = {};
		await this.saveSettings();
		this.queueScan('pills');
		return count;
	}

	private colourPillAs(el: Element, colour: string): void {
		if (!this.settings.propertyPills) return;
		el.addClass('notia-pill');
		for (const name of PILL_COLORS) {
			el.toggleClass(`notia-pill--${name}`, name === colour);
		}
	}

	private colourPill(el: Element, value: string, property = ''): void {
		this.colourPillAs(el, property
			? resolvePillColor(this.settings.pillColors, property, value)
			: pillColorForValue(value));
		if (property && el.instanceOf(HTMLElement)) {
			el.dataset.notiaPillProperty = property;
			el.dataset.notiaPillValue = value.trim();
		}
	}

	/** Tags hash by name into the nine pastels, everywhere they appear. */
	private colourTag(el: Element, name: string, property = ''): void {
		const override = property
			? this.settings.pillColors[pillColorKey(property, name)]
			: undefined;
		this.colourPillAs(el, override ?? tagColorForName(name));
		if (property && el.instanceOf(HTMLElement)) {
			el.dataset.notiaPillProperty = property;
			el.dataset.notiaPillValue = name.trim();
		}
	}

	/** Remove pill colouring (recycled virtual rows, cleared values). */
	private uncolourPill(el: Element): void {
		el.removeClass('notia-pill');
		el.removeClass('notia-hashtag');
		if (el.instanceOf(HTMLElement)) {
			delete el.dataset.notiaPillProperty;
			delete el.dataset.notiaPillValue;
		}
		for (const name of PILL_COLORS) el.removeClass(`notia-pill--${name}`);
	}

	/**
	 * Bases gallery cards reserve a cover box from the view's `image`
	 * property, but the app only knows how to paint real image files.
	 * Notia's generated covers are frontmatter parameter strings, so
	 * paint them here from the note's cover field.
	 */
	/** Keep the active tab inside the scrollable tab strip. */
	private revealActiveTab(): void {
		const inner = document.querySelector<HTMLElement>(
			'.mod-root .workspace-tab-header-container-inner',
		);
		if (!inner) return;
		// Overflowing strip: let wheel events in (Electron drops them over
		// a window-drag region) — only then, so dragging the bar to move
		// the window still works when every tab fits.
		inner.toggleClass('notia-tab-scroll', inner.scrollWidth > inner.clientWidth + 1);
		const active = inner.querySelector<HTMLElement>(
			':scope > .workspace-tab-header.is-active',
		);
		if (!active) return;
		const ir = inner.getBoundingClientRect();
		const ar = active.getBoundingClientRect();
		if (!ir.width) return;
		const pad = 8;
		if (ar.left < ir.left + pad) {
			inner.scrollLeft += ar.left - ir.left - pad;
		} else if (ar.right > ir.right - pad) {
			inner.scrollLeft += ar.right - ir.right + pad;
		}
	}

	private scanBasesCovers(): void {
		if (!this.settings.pageCover) return;
		document.querySelectorAll<HTMLElement>('.bases-cards-item .bases-cards-cover')
			.forEach((cover) => {
				const card = cover.closest('.bases-cards-item');
				const title = card?.querySelector(
					'.bases-cards-property.mod-title .bases-cards-line',
				)?.textContent?.trim() ?? '';
				const file = title
					? this.app.metadataCache.getFirstLinkpathDest(title, '') : null;
				const fm = file
					? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
				let raw: unknown = null;
				if (fm) {
					for (const key of COVER_KEYS) {
						const v: unknown = fm[key] ?? fm[key.toLowerCase()];
						if (v !== undefined && v !== null && v !== '') {
							raw = v;
							break;
						}
					}
				}
				const stamp = typeof raw === 'string' ? raw : '';
				if (cover.dataset.notiaCover === stamp) return;
				cover.dataset.notiaCover = stamp;
				const cv = parseCoverValue(raw);
				if (cv.kind === 'generated') {
					cover.classList.add('notia-bases-cover');
					cover.setCssProps({
						'--notia-cover-image': `url("${coverSvgDataUri(cv.params)}")`,
					});
				} else if (cv.kind === 'gradient') {
					cover.classList.add('notia-bases-cover');
					cover.setCssProps({ '--notia-cover-image': cv.css });
				} else {
					cover.classList.remove('notia-bases-cover');
					cover.setCssProps({ '--notia-cover-image': '' });
				}
			});
	}

	private scanPills(): void {
		// Page properties
		document.querySelectorAll('.metadata-property').forEach((row) => {
			const key = row.getAttribute('data-property-key') ?? '';
			if (!key) return;
			const type = this.propertyType(key);
			if (key.toLowerCase() === 'tags' || type === 'tags') {
				row.addClass('notia-prop-type-tags');
				row.querySelectorAll('.multi-select-pill').forEach((pill) => {
					const value = pill.querySelector('.multi-select-pill-content')
						?.textContent ?? pill.textContent ?? '';
					if (value.trim()) this.colourTag(pill, value, key);
					else this.uncolourPill(pill);
				});
				return;
			}
			if (isSystemKey(key)) return;
			row.addClass(`notia-prop-type-${type}`);
			if (type === 'aliases') return;
			if (type === 'multitext' || isSelectKey(key)) {
				row.querySelectorAll('.multi-select-pill').forEach((pill) => {
					const value = pill.querySelector('.multi-select-pill-content')
						?.textContent ?? pill.textContent ?? '';
					if (value.trim()) this.colourPill(pill, value, key);
					else this.uncolourPill(pill);
				});
			}
			if (isSelectKey(key)) {
				row.querySelectorAll('.metadata-input-longtext').forEach((el) => {
					const value = el.textContent?.trim() ?? '';
					if (value) this.colourPill(el, value, key);
					else this.uncolourPill(el);
				});
			}
		});
		// Empty values show a quiet "Empty" in the value position, like
		// Notion — only when genuinely empty and the app does not
		// already render a native placeholder there. Scoped to the
		// properties panel: Bases cells reuse the value class.
		document.querySelectorAll(
			'.metadata-container .metadata-property-value',
		).forEach((cell) => {
			const empty = isEmptyPropertyValue({
				text: cell.textContent ?? '',
				inputValues: Array.from(cell.querySelectorAll('input'))
					.map((input) => input.value),
				hasPill: !!cell.querySelector('.multi-select-pill'),
				hasChecked: !!cell.querySelector('input:checked'),
				hasNativePlaceholder: !!cell.querySelector('[placeholder]'),
			});
			cell.toggleClass('notia-empty-value', empty);
			if (empty) cell.setAttribute('data-empty-label', this.t('emptyValue'));
			else cell.removeAttribute('data-empty-label');
		});
		// Bases table / cards / kanban
		const basesRows = document.querySelectorAll(
			'.bases-td[data-property], .bases-cards-property[data-property], .bases-kanban-card-property[data-property]',
		);
		basesRows.forEach((cell) => {
			const property = cell.getAttribute('data-property') ?? '';
			const key = property.split('.').pop() ?? '';
			if (!key || key === 'name') return;
			if (key === 'tags') {
				cell.querySelectorAll('.tag, .multi-select-pill').forEach((tag) => {
					const value = tag.querySelector('.multi-select-pill-content')
						?.textContent ?? tag.textContent ?? '';
					if (value.trim()) this.colourTag(tag, value, key);
					else this.uncolourPill(tag);
				});
				return;
			}
			const type = cell.querySelector('[data-property-type]')
				?.getAttribute('data-property-type') ?? this.propertyType(key);
			if (isSystemKey(key)) return;
			if (type === 'multitext' || isSelectKey(key)) {
				cell.querySelectorAll('.multi-select-pill').forEach((pill) => {
					const value = pill.querySelector('.multi-select-pill-content')
						?.textContent ?? pill.textContent ?? '';
					if (value.trim()) this.colourPill(pill, value, key);
					else this.uncolourPill(pill);
				});
			}
			if (isSelectKey(key)) {
				cell.querySelectorAll(
					'.metadata-input-longtext, .bases-cards-line, .bases-kanban-card-line',
				).forEach((el) => {
					const value = el.textContent?.trim() ?? '';
					if (value) this.colourPill(el, value, key);
					else this.uncolourPill(el);
				});
			}
		});
		// Bases group headings wear their value's colour
		document.querySelectorAll('.bases-group-value').forEach((el) => {
			const value = el.textContent?.trim() ?? '';
			if (value) this.colourPill(el, value);
			else this.uncolourPill(el);
		});
		this.scanTextTags();
	}

	/**
	 * Tags in running text: reading view anchors and the editor's
	 * hashtag spans wear the same hashed colour as everywhere else.
	 */
	private scanTextTags(): void {
		document.querySelectorAll('.markdown-rendered a.tag').forEach((tag) => {
			const value = tag.textContent?.trim() ?? '';
			if (value) this.colourTag(tag, value);
			else this.uncolourPill(tag);
		});
		document.querySelectorAll('.cm-hashtag-end').forEach((end) => {
			const value = end.textContent?.trim() ?? '';
			if (!value) return;
			const colour = tagColorForName(value);
			for (const span of [end, end.previousElementSibling]) {
				if (!span?.hasClass('cm-hashtag')) continue;
				span.addClass('notia-hashtag');
				for (const name of PILL_COLORS) {
					span.toggleClass(`notia-pill--${name}`, name === colour);
				}
			}
		});
	}

	private scanSidebarButtons(): void {
		const rows = document.querySelectorAll(
			'.nav-files-container .nav-folder-title, .nav-files-container .nav-file-title',
		);
		rows.forEach((row) => {
			if (row.querySelector('.notia-new-page-btn')) return;
			const isFolder = row.hasClass('nav-folder-title');
			const label = this.t(isFolder ? 'newPageInFolder' : 'newPageBeside');
			const btn = row.createEl('button', {
				cls: 'notia-new-page-btn',
				attr: { 'aria-label': label, type: 'button' },
			});
			btn.setAttribute('data-tooltip', label);
			setIcon(btn, 'plus');
			btn.addEventListener('mousedown', (evt) => evt.stopPropagation());
			btn.addEventListener('click', (evt) => {
				evt.preventDefault();
				evt.stopPropagation();
				const path = row.getAttribute('data-path') ?? '';
				void this.createPageBeside(path, isFolder);
			});
		});
	}

	private async createPageBeside(path: string, isFolder: boolean): Promise<void> {
		const dir = isFolder
			? path
			: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
		const base = this.t('untitled');
		let candidate = dir ? `${dir}/${base}.md` : `${base}.md`;
		for (let i = 1; this.app.vault.getAbstractFileByPath(candidate); i++) {
			candidate = dir ? `${dir}/${base} ${i}.md` : `${base} ${i}.md`;
		}
		try {
			const file = await this.app.vault.create(candidate, '');
			await this.app.workspace.getLeaf(false).openFile(file);
		} catch {
			new Notice(this.t('createPageFailed'));
		}
	}


	/**
	 * One page icon everywhere (bugs 19/20): the file tree, bookmarks
	 * and the tab bar all show the page's own icon — emoji/text, or
	 * its image icon — and fall back to the same faint file glyph.
	 * Same 16px slot, same baseline, in all three places.
	 */
	private pageIconFor(file: TFile): { key: string; text: string; src: string | null } {
		const fm = file.extension === 'md'
			? this.app.metadataCache.getFileCache(file)?.frontmatter
			: undefined;
		const icon = parseIconValue(pickField(fm, ICON_KEYS)?.value);
		if (icon.kind === 'text') return { key: `t:${icon.text}`, text: icon.text, src: null };
		if (icon.kind === 'url' || icon.kind === 'vault') {
			const src = this.resolveImageSrc(icon, file);
			if (src) return { key: `i:${src}`, text: '', src };
		}
		return { key: '', text: '', src: null };
	}

	/** Cache key for a slot: page icon, else the file-type glyph. */
	private iconKeyFor(file: TFile): string {
		return this.pageIconFor(file).key
			|| `f:${fileTypeIconName(file.extension)}`;
	}

	private fillIconSlot(span: HTMLElement, file: TFile): void {
		const icon = this.pageIconFor(file);
		span.dataset.icon = this.iconKeyFor(file);
		span.empty();
		span.removeClass('is-default');
		if (icon.text) span.textContent = icon.text;
		else if (icon.src) {
			const img = span.createEl('img', { cls: 'notia-icon-img' });
			img.src = icon.src;
			img.alt = '';
			img.addEventListener('error', () => {
				img.remove();
				span.addClass('is-default');
				setIcon(span, fileTypeIconName(file.extension));
			});
		} else {
			// No page icon: the file-type glyph, so a .base/.canvas/
			// PDF/image/audio/video never reads as a plain page.
			span.addClass('is-default');
			setIcon(span, fileTypeIconName(file.extension));
		}
	}

	private scanSidebarIcons(): void {
		document.querySelectorAll(
			'.nav-files-container .nav-file-title',
		).forEach((row) => {
			const path = row.getAttribute('data-path') ?? '';
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) return;
			const existing = row.querySelector<HTMLElement>('.notia-nav-icon');
			if (existing?.dataset.icon === this.iconKeyFor(file)) return;
			existing?.remove();
			// Every file row reserves the same icon slot so labels align
			// whether or not the page has an icon.
			const span = createSpan({ cls: 'notia-nav-icon' });
			this.fillIconSlot(span, file);
			const inner = row.querySelector('.nav-file-title-content');
			if (inner) row.insertBefore(span, inner);
		});
		this.scanBookmarkIcons();
		this.scanTreeRowIcons();
		this.scanTabIcons();
	}

	/**
	 * Bookmarks: same page icon in the app's own icon slot.
	 * Rows map to the core plugin's items by position (flattened,
	 * groups included), so custom bookmark titles and duplicate
	 * basenames resolve to the right file — matching by label
	 * alone left those rows on the native glyph (bug 34). Label
	 * matching stays as the fallback if the internal shape drifts.
	 */
	/** Basename → files, cached until the vault changes: sidebar
	 * scans fire on every tree mutation and must not rebuild a
	 * whole-vault map each time. */
	private filesByBasename(): Map<string, TFile[]> {
		if (this.basenameCache) return this.basenameCache;
		const map = new Map<string, TFile[]>();
		for (const file of this.app.vault.getFiles()) {
			const list = map.get(file.basename) ?? [];
			list.push(file);
			map.set(file.basename, list);
		}
		this.basenameCache = map;
		return map;
	}

	private scanBookmarkIcons(): void {
		interface BookmarkItemLike {
			type?: string; path?: string; title?: string;
			items?: BookmarkItemLike[];
		}
		let roots: BookmarkItemLike[] = [];
		try {
			const core = (this.app as unknown as {
				internalPlugins?: { plugins?: Record<string, {
					instance?: { items?: BookmarkItemLike[] };
				}> };
			}).internalPlugins?.plugins?.['bookmarks'];
			roots = core?.instance?.items ?? [];
		} catch { /* internal API drift: label fallback below */ }
		const panes0 = document.querySelectorAll(
			'.workspace-leaf-content[data-type="bookmarks"]');
		if (!panes0.length) return;
		const byBasename = this.filesByBasename();
		// Map per pane: the same bookmarks view can be docked in
		// both sidebars, and a global row list would misalign.
		const panes = document.querySelectorAll(
			'.workspace-leaf-content[data-type="bookmarks"]');
		panes.forEach((pane) => this.scanBookmarkPane(pane, roots, byBasename));
	}

	private scanBookmarkPane(
		pane: Element,
		roots: { type?: string; path?: string; title?: string;
			items?: unknown[] }[],
		byBasename: Map<string, TFile[]>,
	): void {
		type Item = typeof roots[number] & { items?: Item[] };
		const rows = pane.querySelectorAll('.tree-item-self.bookmark');
		// Rebuild the visible sequence: a collapsed group row
		// consumes its whole subtree without DOM rows for it.
		const visible: Item[] = [];
		{
			let cursor = 0;
			const take = (items: Item[], collapsed: boolean) => {
				for (const item of items) {
					if (!collapsed) visible.push(item);
					const row = rows[cursor];
					const rowCollapsed = !collapsed
						&& !!row?.hasClass('is-collapsed');
					if (!collapsed) cursor++;
					if (item.items?.length) {
						take(item.items, collapsed || rowCollapsed);
					}
				}
			};
			take(roots as Item[], false);
		}
		const aligned = visible.length === rows.length;
		rows.forEach((row, index) => {
			const slot = row.querySelector<HTMLElement>('.tree-item-icon');
			if (!slot) return;
			let file: TFile | undefined;
			const item = aligned ? visible[index] : undefined;
			if (item?.type === 'file' && item.path) {
				const found = this.app.vault.getAbstractFileByPath(
					item.path.split('#')[0] ?? item.path);
				if (found instanceof TFile) file = found;
			} else if (!item) {
				const label = row.querySelector('.tree-item-inner')
					?.textContent?.trim() ?? '';
				const matches = byBasename.get(label) ?? [];
				if (matches.length === 1) file = matches[0];
			}
			const icon = file instanceof TFile
				? this.pageIconFor(file) : { key: '', text: '', src: null };
			if (!(file instanceof TFile)) {
				if (slot.hasClass('notia-bookmark-icon')) {
					slot.empty();
					setIcon(slot, 'file-text');
					slot.removeClass('notia-bookmark-icon');
					delete slot.dataset.notiaIcon;
				}
				return;
			}
			// Page icon when set, else the file-type glyph — the
			// same fallback the file tree and tab bar show, so a
			// bookmarked .base/.canvas/PDF is recognisable here too.
			const key = this.iconKeyFor(file);
			const typeIcon = fileTypeIconName(file.extension);
			const filled = icon.text
				? slot.textContent?.includes(icon.text)
				: icon.src
					? !!slot.querySelector('img')
					: !!slot.querySelector(`svg.lucide-${typeIcon}`);
			if (slot.dataset.notiaIcon === key && filled) return;
			slot.dataset.notiaIcon = key;
			slot.addClass('notia-bookmark-icon');
			slot.empty();
			if (icon.text) slot.textContent = icon.text;
			else if (icon.src) {
				const img = slot.createEl('img', { cls: 'notia-icon-img' });
				img.src = icon.src;
				img.alt = '';
			} else setIcon(slot, typeIcon);
		});
	}

	/**
	 * Search / backlinks / outgoing rows: same page icon before
	 * the file name (unique-basename match; ambiguous rows keep
	 * the native look rather than wearing a wrong icon).
	 */
	private scanTreeRowIcons(): void {
		if (!document.querySelector(
			'.search-result-file-title, '
			+ '.workspace-leaf-content[data-type="backlink"] .tree-item-self, '
			+ '.workspace-leaf-content[data-type="outgoing-link"] .tree-item-self',
		)) return;
		const byBasename = this.filesByBasename();
		document.querySelectorAll(
			'.search-result-file-title, '
			+ '.workspace-leaf-content[data-type="backlink"] .tree-item-self, '
			+ '.workspace-leaf-content[data-type="outgoing-link"] .tree-item-self',
		).forEach((row) => {
			const inner = row.querySelector('.tree-item-inner');
			const label = inner?.textContent?.trim() ?? '';
			const matches = byBasename.get(label) ?? [];
			const file = matches.length === 1 ? matches[0] : undefined;
			const span = row.querySelector<HTMLElement>('.notia-tree-icon');
			// Section headings / ambiguous rows own no file: keep them
			// native (no invented page glyph, label stays on the 40px
			// column).
			// Rows whose native collapse chevron already fills the icon
			// slot (expandable search/link rows) keep that chevron and
			// the same 40px label column instead of squeezing a second
			// icon in front of the text.
			const nativeSlot = row.querySelector<HTMLElement>(
				':scope > .tree-item-icon');
			const slotTaken = !!nativeSlot
				&& nativeSlot.getBoundingClientRect().width > 0;
			if (!(file instanceof TFile) || slotTaken) {
				span?.remove();
				row.removeClass('notia-tree-row');
				return;
			}
			const key = this.iconKeyFor(file);
			if (span?.dataset.icon === key && row.hasClass('notia-tree-row')) return;
			row.addClass('notia-tree-row');
			if (!span) {
				const created = createSpan({ cls: 'notia-tree-icon' });
				if (inner) row.insertBefore(created, inner);
				this.fillIconSlot(created, file);
			} else {
				this.fillIconSlot(span, file);
			}
		});
	}

	/**
	 * Tab bar: the page icon rides in the tab's icon slot.
	 * Every markdown leaf — root, left/right sidebar, or popout —
	 * plus the file-properties panel, which represents the page
	 * itself (bugs 23/33: a page docked in the sidebar kept the
	 * native file glyph because only root markdown was stamped,
	 * whatever page was active in the root). Every other sidebar
	 * leaf (backlinks, outline…) also carries view.file = the
	 * active file, and stamping those repeated the page icon
	 * across the right strip (bug 21); a slot we previously
	 * stamped there is restored.
	 */
	private tabIconOriginals = new WeakMap<HTMLElement, Node[]>();

	private scanTabIcons(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			const header = (leaf as unknown as {
				tabHeaderEl?: HTMLElement;
			}).tabHeaderEl;
			if (!header) return;
			// Identity is the view type, not the dock: a markdown
			// page in a sidebar is still that page (bug 33), while
			// a backlink/outline panel dragged into the root area
			// must not be stamped (bug 21 in the root). Deferred
			// leaves may report a placeholder view type; the
			// persisted view state always names the real one.
			const viewType = leaf.getViewState().type
				|| leaf.view.getViewType();
			const isMarkdown = viewType === 'markdown';
			const isFileProps = viewType === 'file-properties';
			// File views (Bases/Canvas/PDF/image/audio/video…)
			// represent their file too: stamp the same file-type
			// glyph the tree/bookmarks show instead of leaving
			// each view's native tab icon to drift apart.
			const isFileView = [
				'bases', 'canvas', 'pdf', 'image', 'audio', 'video',
			].includes(viewType);
			if (!isMarkdown && !isFileProps && !isFileView) {
				const slot = header.querySelector<HTMLElement>(
					'.workspace-tab-header-inner-icon.notia-tab-icon',
				);
				if (slot) {
					this.restoreTabIcon(
						slot,
						(leaf as unknown as {
							getIcon?: () => string;
						}).getIcon?.(),
					);
				}
				return;
			}
			// Which file does this tab represent?
			// Markdown tab wherever it is docked: its own file
			// (view.file, or the persisted state when deferred).
			// File-properties panel: the page it is showing.
			//  - Pinned: always its own file.
			//  - Unpinned + a markdown page is active: the panel
			//    follows that page, so the active file wins — a
			//    deferred panel's persisted state.file is whatever
			//    page it followed last session, and trusting it
			//    left the tab on the native glyph (bugs 24/25).
			//  - Unpinned + the active leaf is NOT markdown
			//    (Bases/Canvas/graph): the panel keeps showing
			//    the last markdown page, so its own file wins.
			//    Taking getActiveFile() unconditionally returned
			//    the .base file here, the md check below bailed,
			//    and the icon was wiped back to the native glyph
			//    while the panel still showed the cover page
			//    (bug 30, reproduced same-composition).
			const ownFile = (): TFile | undefined => {
				const fromView = (leaf.view as unknown as {
					file?: TFile;
				}).file;
				if (fromView instanceof TFile) return fromView;
				const state = leaf.getViewState().state as
					{ file?: string } | undefined;
				const found = state?.file
					? this.app.vault.getAbstractFileByPath(state.file)
					: null;
				return found instanceof TFile ? found : undefined;
			};
			let file: TFile | undefined;
			if (isFileProps) {
				const pinned = (leaf as unknown as {
					pinned?: boolean;
				}).pinned;
				const active = this.app.workspace.getActiveFile();
				file = !pinned && active?.extension === 'md'
					? active
					: ownFile();
			} else {
				file = ownFile();
			}
			if (!(file instanceof TFile)
				|| (!isFileView && file.extension !== 'md')) {
				const slot = header.querySelector<HTMLElement>(
					'.workspace-tab-header-inner-icon.notia-tab-icon',
				);
				if (slot) {
					this.restoreTabIcon(
						slot,
						(leaf as unknown as {
							getIcon?: () => string;
						}).getIcon?.(),
					);
				}
				return;
			}
			const slot = header.querySelector<HTMLElement>(
				'.workspace-tab-header-inner-icon',
			);
			if (!slot) return;
			const icon = this.pageIconFor(file);
			if (isFileProps && !icon.key) {
				// No page icon: the panel keeps its native glyph
				// rather than markdown tabs' file-text fallback.
				if (slot.hasClass('notia-tab-icon')) {
					this.restoreTabIcon(
						slot,
						(leaf as unknown as {
							getIcon?: () => string;
						}).getIcon?.(),
					);
				}
				return;
			}
			// The app re-renders tab icons on title/state changes
			// and on deferred-leaf activation, wiping our content
			// but keeping class+dataset — and it puts its own
			// <svg> back, so "an svg exists" must not count as
			// filled (that left image-icon tabs on the app glyph,
			// and plain pages flipped file-text → native lucide-
			// file on first click, bug 27). Verify our exact
			// content: emoji text, an <img>, or our own default
			// glyph — the same file-text the file list shows.
			const typeIcon = fileTypeIconName(file.extension);
			const filled = icon.text
				? slot.textContent?.includes(icon.text)
				: icon.src
					? !!slot.querySelector('img')
					: slot.hasClass('is-default')
						&& !!slot.querySelector(`svg.lucide-${typeIcon}`);
			if (slot.dataset.notiaIcon === this.iconKeyFor(file)
				&& slot.hasClass('notia-tab-icon') && filled) return;
			if (!slot.hasClass('notia-tab-icon')) {
				// Recapture the native glyph every time we stamp a
				// fresh slot: tab headers get reused across views,
				// and a stale original restores the wrong icon.
				this.tabIconOriginals.set(
					slot,
					Array.from(slot.childNodes)
						.map((node) => node.cloneNode(true)),
				);
			}
			slot.dataset.notiaIcon = this.iconKeyFor(file);
			slot.addClass('notia-tab-icon');
			slot.removeClass('is-default');
			slot.empty();
			if (icon.text) slot.textContent = icon.text;
			else if (icon.src) {
				const img = slot.createEl('img', { cls: 'notia-icon-img' });
				img.src = icon.src;
				img.alt = '';
			} else {
				slot.addClass('is-default');
				setIcon(slot, typeIcon);
			}
		});
	}

	private restoreTabIcon(slot: HTMLElement, iconName?: string): void {
		const original = this.tabIconOriginals.get(slot);
		slot.empty();
		if (original?.length) {
			original.forEach((node) => slot.appendChild(node));
		} else if (iconName) {
			setIcon(slot, iconName);
		}
		slot.removeClass('notia-tab-icon');
		slot.removeClass('is-default');
		delete slot.dataset.notiaIcon;
	}

	/** Restore native tab/bookmark icons (switch off / unload). */
	private clearTabIcons(): void {
		// Pass each leaf's native icon name: after a plugin reload
		// the originals WeakMap is empty while slots still carry
		// our stamp, and restoring without a fallback blanks them.
		const iconBySlot = new Map<HTMLElement, string>();
		this.app.workspace.iterateAllLeaves((leaf) => {
			const header = (leaf as unknown as {
				tabHeaderEl?: HTMLElement;
			}).tabHeaderEl;
			const slot = header?.querySelector<HTMLElement>(
				'.workspace-tab-header-inner-icon',
			);
			const name = (leaf as unknown as {
				getIcon?: () => string;
			}).getIcon?.();
			if (slot && name) iconBySlot.set(slot, name);
		});
		document.querySelectorAll<HTMLElement>('.notia-tab-icon')
			.forEach((slot) => this.restoreTabIcon(
				slot, iconBySlot.get(slot),
			));
		document.querySelectorAll<HTMLElement>('.notia-bookmark-icon')
			.forEach((slot) => {
				slot.empty();
				setIcon(slot, 'file-text');
				slot.removeClass('notia-bookmark-icon');
				delete slot.dataset.notiaIcon;
			});
	}


	// ─── Page cover + icon ───────────────────────────────────────────

	private resolveImageSrc(value: { kind: 'url'; url: string } | { kind: 'vault'; path: string }, file: TFile): string | null {
		if (value.kind === 'url') return value.url;
		const dest = this.resolveImageFile(value, file);
		return dest ? this.app.vault.getResourcePath(dest) : null;
	}

	private resolveImageFile(
		value: { kind: 'vault'; path: string }, file: TFile,
	): TFile | null {
		const dest = this.app.metadataCache.getFirstLinkpathDest(
			value.path, file.path)
			?? this.app.vault.getAbstractFileByPath(value.path);
		return dest instanceof TFile ? dest : null;
	}

	refreshPageHeaders(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			this.refreshLeafHeader(leaf);
		});
	}

	private refreshingHeaders = false;

	/** Synchronous header stamp for observer-driven mode toggles.
	 * Inserting the header mutates the DOM the observer watches, so
	 * guard against re-entry; the inserted header itself matches no
	 * scan kind, so one pass settles. */
	private refreshPageHeadersNow(): void {
		if (this.refreshingHeaders) return;
		this.refreshingHeaders = true;
		try {
			this.refreshPageHeaders();
		} finally {
			this.refreshingHeaders = false;
		}
	}

	private pageHeaderTimers = new WeakMap<HTMLElement, number>();

	/**
	 * Page header (cover / icon / add bar) in EVERY mode container.
	 * A markdown leaf carries two inline titles — one in the editor
	 * (cm-sizer), one in reading view (mod-header) — and stamping
	 * only the first left reading view with no cover or icon at
	 * all. Each title gets its own header right before it.
	 *
	 * With the inline title switched off the title element is
	 * display:none and the properties follow the header directly,
	 * so the header must own its full height (add bar row, icon
	 * row, cover seam): hover actions may never overflow onto the
	 * properties (bug 36). The no-inline-title class lets CSS
	 * tighten the top spacing for that state.
	 */
	private refreshLeafHeader(leaf: WorkspaceLeaf): void {
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		const contentEl = view.contentEl;
		if (contentEl.closest('.canvas-node')) return;
		const file = view.file;
		if (!file || (!this.settings.pageCover && !this.settings.pageIcon)) {
			contentEl.removeClass('notia-has-cover');
			contentEl.querySelectorAll('.notia-page-header')
				.forEach((el) => el.remove());
			return;
		}
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		// Compatible keys (Banners, Pretty Properties…): read liberally
		// via the same key sets that hide the raw property rows.
		const coverPicked = pickField(frontmatter, COVER_KEYS);
		const iconPicked = pickField(frontmatter, ICON_KEYS);
		const cover = parseCoverValue(coverPicked?.value);
		const icon = parseIconValue(iconPicked?.value);
		const coverSrc = cover.kind === 'url' || cover.kind === 'vault'
			? this.resolveImageSrc(cover, file) : null;
		const coverGradient = cover.kind === 'gradient' ? cover.css : null;
		// Generated covers re-render locally from their parameter
		// string; the SVG is only built when the header rebuilds.
		const coverGenerated = cover.kind === 'generated' ? cover : null;
		const hasCover = this.settings.pageCover
			&& (!!coverSrc || !!coverGradient || !!coverGenerated);
		const iconSrc = icon.kind === 'url' || icon.kind === 'vault'
			? this.resolveImageSrc(icon, file) : null;
		const hasIcon = this.settings.pageIcon
			&& (icon.kind === 'text' || !!iconSrc);
		const coverPosition = parseCoverPosition(frontmatter);
		const noTitle = (this.app.vault as unknown as {
			getConfig?: (key: string) => unknown;
		}).getConfig?.('showInlineTitle') === false;
		const signature = `${file.path}|${coverGenerated?.value ?? coverSrc ?? coverGradient ?? ''}|`
			+ `${coverPosition}|${noTitle ? 'notitle' : 'title'}|`
			+ `${icon.kind === 'text' ? icon.text : iconSrc ?? ''}|`
			+ `${this.settings.pageCover ? 'c' : ''}${this.settings.pageIcon ? 'i' : ''}`;
		const titles = Array.from(
			contentEl.querySelectorAll<HTMLElement>('.inline-title'),
		).filter((title) => title.parentElement
			&& !title.closest('.markdown-embed, .canvas-node'));
		if (!titles.length) {
			contentEl.removeClass('notia-has-cover');
			contentEl.querySelectorAll('.notia-page-header')
				.forEach((el) => el.remove());
			return;
		}
		contentEl.toggleClass('notia-has-cover', hasCover);
		for (const title of titles) {
			this.refreshTitleHeader(title, {
				file, contentEl, signature, hasCover, hasIcon, noTitle,
				coverSrc, coverGradient, coverGenerated, coverPosition,
				icon, iconSrc,
			});
		}
		// Orphans: headers stranded by a mode toggle where no title
		// follows them any more.
		contentEl.querySelectorAll<HTMLElement>('.notia-page-header')
			.forEach((header) => {
				if (!header.nextElementSibling?.hasClass('inline-title')) {
					header.remove();
				}
			});
		this.watchCoverSize(contentEl);
	}

	private refreshTitleHeader(
		title: HTMLElement,
		ctx: {
			file: TFile; contentEl: HTMLElement; signature: string;
			hasCover: boolean; hasIcon: boolean; noTitle: boolean;
			coverSrc: string | null; coverGradient: string | null;
			coverGenerated: { params: CoverGenParams } | null;
			coverPosition: number;
			icon: ReturnType<typeof parseIconValue>;
			iconSrc: string | null;
		},
	): void {
		const {
			file, contentEl, signature, hasCover, hasIcon, noTitle,
			coverSrc, coverGradient, coverGenerated, coverPosition,
			icon, iconSrc,
		} = ctx;
		const parent = title.parentElement;
		if (!parent) return;
		const existing = title.previousElementSibling?.hasClass(
			'notia-page-header',
		) ? title.previousElementSibling as HTMLElement : null;
		// Never rebuild under an active reposition drag (a metadata
		// refresh mid-drag would yank the image from the pointer).
		if (existing?.hasClass('is-repositioning')
			&& existing.dataset.file === file.path) return;
		if (existing?.dataset.signature === signature) {
			this.sizeCover(existing, contentEl);
			return;
		}
		existing?.remove();
		const header = parent.createDiv({ cls: 'notia-page-header' });
		header.dataset.signature = signature;
		header.dataset.file = file.path;
		if (noTitle) header.addClass('no-inline-title');
		if (hasCover) {
			header.addClass('has-cover');
			if (coverGradient) {
				const div = header.createDiv({ cls: 'notia-cover is-gradient' });
				div.setAttribute('style', `background: ${coverGradient}`);
				div.setAttribute('title', this.t('changeCover'));
				div.addEventListener('click', () => {
					if (!header.hasClass('is-repositioning')) {
						this.openValueModal(file, 'cover');
					}
				});
			} else if (coverSrc || coverGenerated) {
				const img = header.createEl('img', { cls: 'notia-cover' });
				img.src = coverSrc ?? coverSvgDataUri(
					coverGenerated?.params ?? DEFAULT_COVER_PARAMS,
				);
				img.alt = '';
				img.draggable = false;
				// Generated banners are composed for a centred wide crop;
				// legacy coverPosition values do not shift them off-safe.
				img.setAttribute('style',
					`object-position: 50% ${coverGenerated ? 50 : coverPosition}%`);
				img.setAttribute('title', this.t('changeCover'));
				img.addEventListener('click', () => {
					if (!header.hasClass('is-repositioning')) {
						this.openValueModal(file, 'cover');
					}
				});
				// Broken remote cover: collapse instead of a torn
				// image, and restore the no-cover layout classes
				// (icon seam offset / add bar) with it.
				img.addEventListener('error', () => {
					img.remove();
					header.removeClass('has-cover');
					contentEl.removeClass('notia-has-cover');
					if (!header.hasClass('has-icon')) {
						header.addClass('notia-add-bar');
					}
				});
			}
		}
		if (hasIcon) {
			header.addClass('has-icon');
			const iconEl = header.createEl('button', {
				cls: 'notia-page-icon',
				attr: {
					type: 'button',
					'aria-label': this.t('changeIcon'),
					title: this.t('changeIcon'),
				},
			});
			iconEl.addEventListener('click', () => {
				this.openValueModal(file, 'icon');
			});
			if (icon.kind === 'text') {
				iconEl.textContent = icon.text;
			} else if (iconSrc) {
				const img = iconEl.createEl('img');
				img.src = iconSrc;
				img.alt = '';
				img.addEventListener('error', () => {
					iconEl.remove();
					header.removeClass('has-icon');
					if (!header.hasClass('has-cover')) {
						header.addClass('notia-add-bar');
					}
				});
			}
		}
		// Hover actions: change/remove what exists, add what is missing.
		const actions = header.createDiv({ cls: 'notia-header-actions' });
		const action = (label: string, run: () => void) => {
			const btn = actions.createEl('button', {
				cls: 'notia-add-btn', text: label,
				attr: { type: 'button' },
			});
			btn.addEventListener('click', run);
			return btn;
		};
		if (this.settings.pageIcon) {
			action(this.t(hasIcon ? 'changeIcon' : 'addIcon'),
				() => this.openValueModal(file, 'icon'));
		}
		if (this.settings.pageCover) {
			action(this.t(hasCover ? 'changeCover' : 'addCover'),
				() => this.openValueModal(file, 'cover'));
		}
		// Reposition is a mode, not a plain drag (Notion's model):
		// the cover never moves until this button is pressed, so a
		// casual drag or scroll touch cannot shift it by accident.
		if (coverSrc) {
			const repositionBtn = action(this.t('repositionCover'), () => {
				const img = header.querySelector<HTMLImageElement>('.notia-cover');
				if (img) this.enterCoverReposition(header, img, file, coverPosition);
			});
			repositionBtn.addClass('notia-reposition-btn');
			// No vertical crop, no entry: a wide image in a wide
			// strip has nothing to drag (Notion hides it too).
			const syncReposition = () => {
				const img = header.querySelector<HTMLImageElement>(
					'img.notia-cover');
				if (!img?.naturalWidth) return;
				const rendered = img.clientWidth
					* (img.naturalHeight / img.naturalWidth);
				repositionBtn.toggleClass('notia-btn-hidden',
					rendered - img.clientHeight <= 1);
			};
			const coverImg = header.querySelector<HTMLImageElement>(
				'img.notia-cover');
			coverImg?.addEventListener('load', syncReposition);
			window.setTimeout(syncReposition, 50);
		}
		if (!hasCover && !hasIcon) header.addClass('notia-add-bar');
		parent.insertBefore(header, title);
		this.attachHeaderReveal(title, header);
		this.sizeCover(header, contentEl);
	}

	/**
	 * Reveal the header actions on hover/tap of the title, the
	 * header itself, or — when the inline title is off and there
	 * is no title to hover — the properties block right below it.
	 * Listeners attach once per element and resolve the current
	 * header at event time, so rebuilds never stack duplicates
	 * pointing at a detached header.
	 */
	private attachHeaderReveal(
		title: HTMLElement, header: HTMLElement,
	): void {
		const show = () => {
			header.addClass('is-visible');
			const old = this.pageHeaderTimers.get(header);
			if (old) window.clearTimeout(old);
			this.pageHeaderTimers.set(header, window.setTimeout(() => {
				if (!header.matches(':hover')
					&& !header.contains(header.ownerDocument.activeElement)) {
					header.removeClass('is-visible');
				}
			}, 3500));
		};
		const hide = () => {
			const old = this.pageHeaderTimers.get(header);
			if (old) window.clearTimeout(old);
			header.removeClass('is-visible');
		};
		header.addEventListener('mouseenter', show);
		header.addEventListener('mouseleave', hide);
		const zone = (el: HTMLElement | null) => {
			if (!el || el.dataset.notiaReveal) return;
			el.dataset.notiaReveal = '1';
			const current = () => el.parentElement?.querySelector(
				':scope > .notia-page-header',
			) as HTMLElement | null;
			el.addEventListener('mouseenter', () => {
				const h = current();
				if (h) {
					h.addClass('is-visible');
					const old = this.pageHeaderTimers.get(h);
					if (old) window.clearTimeout(old);
				}
			});
			el.addEventListener('mouseleave', () => {
				current()?.removeClass('is-visible');
			});
			el.addEventListener('click', () => {
				const h = current();
				if (!h) return;
				h.addClass('is-visible');
				const old = this.pageHeaderTimers.get(h);
				if (old) window.clearTimeout(old);
				this.pageHeaderTimers.set(h, window.setTimeout(() => {
					if (!h.matches(':hover')
						&& !h.contains(h.ownerDocument.activeElement)) {
						h.removeClass('is-visible');
					}
				}, 3500));
			});
		};
		zone(title);
		zone(title.parentElement?.querySelector<HTMLElement>(
			':scope > .metadata-container',
		) ?? null);
	}


	/**
	 * Notion-style cover reposition mode: entered only from the
	 * Reposition button, vertical drag, explicit Save / Cancel.
	 * Outside the mode the cover is inert — no accidental drags.
	 */
	private enterCoverReposition(
		header: HTMLElement, img: HTMLImageElement,
		file: TFile, startPosition: number,
	): void {
		if (header.hasClass('is-repositioning')) return;
		header.addClass('is-repositioning');
		let position = startPosition;
		let finished = false;
		const apply = () => img.setAttribute('style',
			`object-position: 50% ${position}%`);
		const hint = header.createDiv({
			cls: 'notia-reposition-hint', text: this.t('dragToReposition'),
		});
		const bar = header.createDiv({ cls: 'notia-reposition-bar' });
		const finish = (save: boolean) => {
			if (finished) return;
			finished = true;
			img.removeEventListener('pointerdown', onPointerDown);
			img.removeEventListener('pointermove', onPointerMove);
			img.removeEventListener('pointerup', endDrag);
			img.removeEventListener('pointercancel', endDrag);
			img.removeEventListener('keydown', onKeyDown);
			header.removeClass('is-repositioning');
			hint.remove();
			bar.remove();
			img.removeAttribute('tabindex');
			if (!save) {
				position = startPosition;
				apply();
				return;
			}
			const saved = Math.round(position);
			if (saved === Math.round(startPosition)) return;
			void this.app.fileManager.processFrontMatter(
				file, (fm: Record<string, unknown>) => {
					for (const key of COVER_POSITION_KEYS) {
						if (key !== 'coverPosition') delete fm[key];
					}
					fm.coverPosition = saved;
				},
			).then(() => {
				this.refreshPageHeaders();
				this.undoNotice(this.t('coverPositionSaved'), async () => {
					await this.app.fileManager.processFrontMatter(
						file, (fm: Record<string, unknown>) => {
							fm.coverPosition = Math.round(startPosition);
						},
					);
					this.refreshPageHeaders();
				});
			})
				.catch(() => {
					position = startPosition;
					apply();
					new Notice(this.t('coverSaveFailed'));
				});
		};
		const barButton = (label: string, save: boolean) => {
			const btn = bar.createEl('button', {
				cls: 'notia-add-btn', text: label,
				attr: { type: 'button' },
			});
			btn.addEventListener('click', (evt) => {
				evt.stopPropagation();
				finish(save);
			});
		};
		barButton(this.t('cancel'), false);
		barButton(this.t('savePosition'), true);
		// Drag: pointer capture so fast moves stay tracked; the
		// image follows the pointer via the overflow geometry.
		let dragStartY: number | null = null;
		let dragStartPosition = position;
		const overflow = (): number => {
			if (!img.naturalWidth || !img.naturalHeight) return 0;
			const rendered = img.clientWidth
				* (img.naturalHeight / img.naturalWidth);
			return rendered - img.clientHeight;
		};
		const onPointerDown = (evt: PointerEvent) => {
			if (!header.hasClass('is-repositioning')) return;
			evt.preventDefault();
			dragStartY = evt.clientY;
			dragStartPosition = position;
			img.setPointerCapture(evt.pointerId);
		};
		const onPointerMove = (evt: PointerEvent) => {
			if (dragStartY === null) return;
			position = coverPositionAfterDrag(
				dragStartPosition, evt.clientY - dragStartY, overflow());
			apply();
		};
		const endDrag = () => { dragStartY = null; };
		// Keyboard: arrows nudge, Enter saves, Esc cancels.
		img.setAttribute('tabindex', '0');
		const onKeyDown = (evt: KeyboardEvent) => {
			if (!header.hasClass('is-repositioning')) return;
			if (evt.key === 'ArrowUp' || evt.key === 'ArrowDown') {
				evt.preventDefault();
				position = coverPositionAfterDrag(
					position, (evt.key === 'ArrowDown' ? 8 : -8) * (evt.shiftKey ? 5 : 1),
					Math.max(overflow(), 800));
				apply();
			} else if (evt.key === 'Enter') {
				evt.preventDefault();
				finish(true);
			} else if (evt.key === 'Escape') {
				evt.preventDefault();
				finish(false);
			}
		};
		img.addEventListener('pointerdown', onPointerDown);
		img.addEventListener('pointermove', onPointerMove);
		img.addEventListener('pointerup', endDrag);
		img.addEventListener('pointercancel', endDrag);
		img.addEventListener('keydown', onKeyDown);
		img.focus();
	}

	/** Cover bleeds to the pane edges minus the scrollbar, so it
	 * never creates horizontal overflow. */
	private sizeCover(header: HTMLElement, contentEl: HTMLElement): void {
		if (!header.hasClass('has-cover')) return;
		const parent = header.parentElement;
		if (!parent) return;
		const pane = contentEl.getBoundingClientRect();
		const box = parent.getBoundingClientRect();
		// clientWidth excludes the vertical scrollbar.
		const width = contentEl.clientWidth || Math.round(pane.width);
		const style = `--notia-cover-w: ${Math.round(width)}px; `
			+ `--notia-cover-x: ${Math.round(pane.left - box.left)}px`;
		if (header.getAttribute('style') !== style) {
			header.setAttribute('style', style);
		}
	}

	private watchCoverSize(contentEl: HTMLElement): void {
		if (typeof ResizeObserver === 'undefined') return;
		// One observer for every pane: disconnecting per leaf
		// left only the last-refreshed pane watched, so split
		// panes kept a stale cover width on resize.
		if (!this.coverObserver) {
			this.coverObserver = new ResizeObserver((entries) => {
				for (const entry of entries) {
					const target = entry.target as HTMLElement;
					const width = Math.round(entry.contentRect.width);
					if (this.coverWidths.get(target) === width) continue;
					this.coverWidths.set(target, width);
					const pane = this.coverParentPane.get(target) ?? target;
					pane.querySelectorAll<HTMLElement>(
						'.notia-page-header.has-cover',
					).forEach((header) => this.sizeCover(header, pane));
				}
			});
		}
		if (!this.coverObserved.has(contentEl)) {
			this.coverObserved.add(contentEl);
			this.coverObserver.observe(contentEl);
		}
		// The cover offset also depends on where its parent sits
		// inside the pane. Toggling readable line length moves
		// the parent without resizing the pane, so watch the
		// parents too or the cover keeps a stale offset.
		contentEl.querySelectorAll<HTMLElement>(
			'.notia-page-header.has-cover',
		).forEach((header) => {
			const parent = header.parentElement;
			if (!parent) return;
			this.coverParentPane.set(parent, contentEl);
			if (!this.coverObserved.has(parent)) {
				this.coverObserved.add(parent);
				this.coverObserver?.observe(parent);
			}
		});
	}

	private openValueModal(file: TFile, field: 'cover' | 'icon'): void {
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const picked = pickField(frontmatter, field === 'cover' ? COVER_KEYS : ICON_KEYS);
		const current = typeof picked?.value === 'string' ? picked.value : '';
		new ValueModal(this.app, this, file, field, current,
			(value) => this.writeField(file, field, value),
			current ? () => this.removeField(file, field) : undefined).open();
	}

	/** SecretStorage exists on Obsidian 1.11.4+; older builds fall
	 * back to a plain field (with a warning in settings). */
	hasSecretStorage(): boolean {
		const app = this.app as unknown as {
			secretStorage?: { getSecret?: unknown };
		};
		return typeof app.secretStorage?.getSecret === 'function';
	}

	autoEmojiConfigured(): boolean {
		const s = this.settings;
		return s.autoEmojiEnabled
			&& !!endpointFor(s.autoEmojiBaseUrl, s.autoEmojiProtocol)
			&& !!s.autoEmojiModel.trim()
			&& (this.hasSecretStorage()
				? !!s.autoEmojiSecretId.trim()
				: !!s.autoEmojiApiKey.trim());
	}

	private resolveApiKey(): string | null {
		const s = this.settings;
		if (this.hasSecretStorage()) {
			if (!s.autoEmojiSecretId.trim()) return null;
			const storage = (this.app as unknown as {
				secretStorage: { getSecret: (id: string) => string | null };
			}).secretStorage;
			try {
				return storage.getSecret(s.autoEmojiSecretId.trim());
			} catch {
				return null;
			}
		}
		return s.autoEmojiApiKey.trim() || null;
	}

	/** Ask the configured model for emoji candidates for a note.
	 * Throws an AutoEmojiErrorKind string on failure. */
	async pickEmojiForFile(file: TFile): Promise<EmojiPick[]> {
		const s = this.settings;
		const endpoint = endpointFor(s.autoEmojiBaseUrl, s.autoEmojiProtocol);
		if (!s.autoEmojiEnabled || !endpoint || !s.autoEmojiModel.trim()) {
			throw new Error('unconfigured');
		}
		const key = this.resolveApiKey();
		if (!key) throw new Error('no-key');
		const cache = this.app.metadataCache.getFileCache(file);
		const body = await this.app.vault.cachedRead(file);
		const state = buildNoteState({
			title: file.basename,
			frontmatter: cache?.frontmatter,
			headings: cache?.headings?.map((h) => h.heading),
			body,
		}, s.autoEmojiScope);
		return this.callEmojiModel(endpoint, key, state);
	}

	/** Settings "Test connection": same call, tiny synthetic note. */
	async testAutoEmoji(): Promise<EmojiPick[]> {
		const s = this.settings;
		const endpoint = endpointFor(s.autoEmojiBaseUrl, s.autoEmojiProtocol);
		if (!endpoint || !s.autoEmojiModel.trim()) {
			throw new Error('unconfigured');
		}
		const key = this.resolveApiKey();
		if (!key) throw new Error('no-key');
		return this.callEmojiModel(endpoint, key,
			{ title: 'Weekly plan and goals' });
	}

	private async callEmojiModel(
		endpoint: string, key: string, state: Record<string, string>,
	): Promise<EmojiPick[]> {
		const s = this.settings;
		const payload = s.autoEmojiProtocol === 'systemone'
			? buildSystemOneBody(state, s.autoEmojiModel.trim())
			: buildOpenAiBody(state, s.autoEmojiModel.trim());
		let response;
		try {
			response = await Promise.race([
				requestUrl({
					url: endpoint,
					method: 'POST',
					contentType: 'application/json',
					headers: { Authorization: `Bearer ${key}` },
					body: JSON.stringify(payload),
					throw: false,
				}),
				new Promise<never>((_, reject) => {
					window.setTimeout(
						() => reject(new Error('timeout')),
						20000,
					);
				}),
			]);
		} catch (err) {
			if (err instanceof Error && err.message === 'timeout') {
				throw err;
			}
			throw new Error('http');
		}
		if (response.status < 200 || response.status >= 300) {
			const kind = classifyHttpStatus(response.status);
			throw new Error(kind === 'http'
				? `http:${response.status}` : kind);
		}
		let json: unknown;
		try {
			json = response.json as unknown;
		} catch {
			throw new Error('empty');
		}
		const picks = s.autoEmojiProtocol === 'systemone'
			? parseSystemOneResponse(json)
			: parseOpenAiResponse(json);
		if (!picks.length) throw new Error('empty');
		return picks;
	}

	autoEmojiErrorText(err: unknown): string {
		const kind = err instanceof Error ? err.message : 'http';
		if (kind === 'no-key') return this.t('autoEmojiErrNoKey');
		if (kind === 'auth') return this.t('autoEmojiErrAuth');
		if (kind === 'rate-limit') return this.t('autoEmojiErrRate');
		if (kind === 'timeout') return this.t('autoEmojiErrTimeout');
		if (kind === 'empty') return this.t('autoEmojiErrEmpty');
		if (kind === 'unconfigured') return this.t('autoEmojiUnconfigured');
		return this.t('autoEmojiErrHttp', {
			status: kind.startsWith('http:')
				? kind.slice(5) : 'network',
		});
	}

	/** Raw frontmatter snapshot of a field (+ cover position),
	 * for undo. Values are whatever the user had, aliases kept. */
	private fieldSnapshot(file: TFile, field: 'cover' | 'icon'):
		{ entries: [string, unknown][] } {
		const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
		const keys = field === 'cover'
			? [...COVER_KEYS, ...COVER_POSITION_KEYS] : [...ICON_KEYS];
		const entries: [string, unknown][] = [];
		if (fm) {
			for (const key of Object.keys(fm)) {
				if (keys.some((known) =>
					known.toLowerCase() === key.toLowerCase())) {
					entries.push([key, fm[key]]);
				}
			}
		}
		return { entries };
	}

	private async restoreField(
		file: TFile, field: 'cover' | 'icon',
		snapshot: { entries: [string, unknown][] },
	): Promise<void> {
		const keys = field === 'cover'
			? [...COVER_KEYS, ...COVER_POSITION_KEYS] : [...ICON_KEYS];
		await this.app.fileManager.processFrontMatter(
			file, (fm: Record<string, unknown>) => {
				for (const key of Object.keys(fm)) {
					if (keys.some((known) =>
						known.toLowerCase() === key.toLowerCase())) {
						delete fm[key];
					}
				}
				for (const [key, value] of snapshot.entries) fm[key] = value;
			},
		);
		this.refreshPageHeaders();
	}

	private async writeField(
		file: TFile, field: 'cover' | 'icon', value: string,
	): Promise<void> {
		const before = this.fieldSnapshot(file, field);
		const hadValue = before.entries.some(([key]) =>
			(field === 'cover' ? COVER_KEYS : ICON_KEYS)
				.some((known) => known.toLowerCase() === key.toLowerCase()));
		await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			// Write the canonical key, drop compatible aliases so
			// the old value cannot shadow the new one.
			for (const key of (field === 'cover' ? COVER_KEYS : ICON_KEYS)) {
				if (key !== field) delete fm[key];
			}
			fm[field] = value;
		});
		this.refreshPageHeaders();
		// Overwriting an existing cover/icon is the irreversible
		// step; offer undo back to the exact previous fields.
		if (hadValue) {
			this.undoNotice(
				this.t(field === 'cover' ? 'coverChanged' : 'iconChanged'),
				() => this.restoreField(file, field, before),
			);
		}
	}

	private async removeField(file: TFile, field: 'cover' | 'icon'): Promise<void> {
		const before = this.fieldSnapshot(file, field);
		await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			// Remove whichever compatible key actually took effect.
			for (const key of (field === 'cover' ? COVER_KEYS : ICON_KEYS)) {
				delete fm[key];
			}
			if (field === 'cover') {
				for (const key of COVER_POSITION_KEYS) delete fm[key];
			}
			for (const key of Object.keys(fm)) {
				if ((field === 'cover' ? COVER_KEYS : ICON_KEYS)
					.some((known) => known.toLowerCase() === key.toLowerCase())) {
					delete fm[key];
				}
			}
		});
		this.refreshPageHeaders();
		this.undoNotice(
			this.t(field === 'cover' ? 'coverRemoved' : 'iconRemoved'),
			() => this.restoreField(file, field, before),
		);
	}

	// ─── Block handles + empty placeholder (CM6) ─────────────────────

	private refreshEditors(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView) {
				const cm = (view.editor as unknown as { cm?: EditorView }).cm;
				cm?.dispatch({});
			}
		});
	}

	private ensureGutter(): HTMLElement {
		if (this.gutterEl) return this.gutterEl;
		const gutter = document.body.createDiv({ cls: 'notia-block-gutter' });
		const grip = gutter.createEl('button', {
			cls: 'notia-block-btn is-grip',
			attr: { 'aria-label': this.t('blockActions'), type: 'button' },
		});
		grip.setAttribute('data-tooltip', this.t('blockDragHint'));
		setIcon(grip, 'grip-vertical');
		grip.addEventListener('mousedown', (evt) => {
			// Menu open: the click toggles it closed, no drag.
			if (this.blockMenuEl) return;
			this.blockDrag?.begin(evt, this.gutterView, this.gutterLine);
		});
		grip.addEventListener('click', (evt) => {
			if (this.blockDrag?.consumeSuppressedClick()) {
				evt.preventDefault();
				evt.stopPropagation();
				return;
			}
			this.openBlockMenu();
		});
		this.gutterEl = gutter;
		return gutter;
	}

	private hideGutter(): void {
		this.gutterEl?.removeClass('is-visible');
		this.gutterLine = -1;
	}

	private showGutterForLine(view: EditorView, lineNumber: number): void {
		// While the block menu is open its target block is frozen;
		// hovering other lines must not retarget the handle.
		if (this.blockMenuEl) return;
		const doc = view.state.doc;
		if (lineNumber < 1 || lineNumber > doc.lines) return this.hideGutter();
		const line = doc.line(lineNumber);
		if (!line.text.trim() || this.inFrontmatter(view, lineNumber)
			|| /^\s*(```|~~~)/.test(line.text)) {
			return this.hideGutter();
		}
		const coords = view.coordsAtPos(line.from);
		if (!coords) return this.hideGutter();
		const gutter = this.ensureGutter();
		this.gutterView = view;
		this.gutterLine = lineNumber;
		this.gutterText = this.blockText(view)?.text ?? '';
		// Widget-rendered blocks (callouts, tables, math, embeds) have
		// no .cm-line: posAtCoords gives their inner source lines, and
		// coordsAtPos on those lines drifts to the widget's far right
		// edge. Anchor the handle to the widget's first line / top-left
		// instead, so the grip stays beside the block.
		let lineEl: Element | null = null;
		try {
			const domNode = view.domAtPos(line.from).node;
			const domEl = domNode.nodeType === 1
				? domNode as Element : domNode.parentElement;
			lineEl = domEl?.closest('.cm-line') ?? null;
		} catch {
			lineEl = null;
		}
		let anchorCoords = coords;
		let isWidget = false;
		let foldLine = line;
		let foldLineNumber = lineNumber;
		if (!lineEl) {
			const block = dragBlockAt(
				buildDragBlocks(doc.toString().split('\n')), lineNumber - 1);
			if (block) {
				const startLine = doc.line(block.start + 1);
				const startCoords = view.coordsAtPos(startLine.from);
				if (startCoords) {
					anchorCoords = startCoords;
					isWidget = true;
					foldLine = startLine;
					foldLineNumber = startLine.number;
				}
			}
		}
		// Anchor to the block's visual start, not the line box:
		// coordsAtPos(line.from) is the content column edge for
		// every line, so a nested list item's handles sat a whole
		// indent (or three) away from its bullet, floating in a
		// blank strip (measured 2026-12-29: gutter right 467,
		// bullet 512, text 522). The first non-space character's
		// coords track the bullet/checkbox/heading text instead.
		const firstNonSpace = line.text.search(/\S/);
		// Headings: the '#' marker's coords sit right of the
		// rendered title (hidden formatting width), which pushed
		// the gutter into the chevron; the line-box edge is the
		// title's visual start there.
		const anchor = isWidget ? anchorCoords
			: /^#{1,6}\s/.test(line.text) ? coords
				: (firstNonSpace > 0
					? view.coordsAtPos(line.from + firstNonSpace) : null) ?? coords;
		// Reserve the fold-indicator zone only on lines that
		// actually have a chevron (heading, list parent, callout):
		// reserving it everywhere left a dead 24px gap on plain
		// paragraphs. The chevron sits ~15–27px left of the
		// bullet/text, so foldable lines keep a 28px zone; other
		// lines hug the block with a 6px gap, Notion-style.
		// Never cross the pane's left edge into a neighbouring
		// pane/sidebar, and never cover text: a narrow margin
		// degrades to the grip button alone, and if even that
		// does not fit, stay hidden (on a phone-width margin
		// that is the honest outcome).
		// The chevron DOM only materialises on hover for some
		// lines (headings measured null at gutter time), so also
		// derive foldability from the text: heading, callout, or
		// a list item whose next non-blank line is more indented.
		const indentOf = (text: string): number =>
			text.match(/^\s*/)?.[0].replace(/\t/g, '    ').length ?? 0;
		let hasChildren = false;
		if (/^\s*([-*+]|\d+[.)])\s/.test(foldLine.text)) {
			for (let i = foldLineNumber + 1; i <= doc.lines; i++) {
				const next = doc.line(i).text;
				if (!next.trim()) continue;
				hasChildren = indentOf(next) > indentOf(foldLine.text);
				break;
			}
		}
		const foldable = !!lineEl?.querySelector('.collapse-indicator')
			|| /^#{1,6}\s/.test(foldLine.text)
			|| /^\s*>\s*\[!/.test(foldLine.text)
			|| hasChildren;
		const btn = Platform.isMobile ? 44 : 24;
		const gap = foldable ? 28 : 6;
		const paneEl = view.dom.closest('.workspace-leaf');
		const paneLeft = paneEl ? this.cachedRect(paneEl).left : 0;
		// One handle only (grip) — the + add-block button is gone.
		const left = anchor.left - btn - gap;
		if (left < paneLeft + 2) return this.hideGutter();
		// Vertically centre on the first line (headings included);
		// tall widget blocks keep the handle at their top edge.
		const top = isWidget
			? anchorCoords.top + 4
			: coords.top + (coords.bottom - coords.top) / 2 - 12;
		gutter.setAttribute('style',
			`position: fixed; left: ${Math.round(left)}px; top: ${Math.round(top)}px`);
		gutter.addClass('is-visible');
	}

	private inFrontmatter(view: EditorView, lineNumber: number): boolean {
		const doc = view.state.doc;
		if (doc.lines < 2 || doc.line(1).text.trim() !== '---') return false;
		for (let i = 2; i <= doc.lines; i++) {
			if (doc.line(i).text.trim() === '---') return lineNumber <= i;
		}
		return false;
	}

	/** Whole block span for handle actions: list items stay single-line
	 * (their children are separate items), while multi-line quoted /
	 * callout blocks move, copy and delete as one unit. */
	private blockBounds(
		lines: readonly string[], lineIndex: number,
	): [number, number] {
		const node = dragBlockAt(buildDragBlocks(lines), lineIndex);
		if (node && !node.isList) return [node.start, node.end];
		return blockRange(lines, lineIndex);
	}

	private blockText(view: EditorView): BlockSnapshot | null {
		if (this.gutterLine < 1) return null;
		return this.blockAtLine(view, this.gutterLine);
	}

	private blockAtLine(
		view: EditorView, lineNumber: number,
	): BlockSnapshot | null {
		const doc = view.state.doc;
		if (lineNumber < 1 || lineNumber > doc.lines) return null;
		const lines = doc.toString().split('\n');
		const [start, end] = this.blockBounds(lines, lineNumber - 1);
		const from = doc.line(start + 1).from;
		const to = doc.line(end + 1).to;
		return {
			text: doc.sliceString(from, to), from, to, startLine: start, endLine: end,
		};
	}

	private indentUnitChars(): string {
		const vault = this.app.vault as unknown as {
			getConfig?: (key: string) => unknown;
		};
		const useTab = vault.getConfig?.('useTab');
		const tabSize = Number(vault.getConfig?.('tabSize')) || 4;
		return useTab ? '\t' : ' '.repeat(Math.max(1, Math.min(8, tabSize)));
	}


	/** Menu actions re-check the block text: if the document changed
	 * under the open handle, act on nothing rather than wrong text. */
	private verifyBlock(
		view: EditorView, block: BlockSnapshot,
	): boolean {
		return view.state.doc.sliceString(block.from, block.to) === block.text
			&& block.text === this.gutterText;
	}

	private moveBlock(
		view: EditorView, block: BlockSnapshot, direction: -1 | 1,
	): void {
		const doc = view.state.doc;
		const lines = doc.toString().split('\n');
		if (lines.slice(block.startLine, block.endLine + 1).join('\n')
			!== block.text) {
			new Notice(this.t('blockChanged'));
			this.hideGutter();
			return;
		}
		const moved = moveBlockStep(
			lines, block.startLine, direction, this.indentUnitChars(),
		);
		if (!moved) return;
		// Diff whole texts: aligning old/new lines by index truncates
		// the tail when the move inserts a blank line.
		const edit = minimalTextEdit(lines.join('\n'), moved.join('\n'));
		if (!edit) return;
		view.dispatch({
			changes: edit,
			userEvent: 'move.block',
		});
		view.focus();
		this.hideGutter();
	}

	/** File backing an editor view, for building markdown links. */
	private fileForView(view: EditorView): TFile | null {
		let found: TFile | null = null;
		this.app.workspace.iterateAllLeaves((leaf) => {
			const v = leaf.view;
			if (v instanceof MarkdownView && v.file
				&& v.contentEl.contains(view.dom)) {
				found = v.file;
			}
		});
		return found ?? this.app.workspace.getActiveViewOfType(MarkdownView)?.file
			?? null;
	}

	/** Existing block id for a block: inline at the end of its last line
	 * or on its own line right after (quotes, tables, code, math). */
	private existingBlockId(
		file: TFile, lines: string[], block: BlockSnapshot,
	): string | null {
		const last = lines[block.endLine] ?? '';
		const inline = /(?:^|[ \t])\^([A-Za-z0-9-]+)[ \t]*$/.exec(last);
		if (inline?.[1]) return inline[1];
		for (let i = block.endLine + 1; i < lines.length; i++) {
			const text = (lines[i] ?? '').trim();
			if (!text) continue;
			const standalone = /^\^([A-Za-z0-9-]+)$/.exec(text);
			if (standalone?.[1]) return standalone[1];
			break;
		}
		const cache = this.app.metadataCache.getFileCache(file);
		const entries = [
			...(cache?.sections ?? []), ...(cache?.listItems ?? []),
		];
		const hit = entries.find((entry) => entry.id
			&& entry.position.start.line === block.startLine);
		return hit?.id ?? null;
	}

	private newBlockId(text: string): string {
		const used = new Set<string>();
		for (const match of text.matchAll(/\^([A-Za-z0-9-]+)/g)) {
			if (match[1]) used.add(match[1]);
		}
		let id = '';
		do {
			id = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
		} while (used.has(id));
		return id;
	}

	/** Copy [[Note#^id]] (or [[Note#Heading]] for headings) to the
	 * clipboard, adding a block id to the note when the block has none. */
	private copyBlockLink(
		view: EditorView, block: BlockSnapshot,
	): void {
		const file = this.fileForView(view);
		if (!file) return;
		const lines = view.state.doc.toString().split('\n');
		if (lines.slice(block.startLine, block.endLine + 1).join('\n')
			!== block.text) {
			new Notice(this.t('blockChanged'));
			this.hideGutter();
			return;
		}
		const heading = headingAnchorText(
			lines.slice(block.startLine, block.endLine + 1),
		);
		const writeLink = (link: string): void => {
			if (!link) return;
			navigator.clipboard.writeText(link)
				.then(() => new Notice(this.t('blockLinkCopied')))
				.catch(() => new Notice(this.t('blockCopyFailed')));
		};
		if (heading !== null) {
			writeLink(this.app.fileManager.generateMarkdownLink(
				file, '', `#${heading}`,
			));
			return;
		}
		let id = this.existingBlockId(file, lines, block);
		if (!id) {
			id = this.newBlockId(view.state.doc.toString());
			const doc = view.state.doc;
			const endPos = doc.line(block.endLine + 1).to;
			const blockLines = lines.slice(block.startLine, block.endLine + 1);
			const insert = blockIdOnOwnLine(blockLines)
				? `\n\n^${id}`
				: `${/\s$/.test(doc.line(block.endLine + 1).text) ? '' : ' '}^${id}`;
			view.dispatch({
				changes: { from: endPos, insert },
				userEvent: 'input',
			});
		}
		writeLink(this.app.fileManager.generateMarkdownLink(
			file, '', `#^${id}`,
		));
	}

	/** Close the block menu and drop every listener it registered. */
	private closeBlockMenu(): void {
		this.blockMenuCleanup?.();
		this.blockMenuCleanup = null;
		this.blockMenuEl?.remove();
		this.blockMenuEl = null;
	}

	/**
	 * Block menu, modelled on the reference layout: quick actions,
	 * a collapsible "Turn into" group (text/headings/lists/quote/
	 * code/math/divider plus a callout submenu with every official
	 * type), colour (submenu), an "Add" group expanded by
	 * default, then select whole block, copy block link and
	 * delete, centred in the viewport. The native
	 * Menu API has no sections or submenus, so this is a small
	 * custom popover styled to match the theme's menus.
	 */
	private openBlockMenu(): void {
		if (this.blockMenuEl) {
			this.closeBlockMenu();
			return;
		}
		const view = this.gutterView;
		if (!view) return;
		const block = this.blockText(view);
		if (!block) {
			new Notice(this.t('blockChanged'));
			this.hideGutter();
			return;
		}
		// Stale handle: say so instead of silently doing nothing.
		const stale = (): boolean => {
			if (this.verifyBlock(view, block)) return false;
			new Notice(this.t('blockChanged'));
			this.hideGutter();
			return true;
		};
		// Snapshot the lines now: opening the menu moves the pointer
		// off the editor and hides the gutter, so actions must never
		// read gutterLine again after this point.
		const lines = view.state.doc.toString().split('\n');
		const blockLines = lines.slice(block.startLine, block.endLine + 1);
		const canUp = !!moveBlockStep(
			lines, block.startLine, -1, this.indentUnitChars(),
		);
		const canDown = !!moveBlockStep(
			lines, block.startLine, 1, this.indentUnitChars(),
		);
		const colorable = blockColorable(blockLines);

		const doc = view.dom.ownerDocument;
		const win = doc.defaultView ?? window;
		// Handle position, captured before anything hides it:
		// the menu anchors to the grip, Notion-style.
		const gripRect = this.gutterEl
			?.querySelector('.notia-block-btn')
			?.getBoundingClientRect();
		const root = doc.body.createDiv({
			cls: 'notia-block-menu',
			attr: { role: 'menu', tabindex: '-1' },
		});
		const panel = root.createDiv({ cls: 'notia-block-menu-panel' });
		const sub = root.createDiv({
			cls: 'notia-block-menu-panel is-submenu',
		});
		sub.hide();
		this.blockMenuEl = root;
		let subKind: 'callout' | 'color' | 'heading' | null = null;
		let subTimer: number | null = null;
		let subAnchor: HTMLElement | null = null;
		let subOpenedAt = 0;
		let subViaHover = false;

		const close = (): void => this.closeBlockMenu();
		const run = (action: () => void): void => {
			close();
			if (!stale()) action();
		};
		/** Replace the block text, offering undo back to the exact
		 * original (conversion and colour are lossy in markers). */
		const replaceBlock = (next: string, label: string): void => {
			if (next === block.text) return;
			view.dispatch({
				changes: { from: block.from, to: block.to, insert: next },
			});
			view.focus();
			this.undoNotice(label, () => {
				const docState = view.state.doc;
				const endPos = block.from + next.length;
				if (docState.sliceString(block.from, endPos) !== next) {
					new Notice(this.t('blockChanged'));
					return;
				}
				view.dispatch({
					changes: { from: block.from, to: endPos, insert: block.text },
				});
				view.focus();
			});
		};

		interface MenuItemOptions {
			icon?: string;
			iconCls?: string;
			label: string;
			shortcut?: string;
			indent?: boolean;
			disabled?: boolean;
			checked?: boolean;
			danger?: boolean;
			submenu?: 'callout' | 'color' | 'heading';
			onClick?: () => void;
		}
		const addItem = (
			parent: HTMLElement, options: MenuItemOptions,
		): HTMLButtonElement => {
			const item = parent.createEl('button', {
				cls: 'notia-block-menu-item'
					+ (options.indent ? ' is-indent' : '')
					+ (options.danger ? ' is-danger' : '')
					+ (options.disabled ? ' is-disabled' : ''),
				attr: {
					type: 'button', role: 'menuitem', tabindex: '-1',
					...(options.disabled
						? { 'aria-disabled': 'true' } : {}),
					...(options.submenu
						? {
							'aria-haspopup': 'menu',
							'aria-expanded': 'false',
						} : {}),
				},
			});
			if (options.icon) {
				const iconEl = item.createSpan({
					cls: 'notia-block-menu-icon'
						+ (options.iconCls ? ` ${options.iconCls}` : ''),
				});
				setIcon(iconEl, options.icon);
			} else if (!options.indent) {
				item.createSpan({ cls: 'notia-block-menu-icon' });
			}
			item.createSpan({
				cls: 'notia-block-menu-label', text: options.label,
			});
			if (options.checked) {
				const check = item.createSpan({
					cls: 'notia-block-menu-check',
				});
				setIcon(check, 'check');
			}
			if (options.shortcut) {
				item.createSpan({
					cls: 'notia-block-menu-shortcut',
					text: options.shortcut,
				});
			}
			if (options.submenu) {
				const chevron = item.createSpan({
					cls: 'notia-block-menu-chevron',
				});
				setIcon(chevron, 'chevron-right');
			}
			if (options.submenu) {
				const kind = options.submenu;
				item.addEventListener('mouseenter', () => {
					if (options.disabled) scheduleCloseSubmenu();
					else openSubmenu(kind, item, true);
				});
				item.addEventListener('click', () => {
					if (options.disabled) return;
					// A touch tap synthesises mouseenter then click:
					// the click must not immediately close what the
					// hover just opened.
					if (subKind === kind && sub.isShown() && subViaHover
						&& Date.now() - subOpenedAt < 500) return;
					if (subKind === kind && sub.isShown()) closeSubmenu();
					else openSubmenu(kind, item);
				});
			} else {
				item.addEventListener('mouseenter', () => {
					scheduleCloseSubmenu();
				});
				item.addEventListener('click', () => {
					if (options.disabled || !options.onClick) return;
					run(options.onClick);
				});
			}
			return item;
		};
		const addSeparator = (parent: HTMLElement): void => {
			parent.createDiv({ cls: 'notia-block-menu-separator' });
		};
		const addSection = (
			parent: HTMLElement, label: string, expanded: boolean,
		): HTMLElement => {
			const header = parent.createEl('button', {
				cls: 'notia-block-menu-section',
				attr: {
					type: 'button', tabindex: '-1',
					'aria-expanded': String(expanded),
				},
			});
			const chevron = header.createSpan({
				cls: 'notia-block-menu-section-chevron',
			});
			setIcon(chevron, expanded ? 'chevron-down' : 'chevron-right');
			header.createSpan({ text: label });
			const body = parent.createDiv({
				cls: 'notia-block-menu-section-body',
			});
			if (!expanded) body.hide();
			header.addEventListener('click', () => {
				const open = !body.isShown();
				body.toggle(open);
				header.setAttribute('aria-expanded', String(open));
				setIcon(chevron, open ? 'chevron-down' : 'chevron-right');
				clampToViewport();
				if (open) {
					body.lastElementChild?.scrollIntoView(
						{ block: 'nearest' });
				}
			});
			header.addEventListener('mouseenter', scheduleCloseSubmenu);
			return body;
		};

		const closeSubmenu = (): void => {
			subKind = null;
			subAnchor?.removeClass('is-submenu-open');
			subAnchor?.setAttribute('aria-expanded', 'false');
			subAnchor = null;
			root.removeClass('has-overlay-submenu');
			sub.hide();
			sub.empty();
		};
		panel.addEventListener('scroll', () => {
			// A flyout submenu is anchored to its row; scrolling
			// the panel away from it closes it instead of drifting.
			if (subKind && !sub.hasClass('is-overlay')) {
				scheduleCloseSubmenu();
			}
		}, { passive: true });
		const scheduleCloseSubmenu = (): void => {
			if (!subKind) return;
			if (subTimer) win.clearTimeout(subTimer);
			subTimer = win.setTimeout(closeSubmenu, 650);
		};
		const cancelCloseSubmenu = (): void => {
			if (subTimer) win.clearTimeout(subTimer);
			subTimer = null;
		};
		panel.addEventListener('mouseleave', scheduleCloseSubmenu);
		sub.addEventListener('mouseenter', cancelCloseSubmenu);
		sub.addEventListener('mouseleave', scheduleCloseSubmenu);

		const calloutLabel = (type: CalloutType): string =>
			this.t(CALLOUT_LABEL_KEYS[type]);
		const openSubmenu = (
			kind: 'callout' | 'color' | 'heading', anchor: HTMLElement,
			viaHover = false,
		): void => {
			cancelCloseSubmenu();
			if (subKind === kind && sub.isShown()) return;
			subAnchor?.removeClass('is-submenu-open');
			subAnchor?.setAttribute('aria-expanded', 'false');
			subKind = kind;
			subAnchor = anchor;
			subOpenedAt = Date.now();
			subViaHover = viaHover;
			anchor.addClass('is-submenu-open');
			anchor.setAttribute('aria-expanded', 'true');
			sub.empty();
			// Narrow screens: the submenu covers the main panel and
			// gets a back row; wide screens it flies out beside it.
			const narrow = win.innerWidth < 720;
			const back = sub.createEl('button', {
				cls: 'notia-block-menu-item is-back',
				attr: { type: 'button', tabindex: '-1' },
			});
			const backIcon = back.createSpan({
				cls: 'notia-block-menu-icon',
			});
			setIcon(backIcon, 'chevron-left');
			back.createSpan({
				cls: 'notia-block-menu-label',
				text: kind === 'callout' ? this.t('turnCallout')
					: kind === 'heading' ? this.t('turnHeading')
					: this.t('blockColor'),
			});
			back.addEventListener('click', closeSubmenu);
			if (kind === 'heading') {
				const current = blockKindOf(blockLines);
				const levels: { kind: BlockKind; label: TranslationKey }[] = [
					{ kind: 'h1', label: 'turnH1' },
					{ kind: 'h2', label: 'turnH2' },
					{ kind: 'h3', label: 'turnH3' },
					{ kind: 'h4', label: 'turnH4' },
					{ kind: 'h5', label: 'turnH5' },
					{ kind: 'h6', label: 'turnH6' },
				];
				for (const level of levels) {
					addItem(sub, {
						indent: true,
						label: this.t(level.label),
						checked: current === level.kind,
						onClick: () => replaceBlock(
							convertBlockLines(blockLines, level.kind).join('\n'),
							`${this.t('blockTurnInto')}: ${this.t(level.label)}`,
						),
					});
				}
			} else if (kind === 'callout') {
				const current = calloutTypeOf(blockLines);
				for (const type of CALLOUT_TYPES) {
					addItem(sub, {
						icon: type.icon,
						iconCls: `notia-callout-icon-${type.id}`,
						label: calloutLabel(type.id),
						checked: current === type.id,
						onClick: () => replaceBlock(
							convertToCallout(blockLines, type.id).join('\n'),
							`${this.t('blockTurnInto')}: ${this.t('turnCallout')}`,
						),
					});
				}
			} else {
				const colorRow = (
					dimension: ColorDimension, labelKey: TranslationKey,
				): void => {
					sub.createDiv({
						cls: 'notia-block-menu-sublabel',
						text: this.t(labelKey),
					});
					const row = sub.createDiv({
						cls: 'notia-block-menu-swatches',
					});
					const current = blockColorOf(blockLines, dimension);
					const swatch = (color: BlockColor | null): void => {
						const btn = row.createEl('button', {
							cls: 'notia-block-menu-swatch'
								+ (current === color ? ' is-active' : '')
								+ (color ? '' : ' is-default'),
							attr: {
								type: 'button', tabindex: '-1',
								'aria-label': `${this.t(labelKey)}: ${color
									? this.t(COLOR_LABEL_KEYS[color])
									: this.t('colorDefault')}`, 
							},
						});
						btn.createSpan({
							cls: 'notia-block-menu-chip'
								+ (color
									? dimension === 'text'
										? ` notia-tc-${color}`
										: ` notia-bg-${color}`
									: ''),
							text: 'A',
						});
						if (current === color) {
							const badge = btn.createSpan({
								cls: 'notia-block-menu-swatch-check',
							});
							setIcon(badge, 'check');
						}
						btn.addEventListener('click', () => {
							run(() => replaceBlock(
								applyBlockColor(
									blockLines, dimension, color,
								).join('\n'),
								this.t('blockColor'),
							));
						});
					};
					swatch(null);
					for (const color of BLOCK_COLORS) swatch(color);
				};
				colorRow('text', 'colorText');
				colorRow('background', 'colorBackground');
			}
			sub.show();
			// Position beside the anchor, flipping/clamping to fit.
			const rootRect = root.getBoundingClientRect();
			const anchorRect = anchor.getBoundingClientRect();
			const width = sub.offsetWidth;
			const height = sub.offsetHeight;
			let left: number;
			let top: number;
			if (narrow) {
				left = 0;
				top = 0;
			} else {
				left = rootRect.width + 4;
				if (rootRect.left + left + width > win.innerWidth - 8) {
					left = -width - 4;
				}
				// Flipping can push past the left edge in a narrow
				// window; clamp inside the viewport either way.
				left = Math.max(
					8 - rootRect.left,
					Math.min(left, win.innerWidth - 8 - rootRect.left - width),
				);
				top = anchorRect.top - rootRect.top - 6;
				top = Math.max(
					0,
					Math.min(top, win.innerHeight - 8 - rootRect.top - height),
				);
			}
			sub.setAttribute('style',
				`left: ${Math.round(left)}px; top: ${Math.round(top)}px`);
			sub.toggleClass('is-overlay', narrow);
			root.toggleClass('has-overlay-submenu', narrow);
		};

		// ── Quick actions ──────────────────────────────────────────
		addItem(panel, {
			icon: 'arrow-up', label: this.t('moveUp'), disabled: !canUp,
			onClick: () => this.moveBlock(view, block, -1),
		});
		addItem(panel, {
			icon: 'arrow-down', label: this.t('moveDown'),
			disabled: !canDown,
			onClick: () => this.moveBlock(view, block, 1),
		});
		addItem(panel, {
			icon: 'copy', label: this.t('blockCopy'),
			onClick: () => {
				view.focus();
				navigator.clipboard.writeText(stripBlockId(block.text))
					.then(() => new Notice(this.t('blockCopied')))
					.catch(() => new Notice(this.t('blockCopyFailed')));
			},
		});
		addSeparator(panel);

		// ── Turn into (expanded by default, Kimi's call; the panel
		// caps at viewport height and scrolls instead) ──
		const turnBody = addSection(
			panel, this.t('turnIntoGroup'), true,
		);
		const insertDivider = (): void => {
			const original = lines.join('\n');
			const nextText = insertDividerBelow(
				lines, block.endLine,
			).join('\n');
			const edit = minimalTextEdit(original, nextText);
			if (!edit) return;
			view.dispatch({ changes: edit });
			view.focus();
			this.undoNotice(this.t('turnDivider'), () => {
				const now = view.state.doc.toString();
				if (now !== nextText) {
					new Notice(this.t('blockChanged'));
					return;
				}
				const back = minimalTextEdit(now, original);
				if (back) view.dispatch({ changes: back });
				view.focus();
			});
		};
		const currentKind = calloutTypeOf(blockLines) !== null
			? null : blockKindOf(blockLines);
		const turnConvert = (
			kind: BlockKind, label: TranslationKey, icon: string,
		): (() => void) => () => addItem(turnBody, {
				icon,
				checked: currentKind === kind,
				label: this.t(label),
				onClick: () => replaceBlock(
					convertBlockLines(blockLines, kind).join('\n'),
					`${this.t('blockTurnInto')}: ${this.t(label)}`,
				),
		});
		const turnItems: (() => void)[] = [
			turnConvert('text', 'turnText', 'text'),
			() => addItem(turnBody, {
				icon: 'heading',
				submenu: 'heading',
				checked: !!currentKind?.startsWith('h'),
				label: this.t('turnHeading'),
			}),
			turnConvert('todo', 'turnTodo', 'check-square'),
			turnConvert('bullet', 'turnBullet', 'list'),
			turnConvert('ordered', 'turnOrdered', 'list-ordered'),
			turnConvert('quote', 'turnQuote', 'quote'),
			turnConvert('code', 'turnCode', 'code'),
			turnConvert('math', 'turnMath', 'sigma'),
			() => addItem(turnBody, {
				icon: 'minus',
				checked: currentKind === 'divider',
				label: this.t('turnDivider'),
				// Insert below, never replace the block.
				onClick: insertDivider,
			}),
			() => addItem(turnBody, {
				icon: 'pencil',
				submenu: 'callout',
				checked: calloutTypeOf(blockLines) !== null,
				label: this.t('turnCallout'),
			}),
		];
		for (const build of turnItems) build();
		addSeparator(panel);

		// ── Colour ─────────────────────────────────────────────────
		addItem(panel, {
			icon: 'paint-roller', label: this.t('blockColor'),
			submenu: 'color', disabled: !colorable,
		});
		addSeparator(panel);

		// ── Add (expanded by default) ──────────────────────────────
		const addBody = addSection(panel, this.t('blockAdd'), true);
		const insertBlank = (where: 'above' | 'below'): void => {
			const next = insertBlankBlock(
				lines, block.startLine, block.endLine, where,
			);
			const newText = next.lines.join('\n');
			const edit = minimalTextEdit(lines.join('\n'), newText);
			if (!edit) return;
			let caret = 0;
			for (let i = 0; i < next.caretLine; i++) {
				caret += (next.lines[i] ?? '').length + 1;
			}
			view.dispatch({
				changes: edit,
				selection: { anchor: caret },
				scrollIntoView: true,
			});
			view.focus();
		};
		addItem(addBody, {
			icon: 'arrow-up-to-line', label: this.t('addAbove'),
			onClick: () => insertBlank('above'),
		});
		addItem(addBody, {
			icon: 'arrow-down-to-line', label: this.t('addBelow'),
			onClick: () => insertBlank('below'),
		});
		addSeparator(panel);

		// ── Select / link / delete ─────────────────────────────────
		addItem(panel, {
			icon: 'text-select', label: this.t('selectBlock'),
			onClick: () => {
				view.dispatch({
					selection: { anchor: block.from, head: block.to },
					scrollIntoView: true,
				});
				view.focus();
			},
		});
		addItem(panel, {
			icon: 'link', label: this.t('copyBlockLink'),
			onClick: () => {
				view.focus();
				this.copyBlockLink(view, block);
			},
		});
		const deleteBlock = (): void => {
			const docState = view.state.doc;
			let to = block.to;
			// Swallow one following blank line so no gap is left.
			if (docState.sliceString(to, to + 2) === '\n\n') to += 2;
			else if (docState.sliceString(to, to + 1) === '\n') to += 1;
			const removed = docState.sliceString(block.from, to);
			view.dispatch({ changes: { from: block.from, to } });
			view.focus();
			this.hideGutter();
			this.undoNotice(this.t('blockDeleted'), () => {
				view.dispatch({
					changes: { from: block.from, insert: removed },
					selection: { anchor: block.from },
				});
				view.focus();
			});
		};
		addItem(panel, {
			icon: 'trash', label: this.t('blockDelete'),
			shortcut: 'Del', danger: true,
			onClick: deleteBlock,
		});

		// ── Placement + dismissal ──────────────────────────────────
		const clampToViewport = (): void => {
			// Notion placement, measured on the real thing: the
			// menu sits left of the handle with its right edge
			// ~12px from the grip, vertically centred on the
			// grip, sliding (never flipping) to keep ~12px from
			// the viewport's top/bottom. Only when the left side
			// has no room does it flip to the grip's right.
			const width = panel.offsetWidth;
			const height = panel.offsetHeight;
			const margin = 12;
			const gap = 12;
			let left: number;
			let top: number;
			if (gripRect && gripRect.width > 0) {
				left = gripRect.left - gap - width;
				if (left < margin) {
					left = gripRect.right + gap;
				}
				left = Math.max(margin,
					Math.min(left, win.innerWidth - margin - width));
				const gripCentre =
					gripRect.top + gripRect.height / 2;
				top = gripCentre - height / 2;
				top = Math.max(margin,
					Math.min(top, win.innerHeight - margin - height));
			} else {
				left = Math.max(margin, (win.innerWidth - width) / 2);
				top = Math.max(margin, (win.innerHeight - height) / 2);
			}
			root.setAttribute('style',
				`left: ${Math.round(left)}px; top: ${Math.round(top)}px`);
		};
		clampToViewport();
		root.focus();

		const onPointerDown = (event: PointerEvent): void => {
			const target = event.target as Element | null;
			if (target?.closest?.('.notia-block-menu')) return;
			// The grip toggles the menu through its click handler.
			if (target?.closest?.('.notia-block-btn')) return;
			close();
		};
		const focusables = (): HTMLButtonElement[] => {
			// While a narrow overlay submenu covers the panel, only
			// its own items are reachable by keyboard.
			const scope = root.hasClass('has-overlay-submenu') ? sub : root;
			return Array.from(scope.querySelectorAll<HTMLButtonElement>(
				'button:not(.is-disabled)',
			)).filter((el) => el.offsetParent !== null);
		};
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				if (subKind) closeSubmenu();
				else {
					close();
					view.focus();
				}
				return;
			}
			// The menu advertises Del: while it is open, Delete and
			// Backspace really delete the block (with undo).
			if (event.key === 'Delete' || event.key === 'Backspace') {
				event.preventDefault();
				event.stopPropagation();
				run(deleteBlock);
				return;
			}
			if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp'
				&& event.key !== 'Tab') return;
			event.preventDefault();
			const items = focusables();
			if (!items.length) return;
			const current = items.indexOf(
				doc.activeElement as HTMLButtonElement,
			);
			const delta = event.key === 'ArrowUp'
				|| (event.key === 'Tab' && event.shiftKey) ? -1 : 1;
			const next = current < 0
				? (delta > 0 ? 0 : items.length - 1)
				: (current + delta + items.length) % items.length;
			items[next]?.focus();
		};
		const onResize = (): void => close();
		const onScroll = (): void => close();
		// Moving diagonally from a submenu row into the submenu
		// crosses neighbouring rows, which schedule a close. While
		// the pointer is in the corridor between panel and
		// submenu, or inside the submenu, cancel that close so
		// the submenu stays up under the pointer.
		const onMouseMoveIntent = (event: MouseEvent): void => {
			if (!subKind || !subTimer
				|| sub.hasClass('is-overlay')) return;
			const subRect = sub.getBoundingClientRect();
			const rootRect = root.getBoundingClientRect();
			const x = event.clientX;
			const y = event.clientY;
			const inSub = x >= subRect.left - 12 && x <= subRect.right + 4
				&& y >= subRect.top - 8 && y <= subRect.bottom + 8;
			const inCorridor = x >= rootRect.right - 2
				&& x <= subRect.left + 12
				&& y >= Math.min(rootRect.top, subRect.top) - 8
				&& y <= Math.max(rootRect.bottom, subRect.bottom) + 8;
			const flippedCorridor = x <= rootRect.left + 2
				&& x >= subRect.right - 12
				&& y >= Math.min(rootRect.top, subRect.top) - 8
				&& y <= Math.max(rootRect.bottom, subRect.bottom) + 8;
			if (inSub || inCorridor || flippedCorridor) {
				cancelCloseSubmenu();
			}
		};
		doc.addEventListener('mousemove', onMouseMoveIntent, true);
		doc.addEventListener('pointerdown', onPointerDown, true);
		doc.addEventListener('keydown', onKeyDown, true);
		win.addEventListener('resize', onResize);
		view.scrollDOM.addEventListener('scroll', onScroll, {
			passive: true,
		});
		this.blockMenuCleanup = () => {
			if (subTimer) win.clearTimeout(subTimer);
			doc.removeEventListener('mousemove', onMouseMoveIntent, true);
			doc.removeEventListener('pointerdown', onPointerDown, true);
			doc.removeEventListener('keydown', onKeyDown, true);
			win.removeEventListener('resize', onResize);
			view.scrollDOM.removeEventListener('scroll', onScroll);
		};
	}

	private blockGutterExtension() {
		return ViewPlugin.define((view) => {
			const eligible = (): boolean => this.settings.blockHandles
				&& !!view.dom.closest('.is-live-preview')
				&& !view.dom.closest('.cm-table-widget')
				&& !view.dom.closest('.canvas-node');
			let moveQueued = false;
			let lastLine = -1;
			let lastY = 0;
			const dragBusy = (): boolean => !!this.blockDrag?.isBusy();
			const onMove = (evt: MouseEvent): void => {
				if (!eligible() || moveQueued || dragBusy()) return;
				// Hysteresis: tiny vertical jitter keeps the same line.
				if (Math.abs(evt.clientY - lastY) < 3 && lastLine > 0) return;
				lastY = evt.clientY;
				moveQueued = true;
				window.requestAnimationFrame(() => {
					moveQueued = false;
					const pos = view.posAtCoords({ x: evt.clientX, y: evt.clientY });
					if (pos === null) return;
					const line = view.state.doc.lineAt(pos);
					lastLine = line.number;
					this.showGutterForLine(view, line.number);
				});
			};
			const onLeave = (): void => {
				if (dragBusy()) return;
				// Keep the gutter while the pointer travels onto it.
				window.setTimeout(() => {
					if (!this.gutterEl?.matches(':hover')) this.hideGutter();
				}, 120);
			};
			const onScroll = (): void => { if (!dragBusy()) this.hideGutter(); };
			view.dom.addEventListener('mousemove', onMove);
			view.dom.addEventListener('mouseleave', onLeave);
			view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
			return {
				update: (update: ViewUpdate): void => {
					if (dragBusy()) return;
					// Touch devices have no hover: follow the caret instead.
					if (Platform.isMobile && update.selectionSet && eligible()) {
						const head = update.state.selection.main.head;
						const line = update.state.doc.lineAt(head);
						this.showGutterForLine(view, line.number);
					}
					if (update.docChanged) this.hideGutter();
				},
				destroy: (): void => {
					view.dom.removeEventListener('mousemove', onMove);
					view.dom.removeEventListener('mouseleave', onLeave);
					view.scrollDOM.removeEventListener('scroll', onScroll);
					this.hideGutter();
				},
			};
		});
	}

	private emptyPlaceholderExtension() {
		const build = (view: EditorView): DecorationSet => {
			if (!this.settings.emptyPlaceholder) return Decoration.none;
			if (!view.dom.closest('.is-live-preview')) return Decoration.none;
			const doc = view.state.doc;
			// Cheap emptiness check: only scan until the first
			// non-frontmatter, non-blank line — never copy the doc.
			let empty = true;
			let inFrontmatter = doc.lines > 1 && doc.line(1).text.trim() === '---';
			for (let i = inFrontmatter ? 2 : 1; i <= doc.lines; i++) {
				const text = doc.line(i).text;
				if (inFrontmatter) {
					if (text.trim() === '---') inFrontmatter = false;
					continue;
				}
				if (text.trim()) { empty = false; break; }
			}
			if (!empty) return Decoration.none;
			const hint = this.t(this.settings.slashMenu
				? 'emptyHint' : 'emptyHintPlain');
			const widget = new class extends WidgetType {
				toDOM(): HTMLElement {
					return createSpan({ cls: 'notia-empty-hint', text: hint });
				}
				ignoreEvent(): boolean { return true; }
			}();
			return Decoration.set([
				Decoration.widget({ widget, side: 1 }).range(doc.length),
			]);
		};
		return ViewPlugin.define((view) => {
			const holder = { decorations: build(view) };
			return {
				get decorations(): DecorationSet { return holder.decorations; },
				update: (update: ViewUpdate): void => {
					// Rebuild on every update so a settings toggle
					// (which dispatches an empty transaction) applies
					// immediately; build() itself is O(first lines).
					holder.decorations = build(update.view);
					void update;
				},
			};
		}, { decorations: (v) => v.decorations });
	}

}

// ─── Cover/icon value modal ──────────────────────────────────────────

/** Small confirm dialog (first-use send disclosure). */
function confirmModal(
	app: App, message: string, okText: string, cancelText: string,
): Promise<boolean> {
	return new Promise((resolve) => {
		let settled = false;
		const done = (value: boolean) => {
			if (settled) return;
			settled = true;
			resolve(value);
		};
		const modal = new Modal(app);
		modal.contentEl.createEl('p', { text: message });
		new Setting(modal.contentEl)
			.addButton((btn) => btn.setButtonText(okText).setCta()
				.onClick(() => { done(true); modal.close(); }))
			.addButton((btn) => btn.setButtonText(cancelText)
				.onClick(() => { done(false); modal.close(); }));
		modal.onClose = () => done(false);
		modal.open();
	});
}

class ValueModal extends Modal {
	constructor(
		app: App,
		private plugin: NotiaPlugin,
		private file: TFile,
		private field: 'cover' | 'icon',
		private current: string,
		private onSubmit: (value: string) => Promise<void>,
		private onRemove?: () => Promise<void>,
	) {
		super(app);
	}

	onOpen(): void {
		const t = (key: TranslationKey) => this.plugin.t(key);
		this.titleEl.setText(t(this.field === 'cover' ? 'coverTitle' : 'iconTitle'));
		this.modalEl.addClass('notia-picker-modal');
		this.modalEl.toggleClass('is-cover', this.field === 'cover');
		if (Platform.isMobile) {
			this.containerEl.addClass('notia-picker-container-phone');
		}
		const { contentEl } = this;
		contentEl.addClass('notia-value-modal');
		const isCover = this.field === 'cover';
		const currentCover = isCover ? parseCoverValue(this.current) : null;
		const currentIcon = !isCover ? parseIconValue(this.current) : null;
		// One write model for every entry point: picking (emoji,
		// gradient, vault image, auto-pick, shuffle, typing, the
		// generator) only sets the pending value and previews it;
		// Apply is the single write, Cancel/Esc write nothing.
		// Raw internal tokens (gradient-…, notia-cover:…) never
		// appear in the input — a preset/generated current value
		// shows as a preview + selected tile, input stays empty.
		const rawTokenCurrent = currentCover?.kind === 'gradient'
			|| currentCover?.kind === 'generated';
		let presetPending: string | null = this.current || null;
		let activeTab: 'presets' | 'make' = currentCover?.kind === 'generated'
			? 'make' : 'presets';
		let genParams: CoverGenParams = currentCover?.kind === 'generated'
			? { ...currentCover.params }
			: {
				...DEFAULT_COVER_PARAMS,
				seed: this.file.basename || DEFAULT_COVER_PARAMS.seed,
			};
		let presetsPane: HTMLElement | null = null;
		let makePane: HTMLElement | null = null;
		let genBuilt = false;
		let submitting = false;
		const tabBtns: HTMLButtonElement[] = [];
		if (isCover) {
			const tabs = contentEl.createDiv({
				cls: 'notia-picker-tabs',
				attr: { role: 'tablist' },
			});
			const makeTab = (
				tab: 'presets' | 'make', label: TranslationKey,
			): void => {
				const btn = tabs.createEl('button', {
					cls: 'notia-picker-tab', text: t(label),
					attr: { type: 'button', role: 'tab' },
				});
				btn.addEventListener('click', () => setTab(tab));
				tabBtns.push(btn);
				btn.dataset.tab = tab;
			};
			makeTab('presets', 'coverTabPresets');
			makeTab('make', 'coverTabMake');
		}
		const scroll = contentEl.createDiv({ cls: 'notia-picker-scroll' });
		if (isCover) {
			presetsPane = scroll.createDiv({ cls: 'notia-picker-pane' });
			makePane = scroll.createDiv({ cls: 'notia-picker-pane' });
		}
		const pane = presetsPane ?? scroll;
		let input: HTMLInputElement | null = null;
		if (!isCover) {
			input = pane.createEl('input', {
				cls: 'notia-modal-input',
				attr: {
					type: 'text',
					placeholder: t('iconDesc'),
					'aria-label': t('iconTitle'),
				},
			});
			input.value = rawTokenCurrent ? '' : this.current;
		}
		let vaultSearch: HTMLInputElement | null = null;
		const preview = pane.createDiv({ cls: 'notia-modal-preview' });
		const error = pane.createDiv({
			cls: 'notia-modal-error',
			attr: { 'aria-live': 'polite' },
		});
		let applyBtn: HTMLButtonElement | null = null;
		let removeBtn: HTMLButtonElement | null = null;
		let cancelBtn: HTMLButtonElement | null = null;

		const pendingValue = (): string | null => activeTab === 'make'
			? serializeGeneratedCover(genParams) : presetPending;
		const syncApply = (): void => {
			if (!applyBtn) return;
			const value = pendingValue();
			applyBtn.disabled = submitting || !value
				|| value === this.current;
		};
		const syncSelection = (): void => {
			pane.querySelectorAll<HTMLElement>('[data-notia-value]')
				.forEach((el) => {
					const selected = el.dataset.notiaValue === presetPending;
					el.toggleClass('is-selected', selected);
					el.setAttribute('aria-pressed', String(selected));
				});
		};
		const renderPreview = (value: string | null): void => {
			preview.empty();
			if (!value) return;
			const parsed = isCover
				? parseCoverValue(value) : parseIconValue(value);
			if (parsed.kind === 'gradient') {
				const div = preview.createDiv({ cls: 'notia-preview-cover' });
				div.setAttribute('style', `background: ${parsed.css}`);
			} else if (parsed.kind === 'generated') {
				const img = preview.createEl('img', {
					cls: 'notia-preview-cover',
				});
				img.src = coverSvgDataUri(parsed.params);
				img.alt = '';
			} else if (parsed.kind === 'url') {
				const img = preview.createEl('img', {
					cls: isCover
						? 'notia-preview-cover' : 'notia-preview-icon-img',
				});
				img.src = parsed.url;
				img.alt = '';
				img.addEventListener('error', () => {
					if (presetPending !== value) return;
					error.setText(t(isCover ? 'invalidCover' : 'invalidIcon'));
					presetPending = null;
					syncApply();
				});
			} else if (parsed.kind === 'vault') {
				const file = this.app.vault
					.getAbstractFileByPath(parsed.path);
				if (file instanceof TFile) {
					const img = preview.createEl('img', {
						cls: isCover
							? 'notia-preview-cover'
							: 'notia-preview-icon-img',
					});
					img.src = this.app.vault.getResourcePath(file);
					img.alt = '';
				}
			} else if (parsed.kind === 'text') {
				preview.createDiv({ cls: 'notia-preview-icon', text: parsed.text });
			}
			if (value === this.current && this.current) {
				preview.createDiv({
					cls: 'notia-current-label', text: t('currentSelection'),
				});
			}
		};
		/** Picking sets pending + preview; nothing is written. */
		const select = (value: string): void => {
			if (submitting) return;
			presetPending = value;
			error.setText('');
			renderPreview(value);
			syncSelection();
			syncApply();
			pane.dispatchEvent(new CustomEvent('notia-pending', {
				detail: value,
			}));
		};
		const setSubmitting = (on: boolean): void => {
			submitting = on;
			for (const btn of [applyBtn, removeBtn, cancelBtn]) {
				if (btn) btn.disabled = on;
			}
			if (applyBtn) applyBtn.setText(t(on ? 'saving' : 'apply'));
			if (!on) syncApply();
		};
		const submit = (value: string): void => {
			if (submitting) return;
			setSubmitting(true);
			error.setText('');
			this.onSubmit(value)
				.then(() => this.close())
				.catch(() => {
					setSubmitting(false);
					error.setText(t('saveFailed'));
				});
		};
		const validateInput = (): boolean => {
			if (!input) return !!presetPending;
			const value = input.value.trim();
			if (!value) {
				// Empty input keeps a tile/preset selection; with
				// no selection there is nothing to apply.
				if (!pane.querySelector('[data-notia-value].is-selected')) {
					presetPending = rawTokenCurrent ? this.current : null;
				}
				error.setText('');
				renderPreview(presetPending);
				syncSelection();
				syncApply();
				return !!presetPending;
			}
			const ok = isCover
				? parseCoverValue(value).kind !== 'invalid'
				: parseIconValue(value).kind !== 'invalid';
			error.setText(ok ? '' : t(isCover ? 'invalidCover' : 'invalidIcon'));
			presetPending = ok ? value : null;
			renderPreview(ok ? value : null);
			syncSelection();
			syncApply();
			return ok;
		};

		if (!isCover) {
			this.buildEmojiPicker(pane, select);
		}

		// Images already in the vault: newest first, searchable,
		// paged — a large vault must not render thousands of tiles
		// or bury recent images behind arbitrary order.
		const allImages = this.app.vault.getFiles()
			.filter((f) => /^(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(f.extension))
			.sort((a, b) => b.stat.mtime - a.stat.mtime
				|| a.path.localeCompare(b.path));
		if (allImages.length || isCover) {
			if (!isCover) {
				pane.createDiv({
					cls: 'notia-picker-label', text: t('vaultImages'),
				});
			}
			const search = pane.createEl('input', {
				cls: 'notia-modal-input notia-vault-search',
				attr: {
					type: 'search',
					placeholder: t('vaultImagesSearch'),
					'aria-label': t('vaultImagesSearch'),
				},
			});
			if (isCover) vaultSearch = search;
			const meta = isCover
				? pane.createDiv({ cls: 'notia-vault-meta' })
				: null;
			const list = pane.createDiv({
				cls: 'notia-vault-images'
					+ (isCover ? ' is-cover' : ' is-icon'),
			});
			const empty = pane.createDiv({
				cls: 'notia-vault-empty is-hidden',
				text: t(allImages.length
					? 'vaultImagesNoResults' : 'vaultImagesEmpty'),
			});
			const moreBtn = pane.createEl('button', {
				cls: 'notia-vault-more', text: t('vaultImagesMore'),
				attr: { type: 'button' },
			});
			const PAGE = 24;
			let shown = 0;
			const filtered = (): TFile[] => {
				const q = search.value.trim().toLowerCase();
				return q
					? allImages.filter((f) =>
						f.path.toLowerCase().includes(q))
					: allImages;
			};
			const renderImages = (reset: boolean): void => {
				const images = filtered();
				if (reset) { list.empty(); shown = 0; }
				for (const file of images.slice(shown, shown + PAGE)) {
					const btn = list.createEl('button', {
						cls: 'notia-vault-image-btn',
						attr: {
							type: 'button',
							'aria-label': file.name,
							'aria-pressed': 'false',
							title: file.path,
						},
					});
					btn.dataset.notiaValue = file.path;
					const img = btn.createEl('img');
					img.src = this.app.vault.getResourcePath(file);
					img.alt = '';
					img.loading = 'lazy';
					btn.addEventListener('click', () => select(file.path));
				}
				shown = Math.min(images.length, shown + PAGE);
				moreBtn.toggleClass('is-hidden', shown >= images.length);
				if (allImages.length === 0) {
					empty.setText(t('vaultImagesEmpty'));
					empty.removeClass('is-hidden');
				} else {
					empty.setText(t('vaultImagesNoResults'));
					empty.toggleClass('is-hidden', images.length > 0);
				}
				list.toggleClass('is-hidden', images.length === 0);
				if (meta) {
					const query = search.value.trim();
					meta.setText(this.plugin.t(query
						? 'vaultImagesMatched' : 'vaultImagesCount',
						{ count: String(images.length) }));
				}
				syncSelection();
			};
			search.addEventListener('input', () => renderImages(true));
			moreBtn.addEventListener('click', () => renderImages(false));
			renderImages(true);
		}

		const setTab = (tab: 'presets' | 'make'): void => {
			activeTab = tab;
			for (const btn of tabBtns) {
				const selected = btn.dataset.tab === tab;
				btn.toggleClass('is-active', selected);
				btn.setAttribute('aria-selected', String(selected));
			}
			presetsPane?.toggleClass('is-hidden', tab !== 'presets');
			makePane?.toggleClass('is-hidden', tab !== 'make');
			if (tab === 'make' && makePane && !genBuilt) {
				genBuilt = true;
				this.genCleanup = this.buildCoverGenerator(
					makePane, genParams,
					(params) => { genParams = params; syncApply(); },
				);
			}
			syncApply();
			scroll.scrollTop = 0;
		};
		// Plain footer, not a Setting row: the app stretches Setting
		// buttons to full width on phones, which shoves remove/cancel
		// off-screen. Same actions, popover layout.
		const footer = contentEl.createDiv({ cls: 'notia-picker-footer' });
		if (this.onRemove) {
			removeBtn = footer.createEl('button', {
				cls: 'notia-remove-btn', text: t('remove'),
				attr: { type: 'button' },
			});
			removeBtn.addEventListener('click', () => {
				if (submitting || !this.onRemove) return;
				setSubmitting(true);
				error.setText('');
				this.onRemove()
					.then(() => this.close())
					.catch(() => {
						setSubmitting(false);
						error.setText(t('saveFailed'));
					});
			});
		}
		cancelBtn = footer.createEl('button', {
			cls: 'notia-cancel-btn', text: t('cancel'),
			attr: { type: 'button' },
		});
		cancelBtn.addEventListener('click', () => {
			if (!submitting) this.close();
		});
		applyBtn = footer.createEl('button', {
			cls: 'notia-apply-btn mod-cta', text: t('apply'),
			attr: { type: 'button' },
		});
		applyBtn.addEventListener('click', () => {
			const value = pendingValue();
			if (value && value !== this.current) submit(value);
		});
		input?.addEventListener('input', () => {
			validateInput();
			pane.dispatchEvent(new CustomEvent('notia-pending', {
				detail: presetPending,
			}));
		});
		input?.addEventListener('keydown', (evt) => {
			if (evt.key !== 'Enter') return;
			evt.preventDefault();
			if (validateInput() && presetPending
				&& presetPending !== this.current) {
				submit(presetPending);
			}
		});
		renderPreview(presetPending);
		syncSelection();
		if (isCover) setTab(activeTab);
		syncApply();
		if (!Platform.isMobile && activeTab === 'presets'
			&& !rawTokenCurrent) {
			window.setTimeout(() => {
				if (isCover) vaultSearch?.focus();
				else input?.focus();
			}, 50);
		}
		// Referenced so the icon parse is not dead code when the
		// current value is a plain emoji (preview covers it).
		void currentIcon;
	}

	private genCleanup: (() => void) | null = null;

	/**
	 * Auto-generated cover: parametric banner generator inside the
	 * picker. Live preview on top, one main action (shuffle), then
	 * style thumbnails and palette dots. Nothing is written until
	 * Apply — this only reports params upward.
	 * Returns a cleanup for timers/frames.
	 */
	private buildCoverGenerator(
		pane: HTMLElement,
		initial: CoverGenParams,
		onChange: (params: CoverGenParams) => void,
	): () => void {
		const t = (key: TranslationKey, vars?: Record<string, string>): string =>
			this.plugin.t(key, vars);
		const win = pane.ownerDocument.defaultView ?? window;
		const params: CoverGenParams = {
			...initial,
			custom: initial.custom ? { ...initial.custom } : null,
		};
		const emit = (): void => onChange(params);
		const styleKeys: Record<CoverStyle, TranslationKey> = {
			hills: 'coverStyleHills', waves: 'coverStyleWaves',
			contour: 'coverStyleContour', arch: 'coverStyleArch',
			night: 'coverStyleNight', dots: 'coverStyleDots',
			ridge: 'coverStyleRidge', blobs: 'coverStyleBlobs',
			gradient: 'coverStyleGradient', grid: 'coverStyleGrid',
			bauhaus: 'coverStyleBauhaus', flow: 'coverStyleFlow',
			plaid: 'coverStylePlaid', terrazzo: 'coverStyleTerrazzo',
			'solid-flat': 'coverStyleSolidFlat',
			'solid-paper': 'coverStyleSolidPaper',
			'solid-grain': 'coverStyleSolidGrain',
			'grad-linear': 'coverStyleGradLinear',
			'grad-radial': 'coverStyleGradRadial',
			'grad-aurora': 'coverStyleGradAurora',
			'grad-beam': 'coverStyleGradBeam',
			'mix-split': 'coverStyleMixSplit',
			'mix-blocks': 'coverStyleMixBlocks',
			'mix-bands': 'coverStyleMixBands',
			'mix-overlap': 'coverStyleMixOverlap',
			layers: 'coverStyleLayers', horizon: 'coverStyleHorizon',
			atlas: 'coverStyleAtlas', louver: 'coverStyleLouver',
			fold: 'coverStyleFold', riso: 'coverStyleRiso',
			brutal: 'coverStyleBrutal', collage: 'coverStyleCollage',
			skyline: 'coverStyleSkyline', grove: 'coverStyleGrove',
		};
		const paletteKeys: Record<string, TranslationKey> = {
			warm: 'coverPaletteWarm', mist: 'coverPaletteMist',
			sea: 'coverPaletteSea', matcha: 'coverPaletteMatcha',
			sakura: 'coverPaletteSakura', night: 'coverPaletteNight',
			terra: 'coverPaletteTerra', lemon: 'coverPaletteLemon',
			grape: 'coverPaletteGrape', ink: 'coverPaletteInk',
			mint: 'coverPaletteMint', dusk: 'coverPaletteDusk',
		};
		const curveLevels = [15, 40, 65, 95] as const;
		const sizeLevels = [65, 90, 120, 155] as const;
		const curveLabels: TranslationKey[] = [
			'coverGenCurveCalm', 'coverGenCurveSoft',
			'coverGenCurveNatural', 'coverGenCurveStrong',
		];
		const sizeLabels: TranslationKey[] = [
			'coverGenSizeSmall', 'coverGenSizeNormal',
			'coverGenSizeLarge', 'coverGenSizeXLarge',
		];
		const transitionLabels: TranslationKey[] = [
			'coverGenCurveSoft', 'coverGenCurveNatural',
			'coverGenClear', 'coverGenBanded',
		];
		const shapeLabels: TranslationKey[] = [
			'coverGenCurveCalm', 'coverGenCurveSoft',
			'coverGenCurveNatural', 'coverGenShapeBold',
		];
		const solidColors = COVER_SOLID_COLORS as readonly string[];
		const newStyleIds = COVER_NEW_GENERATED_STYLES as readonly string[];
		const familyStyles: Record<CoverStyleFamily, readonly CoverStyle[]> = {
			solid: COVER_SOLID_STYLES,
			gradient: COVER_GRADIENT_STYLES,
			mix: COVER_MIX_STYLES,
			generate: [...LEGACY_COVER_STYLES, ...COVER_NEW_GENERATED_STYLES],
		};
		const currentFamily = (): CoverStyleFamily =>
			coverStyleFamily(params.style);
		const nearestIndex = (levels: readonly number[], value: number): number => {
			let best = 0;
			for (let i = 1; i < levels.length; i++) {
				if (Math.abs((levels[i] ?? 0) - value)
					< Math.abs((levels[best] ?? 0) - value)) best = i;
			}
			return best;
		};
		const randomSeed = (): string =>
			String(Math.floor(Math.random() * 999999));
		const pickRandom = <T,>(list: readonly T[]): T =>
			list[Math.floor(Math.random() * list.length)] as T;
		const pickOther = <T,>(list: readonly T[], current: T): T => {
			const others = list.filter((item) => item !== current);
			return pickRandom(others.length ? others : list);
		};

		// Live preview. Drag the artwork to move the sun / moon or the
		// pattern; gradient and mix families move their composition.
		const previewWrap = pane.createDiv({ cls: 'notia-gen-preview' });
		const previewImg = previewWrap.createEl('img', {
			cls: 'notia-gen-preview-img',
			attr: {
				alt: '', 'aria-label': t('coverGenPreview'),
				draggable: 'false',
			},
		});
		const hintEl = pane.createDiv({ cls: 'notia-gen-orb-hint' });
		let raf = 0;
		const renderPreviewNow = (): void => {
			previewImg.src = coverSvgDataUri(params);
		};
		const renderPreview = (): void => {
			if (raf) return;
			raf = win.requestAnimationFrame(() => {
				raf = 0;
				renderPreviewNow();
			});
		};

		type DragMode = 'orb' | 'pattern' | 'none';
		const dragMode = (): DragMode => {
			const family = currentFamily();
			if (family === 'solid') return 'none';
			if (family === 'gradient' || family === 'mix') return 'pattern';
			return params.orb && coverStyleHasOrb(params.style)
				? 'orb' : 'pattern';
		};
		const syncDragUi = (): void => {
			const family = currentFamily();
			const mode = dragMode();
			const hint = t(family === 'solid'
				? 'coverGenSolidHint' : 'coverGenDragHint');
			const draggable = mode !== 'none';
			previewWrap.toggleClass('is-draggable', draggable);
			if (draggable) {
				previewWrap.setAttribute('tabindex', '0');
				previewWrap.setAttribute('aria-label', hint);
			} else {
				previewWrap.removeAttribute('tabindex');
				previewWrap.removeAttribute('aria-label');
			}
			hintEl.setText(hint);
			hintEl.removeClass('is-hidden');
		};
		let activePointer: number | null = null;
		let patternStart: {
			x: number; y: number; shiftX: number; shiftY: number;
		} | null = null;
		const setOrbFromPointer = (ev: PointerEvent): void => {
			const rect = previewWrap.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return;
			const px = Math.min(1, Math.max(
				0, (ev.clientX - rect.left) / rect.width,
			));
			const py = Math.min(1, Math.max(
				0, (ev.clientY - rect.top) / rect.height,
			));
			params.orbX = Math.round(px * 100);
			params.orbY = Math.round(py * 100);
			emit();
			renderPreview();
		};
		const movePatternFromPointer = (ev: PointerEvent): void => {
			const start = patternStart;
			const rect = previewWrap.getBoundingClientRect();
			if (!start || rect.width <= 0 || rect.height <= 0) return;
			const dx = (ev.clientX - start.x) / rect.width;
			const dy = (ev.clientY - start.y) / rect.height;
			params.shiftX = Math.min(50, Math.max(
				-50, Math.round(start.shiftX + dx * 120),
			));
			params.shiftY = Math.min(50, Math.max(
				-50, Math.round(start.shiftY + dy * 120),
			));
			emit();
			renderPreview();
		};
		previewWrap.addEventListener('pointerdown', (ev) => {
			if (ev.button !== 0) return;
			const mode = dragMode();
			if (mode === 'none') return;
			ev.preventDefault();
			activePointer = ev.pointerId;
			previewWrap.addClass('is-dragging');
			try {
				previewWrap.setPointerCapture?.(ev.pointerId);
			} catch {
				// Synthetic pointers may not be capturable.
			}
			if (mode === 'orb') {
				setOrbFromPointer(ev);
			} else {
				patternStart = {
					x: ev.clientX, y: ev.clientY,
					shiftX: params.shiftX, shiftY: params.shiftY,
				};
			}
		});
		previewWrap.addEventListener('pointermove', (ev) => {
			if (activePointer !== ev.pointerId) return;
			ev.preventDefault();
			if (dragMode() === 'orb') setOrbFromPointer(ev);
			else movePatternFromPointer(ev);
		});
		const endPreviewDrag = (ev: PointerEvent): void => {
			if (activePointer !== ev.pointerId) return;
			activePointer = null;
			patternStart = null;
			previewWrap.removeClass('is-dragging');
			try {
				previewWrap.releasePointerCapture?.(ev.pointerId);
			} catch {
				// Capture may already be gone.
			}
			// Land the final frame now (the last rAF may still be queued).
			if (raf) {
				win.cancelAnimationFrame(raf);
				raf = 0;
			}
			renderPreviewNow();
		};
		previewWrap.addEventListener('pointerup', endPreviewDrag);
		previewWrap.addEventListener('pointercancel', endPreviewDrag);
		previewWrap.addEventListener('keydown', (ev) => {
			const mode = dragMode();
			if (mode === 'none') return;
			const step = ev.shiftKey ? 10 : 3;
			let dx = 0;
			let dy = 0;
			if (ev.key === 'ArrowLeft') dx = -step;
			else if (ev.key === 'ArrowRight') dx = step;
			else if (ev.key === 'ArrowUp') dy = -step;
			else if (ev.key === 'ArrowDown') dy = step;
			if (!dx && !dy) return;
			ev.preventDefault();
			if (mode === 'orb') {
				if (dx) {
					const baseX = params.orbX >= 0 ? params.orbX : 60;
					params.orbX = Math.min(100, Math.max(0, baseX + dx));
				}
				if (dy) {
					const baseY = params.orbY >= 0 ? params.orbY : 40;
					params.orbY = Math.min(100, Math.max(0, baseY + dy));
				}
			} else {
				params.shiftX = Math.min(50, Math.max(-50, params.shiftX + dx));
				params.shiftY = Math.min(50, Math.max(-50, params.shiftY + dy));
			}
			emit();
			renderPreviewNow();
		});

		// Two random actions: cross-family "Random all" and in-family
		// "Same type" (keeps the family, re-rolls style/colour/params).
		const randomRow = pane.createDiv({ cls: 'notia-gen-random' });
		const randomAnyBtn = randomRow.createEl('button', {
			cls: 'notia-gen-shuffle',
			attr: {
				type: 'button',
				'aria-label': t('coverGenRandomAny'),
				title: t('coverGenRandomAny'),
			},
		});
		setIcon(randomAnyBtn.createSpan({ cls: 'notia-gen-btn-icon' }), 'shuffle');
		randomAnyBtn.createSpan({ text: t('coverGenRandomAny') });
		const randomSameBtn = randomRow.createEl('button', {
			cls: 'notia-gen-shuffle',
			attr: {
				type: 'button',
				'aria-label': t('coverGenRandomSame'),
				title: t('coverGenRandomSame'),
			},
		});
		setIcon(randomSameBtn.createSpan({ cls: 'notia-gen-btn-icon' }), 'refresh-cw');
		randomSameBtn.createSpan({ text: t('coverGenRandomSame') });
		pane.createDiv({
			cls: 'notia-gen-random-hint', text: t('coverGenRandomHint'),
		});

		// Style family cards.
		pane.createDiv({ cls: 'notia-picker-label', text: t('coverGenType') });
		const typeRow = pane.createDiv({ cls: 'notia-gen-types' });
		const typeDefs: Array<{
			family: CoverStyleFamily;
			label: TranslationKey;
			sub: TranslationKey;
			sample: Partial<CoverGenParams>;
		}> = [
			{
				family: 'solid', label: 'coverTypeSolid',
				sub: 'coverTypeSolidSub',
				sample: { style: 'solid-paper', palette: 'warm', color: '#d96f32' },
			},
			{
				family: 'gradient', label: 'coverTypeGradient',
				sub: 'coverTypeGradientSub',
				sample: { style: 'grad-aurora', palette: 'dusk', amp: 40, scale: 90 },
			},
			{
				family: 'mix', label: 'coverTypeMix',
				sub: 'coverTypeMixSub',
				sample: {
					style: 'mix-blocks', palette: 'sea', amp: 40, scale: 90, colors: 3,
				},
			},
			{
				family: 'generate', label: 'coverTypeGenerate',
				sub: 'coverTypeGenerateSub',
				sample: { style: 'hills', palette: 'mist', amp: 65, scale: 120 },
			},
		];
		const typeBtns: Array<{
			family: CoverStyleFamily; btn: HTMLButtonElement;
		}> = [];
		for (const def of typeDefs) {
			const btn = typeRow.createEl('button', {
				cls: 'notia-gen-type-btn',
				attr: {
					type: 'button',
					'aria-pressed': 'false',
					title: `${t(def.label)} — ${t(def.sub)}`,
				},
			});
			const img = btn.createEl('img', {
				cls: 'notia-gen-type-thumb',
				attr: { alt: '', draggable: 'false' },
			});
			img.src = coverSwatchDataUri({
				...params,
				...def.sample,
				seed: `type-${def.family}`,
				pos: 'none', font: 'sans', tcolor: 'auto',
				tsize: 64, tspace: 2, pill: false, shadow: true,
				title: '', sub: '', grain: false, vignette: false,
				shiftX: 0, shiftY: 0, orbX: -1, orbY: -1, orb: true,
			});
			btn.createSpan({
				cls: 'notia-gen-type-name', text: t(def.label),
			});
			btn.createSpan({
				cls: 'notia-gen-type-sub', text: t(def.sub),
			});
			btn.addEventListener('click', () => selectFamily(def.family));
			typeBtns.push({ family: def.family, btn });
		}

		// Style / texture grid (rebuilt per family).
		const styleLabelEl = pane.createDiv({ cls: 'notia-picker-label' });
		const styleRow = pane.createDiv({ cls: 'notia-gen-styles' });
		const styleBtns = new Map<CoverStyle, HTMLButtonElement>();
		const styleThumbs = new Map<CoverStyle, HTMLImageElement>();

		// Palette row (adapts to the active family).
		const paletteSection = pane.createDiv({
			cls: 'notia-gen-palette-section',
		});
		const paletteLabel = paletteSection.createDiv({
			cls: 'notia-picker-label',
		});
		const paletteRow = paletteSection.createDiv({
			cls: 'notia-gen-palettes',
		});
		const paletteBtns = new Map<string, HTMLButtonElement>();

		// Distinct solid colours (replaces the palette row in solid).
		const solidSection = pane.createDiv({
			cls: 'notia-gen-solid-section',
		});
		solidSection.createDiv({
			cls: 'notia-picker-label', text: t('coverGenColor'),
		});
		const solidRow = solidSection.createDiv({
			cls: 'notia-gen-colors',
		});
		const solidBtns = new Map<string, HTMLButtonElement>();

		// Mix colour count (2 or 3).
		const countRow = pane.createDiv({ cls: 'notia-gen-count-row' });
		countRow.createSpan({
			cls: 'notia-gen-count-label', text: t('coverGenColorCount'),
		});
		const countSeg = countRow.createDiv({
			cls: 'notia-gen-count-seg', attr: { role: 'group' },
		});
		const countBtns: Array<{ count: 2 | 3; btn: HTMLButtonElement }> = [];
		for (const count of [2, 3] as const) {
			const btn = countSeg.createEl('button', {
				cls: 'notia-gen-count-btn',
				text: t(count === 2 ? 'coverGenColorTwo' : 'coverGenColorThree'),
				attr: { type: 'button', 'aria-pressed': 'false' },
			});
			btn.addEventListener('click', () => {
				if (params.colors === count) return;
				params.colors = count;
				syncCountActive();
				renderPaletteSection();
				renderStyleThumbsNow();
				renderTuneRows();
				emit();
				renderPreview();
			});
			countBtns.push({ count, btn });
		}

		const tuneWrap = pane.createDiv({ cls: 'notia-gen-tune' });
		interface TuneRow {
			key: 'amp' | 'scale';
			levels: readonly number[];
			btns: HTMLButtonElement[];
		}
		let tuneRows: TuneRow[] = [];

		const paletteDotBackground = (
			palette: CoverPalette, family: CoverStyleFamily,
		): string => {
			if (family === 'gradient') {
				const ramp = coverPaletteRamp(palette);
				return 'linear-gradient(135deg, ' + ramp.map((col, i) =>
					`${col} ${Math.round(i / Math.max(1, ramp.length - 1) * 100)}%`).join(', ') + ')';
			}
			if (family === 'mix') {
				const cols = coverMixColors(palette, params.colors);
				return 'linear-gradient(135deg, ' + cols.map((col, i) =>
					`${col} ${Math.round(i / cols.length * 100)}% ${Math.round((i + 1) / cols.length * 100)}%`).join(', ') + ')';
			}
			return `linear-gradient(135deg, ${palette.bg} 0 34%, `
				+ `${palette.c[1]} 34% 67%, ${palette.c[3]} 67% 100%)`;
		};

		const styleThumbParams = (style: CoverStyle): CoverGenParams => {
			const family = currentFamily();
			const base: CoverGenParams = {
				...params,
				style,
				seed: `style-thumb-${style}`,
				pos: 'none', title: '', sub: '',
				grain: false, vignette: false,
				shiftX: 0, shiftY: 0, orbX: -1, orbY: -1,
			};
			if (family === 'generate') {
				base.amp = 65;
				base.scale = 120;
			} else if (family !== 'solid') {
				base.amp = 40;
				base.scale = 90;
			}
			return base;
		};
		const renderStyleThumbsNow = (): void => {
			for (const [style, img] of styleThumbs) {
				img.src = coverSwatchDataUri(styleThumbParams(style));
			}
		};
		const syncStyleActive = (): void => {
			for (const [style, btn] of styleBtns) {
				const active = style === params.style;
				btn.setAttribute('aria-pressed', String(active));
				btn.toggleClass('is-active', active);
			}
		};
		const renderStyleGrid = (): void => {
			const family = currentFamily();
			styleRow.empty();
			styleBtns.clear();
			styleThumbs.clear();
			styleRow.toggleClass('is-many', family === 'generate');
			styleRow.toggleClass('is-fourth', family !== 'generate');
			styleLabelEl.setText(t(family === 'solid'
				? 'coverGenTexture' : 'coverGenStyle'));
			for (const style of familyStyles[family]) {
				const btn = styleRow.createEl('button', {
					cls: 'notia-gen-style-btn',
					attr: { type: 'button', 'aria-pressed': 'false' },
				});
				if (newStyleIds.includes(style)) btn.addClass('is-new');
				const img = btn.createEl('img', {
					cls: 'notia-gen-style-thumb',
					attr: { alt: '', draggable: 'false' },
				});
				btn.createSpan({
					cls: 'notia-gen-style-name', text: t(styleKeys[style]),
				});
				btn.toggleClass('is-active', style === params.style);
				btn.setAttribute('aria-pressed', String(style === params.style));
				btn.addEventListener('click', () => {
					if (params.style === style) return;
					params.style = style;
					params.shiftX = 0;
					params.shiftY = 0;
					params.orbX = -1;
					params.orbY = -1;
					syncStyleActive();
					syncDragUi();
					renderTuneRows();
					emit();
					renderPreview();
				});
				styleBtns.set(style, btn);
				styleThumbs.set(style, img);
			}
			renderStyleThumbsNow();
		};

		const syncTypeActive = (): void => {
			const family = currentFamily();
			for (const { family: fam, btn } of typeBtns) {
				const active = fam === family;
				btn.setAttribute('aria-pressed', String(active));
				btn.toggleClass('is-active', active);
			}
		};
		const syncPaletteActive = (): void => {
			for (const [id, btn] of paletteBtns) {
				const active = id === params.palette;
				btn.setAttribute('aria-pressed', String(active));
				btn.toggleClass('is-active', active);
			}
		};
		const renderPaletteSection = (): void => {
			const family = currentFamily();
			paletteRow.empty();
			paletteBtns.clear();
			if (family === 'solid') {
				paletteSection.addClass('is-hidden');
				return;
			}
			paletteSection.removeClass('is-hidden');
			paletteLabel.setText(family === 'gradient'
				? t('coverGenGradientPalette')
				: (family === 'mix'
					? t('coverGenMixPalette', { count: String(params.colors) })
					: t('coverGenPalette')));
			for (const palette of COVER_PALETTES) {
				const name = t(paletteKeys[palette.id] ?? 'coverGenPalette');
				const btn = paletteRow.createEl('button', {
					cls: 'notia-gen-palette-btn',
					attr: {
						type: 'button', 'aria-pressed': 'false',
						'aria-label': name, title: name,
					},
				});
				btn.setAttribute('style',
					`background: ${paletteDotBackground(palette, family)}`);
				const active = palette.id === params.palette;
				btn.toggleClass('is-active', active);
				btn.setAttribute('aria-pressed', String(active));
				btn.addEventListener('click', () => {
					if (params.palette === palette.id && !params.custom) return;
					params.palette = palette.id;
					params.custom = null;
					syncPaletteActive();
					renderStyleThumbsNow();
					renderTuneRows();
					emit();
					renderPreview();
				});
				paletteBtns.set(palette.id, btn);
			}
		};

		const syncSolidActive = (): void => {
			for (const [color, btn] of solidBtns) {
				const active = color === params.color;
				btn.setAttribute('aria-pressed', String(active));
				btn.toggleClass('is-active', active);
			}
		};
		const renderSolidSection = (): void => {
			if (currentFamily() !== 'solid') {
				solidSection.addClass('is-hidden');
				return;
			}
			solidSection.removeClass('is-hidden');
			solidRow.empty();
			solidBtns.clear();
			for (const color of solidColors) {
				const btn = solidRow.createEl('button', {
					cls: 'notia-gen-color-btn',
					attr: {
						type: 'button', 'aria-label': color, title: color,
						'aria-pressed': String(color === params.color),
					},
				});
				btn.setAttribute('style', `background: ${color}`);
				btn.toggleClass('is-active', color === params.color);
				btn.addEventListener('click', () => {
					if (params.color === color) return;
					params.color = color;
					syncSolidActive();
					renderStyleThumbsNow();
					emit();
					renderPreview();
				});
				solidBtns.set(color, btn);
			}
		};

		const syncCountActive = (): void => {
			countRow.toggleClass('is-hidden', currentFamily() !== 'mix');
			for (const { count, btn } of countBtns) {
				const active = count === params.colors;
				btn.setAttribute('aria-pressed', String(active));
				btn.toggleClass('is-active', active);
			}
		};

		const tuneRowSpecs = (family: CoverStyleFamily): Array<{
			key: 'amp' | 'scale'; label: TranslationKey;
			labels: TranslationKey[]; levels: readonly number[];
		}> => {
			if (family === 'gradient') {
				return [
					{
						key: 'amp', label: 'coverGenTransition',
						labels: transitionLabels, levels: curveLevels,
					},
					{
						key: 'scale', label: 'coverGenRange',
						labels: sizeLabels, levels: sizeLevels,
					},
				];
			}
			if (family === 'mix') {
				return [
					{
						key: 'amp', label: 'coverGenShape',
						labels: shapeLabels, levels: curveLevels,
					},
					{
						key: 'scale', label: 'coverGenSize',
						labels: sizeLabels, levels: sizeLevels,
					},
				];
			}
			return [
				{
					key: 'amp', label: 'coverGenCurve',
					labels: curveLabels, levels: curveLevels,
				},
				{
					key: 'scale', label: 'coverGenSize',
					labels: sizeLabels, levels: sizeLevels,
				},
			];
		};
		const syncTuneActive = (): void => {
			for (const row of tuneRows) {
				const current = row.key === 'amp' ? params.amp : params.scale;
				const activeIdx = nearestIndex(row.levels, current);
				row.btns.forEach((btn, index) => {
					const active = index === activeIdx;
					btn.setAttribute('aria-pressed', String(active));
					btn.toggleClass('is-active', active);
				});
			}
		};
		const renderTuneRows = (): void => {
			const family = currentFamily();
			tuneWrap.empty();
			tuneRows = [];
			if (family === 'solid') {
				tuneWrap.addClass('is-hidden');
				return;
			}
			tuneWrap.removeClass('is-hidden');
			for (const spec of tuneRowSpecs(family)) {
				const row = tuneWrap.createDiv({
					cls: 'notia-gen-tune-row',
				});
				row.createDiv({
					cls: 'notia-gen-tune-label', text: t(spec.label),
				});
				const opts = row.createDiv({
					cls: 'notia-gen-tune-options',
				});
				const btns: HTMLButtonElement[] = [];
				spec.labels.forEach((labelKey, index) => {
					const btn = opts.createEl('button', {
						cls: 'notia-gen-tune-btn',
						attr: {
							type: 'button', 'aria-pressed': 'false',
							'aria-label': `${t(spec.label)}: ${t(labelKey)}`,
							title: t(labelKey),
						},
					});
					const img = btn.createEl('img', {
						cls: 'notia-gen-tune-thumb',
						attr: { alt: '', draggable: 'false' },
					});
					const swParams: CoverGenParams = {
						...params,
						orb: coverStyleHasOrb(params.style) ? params.orb : false,
						orbX: -1, orbY: -1,
						shiftX: 0, shiftY: 0, pos: 'none',
						title: '', sub: '', grain: false, vignette: false,
					};
					if (spec.key === 'amp') {
						swParams.amp = spec.levels[index] ?? params.amp;
					} else {
						swParams.scale = spec.levels[index] ?? params.scale;
					}
					img.src = coverSwatchDataUri(swParams);
					btn.createSpan({
						cls: 'notia-gen-tune-name', text: t(labelKey),
					});
					btn.addEventListener('click', () => {
						if (spec.key === 'amp') {
							params.amp = spec.levels[index] ?? params.amp;
						} else {
							params.scale = spec.levels[index] ?? params.scale;
						}
						syncTuneActive();
						emit();
						renderPreview();
					});
					btns.push(btn);
				});
				tuneRows.push({ key: spec.key, levels: spec.levels, btns });
			}
			syncTuneActive();
		};

		function selectFamily(family: CoverStyleFamily): void {
			if (currentFamily() === family) return;
			const styles = familyStyles[family];
			params.style = styles[0] ?? params.style;
			params.shiftX = 0;
			params.shiftY = 0;
			params.orbX = -1;
			params.orbY = -1;
			syncTypeActive();
			renderStyleGrid();
			renderPaletteSection();
			renderSolidSection();
			syncCountActive();
			renderTuneRows();
			syncDragUi();
			emit();
			renderPreviewNow();
		}

		const randomizeInFamily = (
			family: CoverStyleFamily, avoidCurrent: boolean,
		): void => {
			const styles = familyStyles[family];
			params.style = avoidCurrent
				? pickOther(styles, params.style)
				: pickRandom(styles);
			params.seed = randomSeed();
			params.shiftX = 0;
			params.shiftY = 0;
			params.orbX = -1;
			params.orbY = -1;
			if (family === 'solid') {
				params.color = avoidCurrent
					? pickOther(solidColors, params.color)
					: pickRandom(solidColors);
				return;
			}
			const paletteIds = COVER_PALETTES.map((palette) => palette.id);
			params.palette = avoidCurrent
				? pickOther(paletteIds, params.palette)
				: pickRandom(paletteIds);
			params.custom = null;
			params.amp = pickRandom(curveLevels);
			params.scale = pickRandom(sizeLevels);
			params.density = 2 + Math.floor(Math.random() * 9);
			if (family === 'mix') {
				params.colors = avoidCurrent
					? (params.colors === 2 ? 3 : 2)
					: pickRandom([2, 3] as const);
			}
		};
		const refreshAfterRandom = (familyChanged: boolean): void => {
			if (familyChanged) {
				syncTypeActive();
				renderStyleGrid();
				renderPaletteSection();
				renderSolidSection();
			} else {
				syncStyleActive();
				renderStyleThumbsNow();
				renderPaletteSection();
				renderSolidSection();
			}
			syncCountActive();
			renderTuneRows();
			syncDragUi();
			emit();
			renderPreviewNow();
		};
		randomAnyBtn.addEventListener('click', () => {
			const families: CoverStyleFamily[] = [
				'solid', 'gradient', 'mix', 'generate',
			];
			const before = currentFamily();
			const next = pickRandom(families);
			randomizeInFamily(next, false);
			refreshAfterRandom(next !== before);
		});
		randomSameBtn.addEventListener('click', () => {
			const family = currentFamily();
			randomizeInFamily(family, true);
			refreshAfterRandom(false);
		});

		syncTypeActive();
		renderStyleGrid();
		renderPaletteSection();
		renderSolidSection();
		syncCountActive();
		renderTuneRows();
		syncDragUi();
		renderPreviewNow();
		emit();
		return () => {
			if (raf) win.cancelAnimationFrame(raf);
		};
	}

	/**
	 * ✨ Auto-pick row at the top of the picker: asks the user's
	 * configured model, shows top candidates, tap writes. Greyed
	 * with a settings shortcut until configured; first use shows
	 * exactly what will be sent where.
	 */
	private buildAutoPickRow(
		contentEl: HTMLElement,
		submit: (value: string) => void,
	): void {
		const plugin = this.plugin;
		if (!plugin.settings.autoEmojiEnabled) return;
		const t = (key: TranslationKey) => plugin.t(key);
		const row = contentEl.createDiv({ cls: 'notia-auto-emoji-row' });
		const btn = row.createEl('button', {
			cls: 'notia-auto-emoji-btn',
			attr: { type: 'button', title: t('autoEmojiTip') },
		});
		const setBtnLabel = (label: string): void => {
			btn.empty();
			const icon = btn.createSpan({ cls: 'notia-auto-emoji-icon' });
			setIcon(icon, 'smile-plus');
			btn.createSpan({ cls: 'notia-auto-emoji-label', text: label });
		};
		setBtnLabel(t('autoEmoji'));
		const result = row.createDiv({ cls: 'notia-auto-emoji-result' });
		if (!plugin.autoEmojiConfigured()) {
			btn.disabled = true;
			result.createSpan({
				cls: 'notia-auto-emoji-hint',
				text: t('autoEmojiUnconfigured'),
			});
			const open = result.createEl('button', {
				cls: 'notia-auto-emoji-settings',
				text: t('autoEmojiOpenSettings'),
				attr: { type: 'button' },
			});
			open.addEventListener('click', () => {
				const setting = (this.app as unknown as {
					setting?: {
						open: () => void;
						openTabById: (id: string) => void;
					};
				}).setting;
				this.close();
				setting?.open();
				setting?.openTabById('lambda-notia');
			});
			return;
		}
		let inFlight = false;
		const run = async (): Promise<void> => {
			if (inFlight) return;
			inFlight = true;
			try {
				await runInner();
			} finally {
				inFlight = false;
			}
		};
		const runInner = async (): Promise<void> => {
			const consentKey = `${plugin.settings.autoEmojiScope}|`
				+ plugin.settings.autoEmojiBaseUrl.trim();
			if (plugin.settings.autoEmojiConsentedFor !== consentKey) {
				const scopeKey = plugin.settings.autoEmojiScope === 'title'
					? 'autoEmojiScopeTitle'
					: plugin.settings.autoEmojiScope === 'full'
						? 'autoEmojiScopeFull'
						: 'autoEmojiScopeStandard';
				const ok = await confirmModal(
					this.app,
					plugin.t('autoEmojiConsent', {
						scope: t(scopeKey),
						url: plugin.settings.autoEmojiBaseUrl.trim(),
					}),
					t('apply'), t('cancel'),
				);
				if (!ok) return;
				plugin.settings.autoEmojiConsentedFor = consentKey;
				await plugin.saveSettings();
			}
			btn.disabled = true;
			setBtnLabel(t('autoEmojiPicking'));
			result.empty();
			try {
				const picks = await plugin.pickEmojiForFile(this.file);
				let page = 0;
				const renderPage = (): void => {
					result.empty();
					for (const pick of picks.slice(page * 5, page * 5 + 5)) {
						const cand = result.createEl('button', {
							cls: 'notia-auto-emoji-cand notia-emoji-btn', text: pick.emoji,
							attr: {
								type: 'button',
								'aria-label': pick.emoji,
								'aria-pressed': 'false',
								title: pick.emoji,
							},
						});
						cand.dataset.notiaValue = pick.emoji;
						cand.addEventListener('click',
							() => submit(pick.emoji));
					}
					// Next batch pages the same ranking locally —
					// no second request, no second charge.
					if (picks.length > 5) {
						const again = result.createEl('button', {
							cls: 'notia-auto-emoji-again',
							text: t('autoEmojiAgain'),
							attr: { type: 'button' },
						});
						again.addEventListener('click', () => {
							page = (page + 1)
								% Math.ceil(picks.length / 5);
							renderPage();
						});
					}
				};
				renderPage();
			} catch (err) {
				result.createSpan({
					cls: 'notia-auto-emoji-error',
					text: plugin.autoEmojiErrorText(err),
				});
			} finally {
				btn.disabled = false;
				setBtnLabel(t('autoEmoji'));
			}
		};
		btn.addEventListener('click', () => void run());
	}

	/**
	 * Full system emoji set (Unicode fully-qualified, ~3,800) with
	 * category chips and search. Rendering is capped per page so
	 * opening the picker never builds thousands of buttons at once;
	 * search matches the Unicode English name plus common Chinese
	 * aliases for the everyday set.
	 */
	private buildEmojiPicker(
		contentEl: HTMLElement,
		submit: (value: string) => void,
	): void {
		const t = (key: TranslationKey) => this.plugin.t(key);
		// Picking only marks pending (Apply writes); keep the
		// grid's selected cell in step across search/paging.
		let selected = this.current;
		const pick = (value: string): void => {
			selected = value;
			contentEl.querySelectorAll<HTMLElement>('[data-notia-value]')
				.forEach((el) => {
					const on = el.dataset.notiaValue === value;
					el.toggleClass('is-selected', on);
					el.setAttribute('aria-pressed', String(on));
				});
			submit(value);
		};
		contentEl.addEventListener('notia-pending', (evt) => {
			selected = (evt as CustomEvent<string | null>).detail ?? '';
		});
		this.buildAutoPickRow(contentEl, pick);
		const common: [string, string][] = [
			['🚀', 'rocket 火箭'], ['📄', 'page 文档'], ['💡', 'idea 灯泡 想法'],
			['🎯', 'target 目标'], ['📚', 'books 书'], ['🧪', 'test 实验'],
			['🎨', 'art 画画 设计'], ['🌱', 'seedling 苗 成长'], ['🔥', 'fire 火'],
			['⭐', 'star 星'], ['🧭', 'compass 指南针'], ['🗂️', 'files 文件夹'],
			['✏️', 'pencil 笔'], ['🏠', 'home 家'], ['💼', 'work 工作'],
			['❤️', 'heart 心 爱'], ['📌', 'pin 钉 固定'], ['📅', 'calendar 日历'],
			['✅', 'check 完成 对勾'], ['⚠️', 'warning 警告'], ['💰', 'money 钱'],
			['📈', 'chart 增长 股票'], ['🤖', 'robot 机器人 AI'], ['🧠', 'brain 脑'],
			['🌅', 'sunrise 日出'], ['🌙', 'moon 月亮'], ['☀️', 'sun 太阳'],
			['🍀', 'clover 幸运'], ['🎮', 'game 游戏'], ['🎵', 'music 音乐'],
			['✈️', 'plane 飞机 旅行'], ['🏋️', 'gym 健身 运动'],
		];
		const catKeys: Record<string, TranslationKey> = {
			common: 'emojiCommon', smileys: 'emojiSmileys',
			people: 'emojiPeople', animals: 'emojiAnimals',
			food: 'emojiFood', travel: 'emojiTravel',
			activities: 'emojiActivities', objects: 'emojiObjects',
			symbols: 'emojiSymbols', flags: 'emojiFlags',
		};
		const searchRow = contentEl.createDiv({ cls: 'notia-emoji-search-row' });
		const search = searchRow.createEl('input', {
			cls: 'notia-modal-input notia-emoji-search',
			attr: { type: 'search', placeholder: t('emojiSearch') },
		});
		const shuffle = searchRow.createEl('button', {
			cls: 'notia-emoji-shuffle',
			attr: { type: 'button', 'aria-label': t('emojiRandom'), title: t('emojiRandom') },
		});
		setIcon(shuffle, 'shuffle');
		shuffle.addEventListener('click', () => {
			const all = EMOJI_GROUPS.flatMap((g) => g.items);
			const choice = all[Math.floor(Math.random() * all.length)];
			if (choice) pick(choice[0]);
		});
		const chips = contentEl.createDiv({
			cls: 'notia-emoji-chips',
			attr: { role: 'tablist' },
		});
		const grid = contentEl.createDiv({ cls: 'notia-emoji-grid is-picker' });
		const empty = contentEl.createDiv({
			cls: 'notia-emoji-empty is-hidden', text: t('emojiNoResults'),
		});
		const moreBtn = contentEl.createEl('button', {
			cls: 'notia-emoji-more', text: t('emojiMore'),
			attr: { type: 'button' },
		});
		let active = 'common';
		let shown = 0;
		const PAGE = 360;
		const itemsFor = (): [string, string][] => {
			const q = search.value.trim().toLowerCase();
			if (q) {
				const all: [string, string][] = [...common];
				for (const g of EMOJI_GROUPS) all.push(...g.items);
				return all.filter(([emoji, name]) =>
					emoji === q || name.toLowerCase().includes(q));
			}
			if (active === 'common') return common;
			return EMOJI_GROUPS.find((g) => g.key === active)?.items ?? [];
		};
		const render = (reset: boolean): void => {
			const items = itemsFor();
			if (reset) { grid.empty(); shown = 0; }
			for (const [emoji, name] of items.slice(shown, shown + PAGE)) {
				const btn = grid.createEl('button', {
					cls: 'notia-emoji-btn'
						+ (emoji === selected ? ' is-selected' : ''),
					text: emoji,
					attr: {
						type: 'button', 'aria-label': name, title: name,
						'aria-pressed': String(emoji === selected),
					},
				});
				btn.dataset.notiaValue = emoji;
				btn.addEventListener('click', () => pick(emoji));
			}
			shown = Math.min(items.length, shown + PAGE);
			moreBtn.toggleClass('is-hidden', shown >= items.length);
			empty.toggleClass('is-hidden', items.length > 0);
			grid.toggleClass('is-hidden', items.length === 0);
		};
		for (const key of ['common', ...EMOJI_GROUPS.map((g) => g.key)]) {
			const chip = chips.createEl('button', {
				cls: 'notia-emoji-chip', text: t(catKeys[key] ?? 'emojiCommon'),
				attr: { type: 'button', role: 'tab' },
			});
			chip.toggleClass('is-active', key === active);
			chip.setAttribute('aria-selected', String(key === active));
			chip.addEventListener('click', (ev) => {
				active = key;
				search.value = '';
				chips.querySelectorAll('.notia-emoji-chip')
					.forEach((c) => {
						c.removeClass('is-active');
						c.setAttribute('aria-selected', 'false');
					});
				chip.addClass('is-active');
				chip.setAttribute('aria-selected', 'true');
				// Pointer clicks shouldn't leave a keyboard focus ring
				// stuck around the selected pill.
				if ((ev as MouseEvent).detail > 0) chip.blur();
				render(true);
			});
		}
		search.addEventListener('input', () => render(true));
		moreBtn.addEventListener('click', () => render(false));
		render(true);
	}

	onClose(): void {
		this.genCleanup?.();
		this.genCleanup = null;
		this.contentEl.empty();
	}
}

// ─── Settings tab (display() + declarative definitions) ─────────────

class NotiaSettingTab extends PluginSettingTab {
	private themeRefreshInFlight = false;

	constructor(app: App, private plugin: NotiaPlugin) {
		super(app, plugin);
	}

	/** Repaint after the theme was installed/updated from the
	 * banner button, so it stops reporting a mismatch. */
	refreshThemeBanner(): void {
		this.refreshSettingsUi(true);
		this.legacyRedisplay();
	}

	/** Every settings open re-checks the theme version; if the
	 * pairing state changed since load (user updated one side),
	 * re-render so the banner tells the truth. */
	private refreshThemeState(): void {
		if (this.themeRefreshInFlight) return;
		this.themeRefreshInFlight = true;
		void this.plugin.refreshThemeVersion()
			.then((changed) => {
				this.themeRefreshInFlight = false;
				if (changed) {
					this.refreshSettingsUi(true);
					this.legacyRedisplay();
				}
			})
			.catch(() => {
				this.themeRefreshInFlight = false;
			});
	}

	/** Same-surface plugins that would draw covers/icons twice. */
	private conflicts(): string[] {
		return ['pretty-properties', 'pexels-banner',
			'obsidian-icon-folder', 'banners', 'make-md', 'notion-suite']
			.filter((id) => (this.app as unknown as {
				plugins?: { enabledPlugins?: Set<string> };
			}).plugins?.enabledPlugins?.has(id));
	}

	/** Re-evaluate visible/disabled predicates (new settings UI),
	 * guarded for older Obsidian where display() renders. */
	/** Legacy display() re-render, only where the declarative
	 * settings UI does not exist (pre-1.13). */
	private legacyRedisplay(): boolean {
		const tab = this as unknown as {
			update?: () => void;
			display: () => void;
		};
		if (typeof tab.update === 'function') return false;
		tab.display();
		return true;
	}

	private refreshSettingsUi(structural = false): void {
		const tab = this as unknown as {
			update?: () => void;
			refreshDomState?: () => void;
		};
		if (structural && typeof tab.update === 'function') tab.update();
		if (typeof tab.refreshDomState === 'function') {
			tab.refreshDomState();
		}
	}

	/** Slash-conflict banner with one-click fixes, shared by the
	 * declarative definitions and the legacy display() so both
	 * settings surfaces say and do the same thing. */
	private renderSlashBanner(setting: Setting): void {
		const plugin = this.plugin;
		setting.setClass('notia-slash-banner');
		const resolve = (side: 'core' | 'notia') => {
			void plugin.resolveSlashConflict(side).then((ok) => {
				new Notice(plugin.t(ok
					? 'slashConflictResolved' : 'slashConflictFailed'));
				if (ok) {
					this.refreshSettingsUi(true);
					this.legacyRedisplay();
				}
			});
		};
		setting.addButton((btn) => btn
			.setButtonText(plugin.t('slashDisableCore'))
			.setCta()
			.onClick(() => resolve('core')));
		setting.addButton((btn) => btn
			.setButtonText(plugin.t('slashDisableNotia'))
			.onClick(() => resolve('notia')));
	}

	/** Companion-theme banner, shared by the declarative
	 * definitions and the legacy display() so both settings
	 * surfaces say and do the same thing. */
	private renderThemeBanner(setting: Setting): void {
		const plugin = this.plugin;
		setting.setClass('notia-theme-status');
		if (!this.themeActive()) {
			setting.addButton((btn) => btn
				.setButtonText(plugin.t('getTheme'))
				.setCta()
				.onClick(() => plugin.openThemeInstall()));
		} else if (plugin.themeMismatch() === 'theme-old') {
			setting.addButton((btn) => btn
				.setButtonText(plugin.t('updateTheme'))
				.setCta()
				.onClick(() => plugin.openThemeInstall()));
		} else if (plugin.themeMismatch() === 'plugin-old') {
			setting.addButton((btn) => btn
				.setButtonText(plugin.t('updatePlugin'))
				.setCta()
				.onClick(() => plugin.openPluginInstall()));
		}
	}

	/** Banner title/desc for the three theme states: missing,
	 * outdated, matched. Shared by both settings surfaces. */
	private themeBannerText(): { name: string; desc?: string } {
		const plugin = this.plugin;
		if (!this.themeActive()) {
			return {
				name: plugin.t('pairThemeTitle'),
				desc: plugin.t('pairThemeDesc'),
			};
		}
		if (plugin.themeMismatch() === 'theme-old') {
			return {
				name: plugin.t('themeOutdatedTitle'),
				desc: plugin.t('themeOutdatedDesc', {
					theme: plugin.themeVersion ?? '',
					plugin: plugin.manifest.version,
				}),
			};
		}
		if (plugin.themeMismatch() === 'plugin-old') {
			return {
				name: plugin.t('pluginOutdatedTitle'),
				desc: plugin.t('pluginOutdatedDesc', {
					theme: plugin.themeVersion ?? '',
					plugin: plugin.manifest.version,
				}),
			};
		}
		return { name: plugin.t('themeActive') };
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		this.refreshThemeState();
		const t = (key: TranslationKey) => this.plugin.t(key);
		const toggle = (
			name: TranslationKey, desc: TranslationKey,
			key: keyof NotiaSettings, defaultValue: boolean,
		): SettingDefinition => ({
			name: t(name),
			desc: t(desc),
			control: { type: 'toggle', key, defaultValue },
		});
		const themeBanner = this.themeBannerText();
		const conflicts = this.conflicts();
		const autoOn = () => this.plugin.settings.autoEmojiEnabled;
		return [
			{
				name: themeBanner.name,
				desc: themeBanner.desc,
				render: (setting) => {
					this.renderThemeBanner(setting);
				},
			},
			{
				name: t('slashConflict'),
				visible: () => this.plugin.slashConflict(),
				render: (setting) => {
					this.renderSlashBanner(setting);
				},
			},
			{
				name: this.plugin.t('conflictWarn', {
					names: conflicts.join(', '),
				}),
				visible: () => conflicts.length > 0,
			},
			{
				type: 'group', heading: t('settingChrome'),
				items: [
					toggle('autoHideRibbon', 'autoHideRibbonDesc', 'autoHideRibbon', true),
					toggle('autoHideTabbar', 'autoHideTabbarDesc', 'autoHideTabbar', false),
					toggle('autoHideStatusBar', 'autoHideStatusBarDesc', 'autoHideStatusBar', true),
				],
			},
			{
				type: 'group', heading: t('settingPage'),
				items: [
					{
						name: t('pageFont'),
						desc: t('pageFontDesc'),
						control: {
							type: 'dropdown',
							key: 'pageFont',
							defaultValue: 'default',
							disabled: () => !this.themeActive(),
							options: {
								default: t('fontDefault'),
								serif: t('fontSerif'),
								mono: t('fontMono'),
							},
						},
					},
					toggle('propertyPills', 'propertyPillsDesc', 'propertyPills', true),
				{
					name: t('pillColorsClear'),
					desc: t('pillColorsClearDesc'),
					visible: () => this.plugin.settings.propertyPills,
					disabled: () =>
						Object.keys(this.plugin.settings.pillColors).length === 0,
					action: () => {
						const plugin = this.plugin;
						void plugin.clearPillColors().then((count) => {
							if (count > 0) {
								new Notice(plugin.t('pillColorsCleared', {
									count: String(count),
								}));
							}
							this.refreshSettingsUi(true);
						});
					},
				},
					toggle('pageCover', 'pageCoverDesc', 'pageCover', true),
					toggle('pageIcon', 'pageIconDesc', 'pageIcon', true),
					toggle('sidebarNewPage', 'sidebarNewPageDesc',
						'sidebarNewPage', true),
					toggle('blockHandles', 'blockHandlesDesc', 'blockHandles', true),
					toggle('slashMenu', 'slashMenuDesc', 'slashMenu', true),
					toggle('emptyPlaceholder', 'emptyPlaceholderDesc',
						'emptyPlaceholder', true),
				],
			},
			{
				type: 'group', heading: t('settingAutoEmoji'),
				items: [
					toggle('autoEmojiEnable', 'autoEmojiEnableDesc',
						'autoEmojiEnabled', false),
					{
						name: t('autoEmojiProtocol'),
						visible: autoOn,
						desc: t('autoEmojiProtocolDesc'),
						control: {
							type: 'dropdown',
							key: 'autoEmojiProtocol',
							defaultValue: 'systemone',
							options: {
								systemone: 'System one',
								openai: 'OpenAI',
							},
						},
					},
					{
						name: t('autoEmojiBaseUrl'),
						visible: autoOn,
						desc: t('autoEmojiBaseUrlDesc'),
						control: {
							type: 'text', key: 'autoEmojiBaseUrl',
							defaultValue: '',
						},
					},
					{
						name: t('autoEmojiModel'),
						visible: autoOn,
						desc: t('autoEmojiModelDesc'),
						control: {
							type: 'text', key: 'autoEmojiModel',
							defaultValue: '',
						},
					},
					{
						name: t('autoEmojiKey'),
						visible: autoOn,
						desc: t(this.plugin.hasSecretStorage()
							? 'autoEmojiKeyDesc'
							: 'autoEmojiKeyFallbackDesc'),
						render: (setting) => {
							this.renderAutoEmojiKey(setting);
						},
					},
					{
						name: t('autoEmojiScope'),
						visible: autoOn,
						desc: t('autoEmojiScopeDesc'),
						control: {
							type: 'dropdown',
							key: 'autoEmojiScope',
							defaultValue: 'standard',
							options: {
								title: t('autoEmojiScopeOptTitle'),
								standard: t('autoEmojiScopeOptStandard'),
								full: t('autoEmojiScopeOptFull'),
							},
						},
					},
					{
						name: t('autoEmojiTest'),
						visible: autoOn,
						render: (setting) => {
							this.renderAutoEmojiTest(setting);
						},
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		return (this.plugin.settings as unknown as Record<string, unknown>)[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		(this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
		await this.plugin.applySettings();
		// Folding (auto-emoji) and the slash banner follow state.
		if (key === 'autoEmojiEnabled' || key === 'slashMenu') {
			this.refreshSettingsUi(key === 'slashMenu');
		}
	}

	private themeActive(): boolean {
		return this.plugin.notiaThemeActive();
	}


	/** API key row: Keychain picker, or legacy password field. */
	private renderAutoEmojiKey(setting: Setting): void {
		const plugin = this.plugin;
		if (plugin.hasSecretStorage()) {
			// SecretComponent is Obsidian 1.11.4+; reached through
			// the module namespace so older builds (minAppVersion
			// 1.9) never touch it — they take the fallback below.
			interface SecretComponentLike {
				setValue: (value: string) => SecretComponentLike;
				onChange: (
					cb: (value: string) => Promise<void>,
				) => SecretComponentLike;
			}
			const Ctor = (obsidianModule as unknown as Record<
				string, new (app: App, el: HTMLElement) =>
					SecretComponentLike
			>)['SecretComponent'];
			if (Ctor) {
				new Ctor(this.app, setting.controlEl)
					.setValue(plugin.settings.autoEmojiSecretId)
					.onChange(async (value) => {
						plugin.settings.autoEmojiSecretId = value;
						await plugin.saveSettings();
					});
			}
		} else {
			setting.addText((text) => {
				text.inputEl.type = 'password';
				text.setValue(plugin.settings.autoEmojiApiKey)
					.onChange(async (value) => {
						plugin.settings.autoEmojiApiKey = value.trim();
						await plugin.saveSettings();
					});
			});
		}
	}

	private renderAutoEmojiTest(setting: Setting): void {
		const plugin = this.plugin;
		setting.addButton((btn) => btn
			.setButtonText(plugin.t('autoEmojiTest'))
			.onClick(async () => {
				btn.setDisabled(true);
				try {
					const picks = await plugin.testAutoEmoji();
					new Notice(plugin.t('autoEmojiTestOk', {
						emoji: picks[0]?.emoji ?? '',
					}));
				} catch (err) {
					new Notice(plugin.autoEmojiErrorText(err));
				} finally {
					btn.setDisabled(false);
				}
			}));
	}

	display(): void {
		this.refreshThemeState();
		const { containerEl } = this;
		const plugin = this.plugin;
		const t = (key: TranslationKey) => plugin.t(key);
		containerEl.empty();
		const themeBanner = this.themeBannerText();
		const status = new Setting(containerEl)
			.setName(themeBanner.name);
		if (themeBanner.desc) status.setDesc(themeBanner.desc);
		this.renderThemeBanner(status);

		if (plugin.slashConflict()) {
			this.renderSlashBanner(new Setting(containerEl)
				.setName(t('slashConflict')));
		}
		const conflicts = this.conflicts();
		if (conflicts.length) {
			new Setting(containerEl)
				.setName(plugin.t('conflictWarn', { names: conflicts.join(', ') }))
				.setClass('notia-conflict-warn');
		}

		const heading = (key: TranslationKey) => {
			new Setting(containerEl).setName(t(key)).setHeading();
		};
		const toggle = (
			name: TranslationKey, desc: TranslationKey,
			key: keyof NotiaSettings,
		) => {
			new Setting(containerEl)
				.setName(t(name))
				.setDesc(t(desc))
				.addToggle((toggleEl) => toggleEl
					.setValue(Boolean(plugin.settings[key]))
					.onChange(async (value) => {
						(plugin.settings as unknown as Record<string, unknown>)[key] = value;
						await plugin.applySettings();
						// Auto-emoji folds/unfolds and the slash
						// banner appears/disappears with state.
						if (key === 'autoEmojiEnabled'
							|| key === 'slashMenu') {
							const scroller = containerEl.closest<HTMLElement>(
								'.vertical-tab-content',
							);
							const top = scroller?.scrollTop ?? 0;
							this.legacyRedisplay();
							if (scroller) scroller.scrollTop = top;
						}
					}));
		};

		heading('settingChrome');
		toggle('autoHideRibbon', 'autoHideRibbonDesc', 'autoHideRibbon');
		toggle('autoHideTabbar', 'autoHideTabbarDesc', 'autoHideTabbar');
		toggle('autoHideStatusBar', 'autoHideStatusBarDesc', 'autoHideStatusBar');

		heading('settingPage');
		const fontSetting = new Setting(containerEl)
			.setName(t('pageFont'))
			.setDesc(t('pageFontDesc'));
		fontSetting.setDisabled(!this.themeActive());
		fontSetting.addDropdown((dropdown) => dropdown
				.addOption('default', t('fontDefault'))
				.addOption('serif', t('fontSerif'))
				.addOption('mono', t('fontMono'))
				.setValue(plugin.settings.pageFont)
				.onChange(async (value) => {
					plugin.settings.pageFont = value as PageFont;
					await plugin.applySettings();
				}));
		toggle('propertyPills', 'propertyPillsDesc', 'propertyPills');
		if (plugin.settings.propertyPills) {
			const hasColors = Object.keys(plugin.settings.pillColors).length > 0;
			new Setting(containerEl)
				.setName(t('pillColorsClear'))
				.setDesc(t('pillColorsClearDesc'))
				.setDisabled(!hasColors)
				.addButton((button) => button
					.setButtonText(t('pillColorsClearButton'))
					.setDisabled(!hasColors)
					.onClick(async () => {
						const cleared = await plugin.clearPillColors();
						if (cleared > 0) {
							new Notice(plugin.t('pillColorsCleared', {
								count: String(cleared),
							}));
						}
						this.legacyRedisplay();
					}));
		}
		toggle('pageCover', 'pageCoverDesc', 'pageCover');
		toggle('pageIcon', 'pageIconDesc', 'pageIcon');
		toggle('sidebarNewPage', 'sidebarNewPageDesc', 'sidebarNewPage');
		toggle('blockHandles', 'blockHandlesDesc', 'blockHandles');
		toggle('slashMenu', 'slashMenuDesc', 'slashMenu');
		toggle('emptyPlaceholder', 'emptyPlaceholderDesc', 'emptyPlaceholder');

		heading('settingAutoEmoji');
		toggle('autoEmojiEnable', 'autoEmojiEnableDesc', 'autoEmojiEnabled');
		// Folded while off: no protocol/key/scope rows to wade
		// through for a feature that is not in use.
		if (!plugin.settings.autoEmojiEnabled) return;
		new Setting(containerEl)
			.setName(t('autoEmojiProtocol'))
			.setDesc(t('autoEmojiProtocolDesc'))
			.addDropdown((dropdown) => dropdown
				.addOption('systemone', 'System one')
				.addOption('openai', 'OpenAI')
				.setValue(plugin.settings.autoEmojiProtocol)
				.onChange(async (value) => {
					plugin.settings.autoEmojiProtocol =
						value as AutoEmojiProtocol;
					await plugin.saveSettings();
				}));
		const textSetting = (
			name: TranslationKey, desc: TranslationKey,
			get: () => string, set: (value: string) => void,
			placeholder: string,
		) => {
			new Setting(containerEl)
				.setName(t(name))
				.setDesc(t(desc))
				.addText((text) => text
					.setPlaceholder(placeholder)
					.setValue(get())
					.onChange(async (value) => {
						set(value.trim());
						await plugin.saveSettings();
					}));
		};
		textSetting('autoEmojiBaseUrl', 'autoEmojiBaseUrlDesc',
			() => plugin.settings.autoEmojiBaseUrl,
			(v) => { plugin.settings.autoEmojiBaseUrl = v; },
			'https://api.typesafe.ai');
		textSetting('autoEmojiModel', 'autoEmojiModelDesc',
			() => plugin.settings.autoEmojiModel,
			(v) => { plugin.settings.autoEmojiModel = v; },
			'jev-latest');
		this.renderAutoEmojiKey(new Setting(containerEl)
			.setName(t('autoEmojiKey'))
			.setDesc(t(plugin.hasSecretStorage()
				? 'autoEmojiKeyDesc' : 'autoEmojiKeyFallbackDesc')));
		new Setting(containerEl)
			.setName(t('autoEmojiScope'))
			.setDesc(t('autoEmojiScopeDesc'))
			.addDropdown((dropdown) => dropdown
				.addOption('title', t('autoEmojiScopeOptTitle'))
				.addOption('standard', t('autoEmojiScopeOptStandard'))
				.addOption('full', t('autoEmojiScopeOptFull'))
				.setValue(plugin.settings.autoEmojiScope)
				.onChange(async (value) => {
					plugin.settings.autoEmojiScope = value as AutoEmojiScope;
					await plugin.saveSettings();
				}));
		this.renderAutoEmojiTest(new Setting(containerEl)
			.setName(t('autoEmojiTest')));
	}

}

// ─── Block slash menu ────────────────────────────────────────────────

interface SlashItem {
	labelKey: TranslationKey;
	descKey: TranslationKey;
	icon: string;
	aliases: string[];
	/** Alias shown for the current app language. */
	displayAlias: Partial<Record<SupportedLanguage, string>>;
	insert: string;
	cursorOffset: number;
}

const SLASH_ITEMS: SlashItem[] = [
	{ labelKey: 'turnText', descKey: 'slashDescText', icon: 'type', aliases: ['text', '文本', '文字', 'wenben', 'テキスト'], displayAlias: { zh: '文本', 'zh-TW': '文字', ja: 'テキスト' }, insert: '', cursorOffset: 0 },
	{ labelKey: 'turnH1', descKey: 'slashDescH1', icon: 'heading-1', aliases: ['h1', 'heading1', '标题', '一级标题', 'biaoti', '標題', '見出し'], displayAlias: { zh: '标题', 'zh-TW': '標題', ja: '見出し' }, insert: '# ', cursorOffset: 2 },
	{ labelKey: 'turnH2', descKey: 'slashDescH2', icon: 'heading-2', aliases: ['h2', 'heading2', '二级标题', 'biaoti2', '二級標題'], displayAlias: { zh: '二级标题', 'zh-TW': '二級標題' }, insert: '## ', cursorOffset: 3 },
	{ labelKey: 'turnH3', descKey: 'slashDescH3', icon: 'heading-3', aliases: ['h3', 'heading3', '三级标题', 'biaoti3', '三級標題'], displayAlias: { zh: '三级标题', 'zh-TW': '三級標題' }, insert: '### ', cursorOffset: 4 },
	{ labelKey: 'turnTodo', descKey: 'slashDescTodo', icon: 'check-square', aliases: ['todo', 'task', '待办', 'daiban', '待辦', '任务', 'タスク'], displayAlias: { zh: '待办', 'zh-TW': '待辦', ja: 'タスク' }, insert: '- [ ] ', cursorOffset: 6 },
	{ labelKey: 'turnBullet', descKey: 'slashDescBullet', icon: 'list', aliases: ['bullet', 'list', '列表', 'liebiao', '无序列表', '清單', 'リスト'], displayAlias: { zh: '列表', 'zh-TW': '清單', ja: 'リスト' }, insert: '- ', cursorOffset: 2 },
	{ labelKey: 'slashNumbered', descKey: 'slashDescNumbered', icon: 'list-ordered', aliases: ['numbered', 'ordered', '有序列表', 'youxu', '编号'], displayAlias: { zh: '有序列表' }, insert: '1. ', cursorOffset: 3 },
	{ labelKey: 'turnQuote', descKey: 'slashDescQuote', icon: 'quote', aliases: ['quote', '引用', 'yinyong', '引言'], displayAlias: { zh: '引用', 'zh-TW': '引用' }, insert: '> ', cursorOffset: 2 },
	{ labelKey: 'slashCode', descKey: 'slashDescCode', icon: 'code', aliases: ['code', '代码', 'daima', '代碼', 'コード'], displayAlias: { zh: '代码', 'zh-TW': '代碼', ja: 'コード' }, insert: '```\n\n```', cursorOffset: 4 },
	{ labelKey: 'slashTable', descKey: 'slashDescTable', icon: 'table', aliases: ['table', '表格', 'biaoge', '表'], displayAlias: { zh: '表格', 'zh-TW': '表格' }, insert: '|  |  |\n| --- | --- |\n|  |  |', cursorOffset: 2 },
	{ labelKey: 'slashDivider', descKey: 'slashDescDivider', icon: 'minus', aliases: ['divider', 'hr', '分割线', 'fengexian', '分隔線', '区切り'], displayAlias: { zh: '分割线', 'zh-TW': '分隔線', ja: '区切り' }, insert: '---\n', cursorOffset: 4 },
	{ labelKey: 'slashCallout', descKey: 'slashDescCallout', icon: 'info', aliases: ['callout', '标注', 'biaozhu', '標註', '提示'], displayAlias: { zh: '标注', 'zh-TW': '標註' }, insert: '> [!note] \n> ', cursorOffset: 10 },
];

class BlockSlashSuggest extends EditorSuggest<SlashItem> {
	constructor(app: App, private plugin: NotiaPlugin) {
		super(app);
		this.limit = 12;
	}

	onTrigger(
		cursor: EditorPosition, editor: Editor,
	): EditorSuggestTriggerInfo | null {
		if (!this.plugin.settings.slashMenu) return null;
		// Never fight the IME: while composing (e.g. typing pinyin),
		// a slash is just a character.
		const cm = (editor as unknown as { cm?: { composing?: boolean } }).cm;
		if (cm?.composing) return null;
		const before = editor.getLine(cursor.line).slice(0, cursor.ch);
		const trigger = slashTrigger(before);
		if (!trigger) return null;
		// Not inside a fenced code/math block.
		const lines: string[] = [];
		for (let i = 0; i <= cursor.line; i++) lines.push(editor.getLine(i));
		if (isInFencedBlock(lines, cursor.line)) return null;
		return {
			start: { line: cursor.line, ch: trigger.slashIndex },
			end: cursor,
			query: trigger.query,
		};
	}

	getSuggestions(context: EditorSuggestContext): SlashItem[] {
		const query = context.query.toLowerCase();
		if (!query) return SLASH_ITEMS;
		return SLASH_ITEMS.filter((item) =>
			item.aliases.some((alias) => alias.toLowerCase().includes(query))
			|| this.plugin.t(item.labelKey).toLowerCase().includes(query));
	}

	renderSuggestion(item: SlashItem, el: HTMLElement): void {
		el.addClass('notia-slash-item');
		const iconEl = el.createSpan({ cls: 'notia-slash-icon' });
		setIcon(iconEl, item.icon);
		const text = el.createSpan({ cls: 'notia-slash-text' });
		text.createSpan({ text: this.plugin.t(item.labelKey) });
		text.createSpan({
			cls: 'notia-slash-desc',
			text: this.plugin.t(item.descKey),
		});
		const alias = item.displayAlias[this.plugin.lang];
		if (alias) {
			el.createSpan({ cls: 'notia-slash-alias', text: `/${alias}` });
		}
	}

	selectSuggestion(item: SlashItem): void {
		const context = this.context;
		if (!context) return;
		const { editor, start, end } = context;
		editor.replaceRange(item.insert, start, end);
		// cursorOffset lands inside the block (e.g. code fence body).
		const before = item.insert.slice(0, item.cursorOffset);
		const newlines = before.split('\n').length - 1;
		editor.setCursor(newlines === 0
			? { line: start.line, ch: start.ch + item.cursorOffset }
			: {
				line: start.line + newlines,
				ch: before.length - before.lastIndexOf('\n') - 1,
			});
	}
}
