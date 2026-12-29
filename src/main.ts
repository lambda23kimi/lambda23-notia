import * as obsidianModule from 'obsidian';
import {
	App, EditorSuggest, getLanguage, MarkdownView, Menu, Modal, Notice,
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
	blockRange, convertBlockLines, COVER_GRADIENTS, COVER_KEYS, ICON_KEYS,
	isInFencedBlock, isSelectKey, isSystemKey, moveBlockLines, parseCoverValue,
	parseIconValue, pickField, pillColorForValue, isSemanticValue,
	PILL_COLORS, slashTrigger, tagColorForName, resolveListColumns,
	consensusListColumns,
	isEmptyPropertyValue, COVER_POSITION_KEYS, parseCoverPosition,
	coverPositionAfterDrag, parseDateValue, relativeDateBucket, isDueKey,
	fileTypeIconName, parseHexColor, rgbCss, mixRgb, gradientMainColor,
	dominantColor,
} from './logic';
import type { BlockKind, Rgb } from './logic';
import { EMOJI_GROUPS } from './emoji-data';
import {
	COVER_PALETTES, COVER_STYLES, DEFAULT_COVER_PARAMS, coverSvgDataUri,
	resolvePalette, serializeGeneratedCover,
} from './cover-gen';
import type {
	CoverFont, CoverGenParams, CoverRatio, CoverStyle, CoverTitleColor,
	CoverTitlePos,
} from './cover-gen';
import {
	buildNoteState, buildOpenAiBody, buildSystemOneBody,
	classifyHttpStatus, endpointFor, parseOpenAiResponse,
	parseSystemOneResponse,
} from './auto-emoji';
import type {
	AutoEmojiProtocol, AutoEmojiScope, EmojiPick,
} from './auto-emoji';

type PageFont = 'default' | 'serif' | 'mono';

interface NotiaSettings {
	autoHideRibbon: boolean;
	autoHideTabbar: boolean;
	autoHideStatusBar: boolean;
	pageFont: PageFont;
	propertyPills: boolean;
	relativeDates: boolean;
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
}

const DEFAULT_SETTINGS: NotiaSettings = {
	autoHideRibbon: true,
	autoHideTabbar: false,
	autoHideStatusBar: true,
	pageFont: 'default',
	propertyPills: true,
	relativeDates: true,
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
};

type ChromeBar = 'ribbon' | 'tabbar' | 'status-bar';

/** Partial scans: a Bases list scroll must not rescan the sidebar. */
type ScanKind = 'all' | 'pills' | 'list' | 'sidebar' | 'tags'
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
	private nudgedListContainers = new WeakSet<Element>();
	private hideTimers: Partial<Record<ChromeBar, number>> = {};
	private pinnedByFocus = new Set<ChromeBar>();
	private gutterEl: HTMLElement | null = null;
	private gutterView: EditorView | null = null;
	private gutterLine = -1;
	private gutterText = '';
	private revealTimers: Partial<Record<ChromeBar, number>> = {};
	private coverObserver: ResizeObserver | null = null;
	/** Cover main colours by source, for the top-of-page tint.
	 * Null caches a failure (CORS-tainted remote image, broken
	 * file) so a bad cover is sampled once, not per refresh. */
	private coverColorCache = new Map<string, Rgb | null>();
	private coverObserved = new WeakSet<HTMLElement>();
	private rectCache = new WeakMap<Element, { rect: DOMRect; at: number }>();
	private basenameCache: Map<string, TFile[]> | null = null;

	t(key: TranslationKey, params?: Record<string, string>): string {
		return translate(this.lang, key, params);
	}

	async onload(): Promise<void> {
		await this.loadSettings();
		this.lang = resolveLanguage(getLanguage());
		this.addSettingTab(new NotiaSettingTab(this.app, this));
		this.registerCommands();
		this.registerFileMenu();
		this.applyBodyClasses();
		this.registerChromeHover();
		this.registerDomObserver();
		this.registerEditorSuggest(new BlockSlashSuggest(this.app, this));
		this.registerEditorExtension([
			this.blockGutterExtension(),
			this.emptyPlaceholderExtension(),
		]);
		const refresh = () => {
			this.refreshPageHeaders();
			// Tab/bookmark/file-tree page icons follow the layout.
			this.queueScan('sidebar');
		};
		this.registerEvent(this.app.workspace.on('layout-change', refresh));
		this.registerEvent(this.app.workspace.on('active-leaf-change', refresh));
		this.registerEvent(this.app.workspace.on('file-open', () => {
			refresh();
			this.queueScan('pills');
		}));
		this.registerEvent(this.app.workspace.on('resize', refresh));
		this.registerDomEvent(window, 'resize', refresh);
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

	private firstRunGuidance(): void {
		// Slash conflict: warn once ever; afterwards the settings
		// banner carries the one-click fix, no startup nagging.
		if (this.slashConflict() && !this.settings.seenSlashConflict) {
			this.settings.seenSlashConflict = true;
			void this.saveSettings();
			new Notice(this.t('slashConflict'), 8000);
		}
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
		document.querySelectorAll<HTMLElement>('.notia-cover-tint')
			.forEach((el) => this.clearCoverTint(el));
		this.setBodyVar('--notia-tabbar-h', null);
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
		delete (this.settings as unknown as Record<string, unknown>)['fullWidth'];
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
		if (!this.settings.propertyPills || !this.settings.relativeDates) {
			this.clearDateColours();
		}
		if (!this.settings.propertyPills) this.clearPills();
		if (!this.settings.pageIcon) {
			this.clearTabIcons();
			document.querySelectorAll('.notia-nav-icon, .notia-tree-icon')
				.forEach((el) => el.remove());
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

	private clearDateColours(): void {
		document.querySelectorAll('[class*="notia-date--"]').forEach((el) => {
			for (const cls of Array.from(el.classList)) {
				if (cls.startsWith('notia-date--')) el.removeClass(cls);
			}
		});
	}


	/** Remove every node/class this plugin injected (unload). */
	private cleanupInjected(): void {
		this.clearTabIcons();
		this.clearPills();
		this.clearDateColours();
		document.querySelectorAll(
			'.notia-page-header, .notia-new-page-btn, '
			+ '.notia-nav-icon, .notia-tree-icon, .notia-block-gutter',
		).forEach((el) => el.remove());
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
		if (kinds.has('tags') && this.settings.propertyPills) {
			this.scanTextTags();
		}
		// Hidden raw cover/icon rows follow their own switches,
		// even with pills and relative dates both off (otherwise
		// the raw fields reappeared in the properties panel).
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
		if ((all || kinds.has('pills') || kinds.has('list'))
			&& (this.settings.propertyPills || this.settings.relativeDates)) {
			if (kinds.has('list') && !all && !kinds.has('pills')) {
				this.scanBasesList();
			} else {
				this.scanPills();
			}
			this.nudgeBasesListHeight();
		}
		if (all || kinds.has('sidebar')) {
			if (this.settings.sidebarNewPage) this.scanSidebarButtons();
			if (this.settings.pageIcon) this.scanSidebarIcons();
		}
		if (kinds.has('headers')) this.refreshPageHeaders();
	}

	/**
	 * The Bases list virtualiser measures row content: with the
	 * theme's 44px rows it lays out at 44px. If the theme was enabled
	 * after the list already measured 22px, ask once per container
	 * for a re-measure (defensive internal API, failure is silent).
	 */
	private nudgeBasesListHeight(): void {
		document.querySelectorAll('.bases-list-container').forEach((container) => {
			if (this.nudgedListContainers.has(container)) return;
			const items = container.querySelectorAll('.bases-list-item');
			if (items.length < 2) return;
			const first = items[0]?.getBoundingClientRect();
			const second = items[1]?.getBoundingClientRect();
			if (!first || !second) return;
			const step = second.top - first.top;
			if (step >= 40 || first.height < 40) {
				this.nudgedListContainers.add(container);
				return;
			}
			this.nudgedListContainers.add(container);
			interface BasesListViewLike {
				type?: string;
				getAverageRowHeight?: () => number;
				invalidateCache?: () => void;
				queueRender?: () => void;
			}
			this.app.workspace.iterateAllLeaves((leaf) => {
				const view = leaf.view as unknown as {
					contentEl?: HTMLElement;
					controller?: { view?: BasesListViewLike };
				};
				if (!view.contentEl?.contains(container)) return;
				const listView = view.controller?.view;
				try {
					if (listView?.type === 'list'
						&& (listView.getAverageRowHeight?.() ?? 99) < 40) {
						listView.invalidateCache?.();
						listView.queueRender?.();
					}
				} catch { /* internal API drift: rows stay 22px */ }
			});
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

	private colourPillAs(el: Element, colour: string): void {
		if (!this.settings.propertyPills) return;
		el.addClass('notia-pill');
		for (const name of PILL_COLORS) {
			el.toggleClass(`notia-pill--${name}`, name === colour);
		}
	}

	private colourPill(el: Element, value: string): void {
		this.colourPillAs(el, pillColorForValue(value));
	}

	/** Tags hash by name into the nine pastels, everywhere they appear. */
	private colourTag(el: Element, name: string): void {
		this.colourPillAs(el, tagColorForName(name));
	}

	/** Colour a date value by relative distance (overdue/today/…). */
	private colourDate(el: Element, text: string, isDue: boolean): void {
		const buckets = ['overdue', 'today', 'tomorrow', 'soon', 'future', 'past'];
		const date = this.settings.relativeDates ? parseDateValue(text) : null;
		const bucket = date ? relativeDateBucket(date, new Date(), isDue) : null;
		for (const name of buckets) {
			el.toggleClass(`notia-date--${name}`, name === bucket);
		}
	}

	/** Remove pill colouring (recycled virtual rows, cleared values). */
	private uncolourPill(el: Element): void {
		el.removeClass('notia-pill');
		el.removeClass('notia-hashtag');
		for (const name of PILL_COLORS) el.removeClass(`notia-pill--${name}`);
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
					if (value.trim()) this.colourTag(pill, value);
					else this.uncolourPill(pill);
				});
				return;
			}
			// Date-typed, or a date-shaped value under a date-like
			// key (types are often unassigned in real vaults).
			if (type === 'date' || type === 'datetime'
				|| /^(due|deadline|created|modified|expires|.*[Dd]ate|.*截止.*|.*到期.*|.*日期.*)$/.test(key) && !/^(update|candidate|validate)$/i.test(key)) {
				const valueEl = row.querySelector('.metadata-property-value');
				const input = row.querySelector<HTMLInputElement>(
					'input[type="date"], input[type="datetime-local"]',
				);
				if (valueEl) {
					this.colourDate(valueEl,
						input?.value || valueEl.textContent?.trim() || '',
						isDueKey(key));
				}
			}
			if (isSystemKey(key)) return;
			row.addClass(`notia-prop-type-${type}`);
			if (type === 'aliases') return;
			if (type === 'multitext' || isSelectKey(key)) {
				row.querySelectorAll('.multi-select-pill').forEach((pill) => {
					const value = pill.querySelector('.multi-select-pill-content')
						?.textContent ?? pill.textContent ?? '';
					if (value.trim()) this.colourPill(pill, value);
					else this.uncolourPill(pill);
				});
			}
			if (isSelectKey(key)) {
				row.querySelectorAll('.metadata-input-longtext').forEach((el) => {
					const value = el.textContent?.trim() ?? '';
					if (value) this.colourPill(el, value);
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
					if (value.trim()) this.colourTag(tag, value);
					else this.uncolourPill(tag);
				});
				return;
			}
			const type = cell.querySelector('[data-property-type]')
				?.getAttribute('data-property-type') ?? this.propertyType(key);
			if (type === 'date' || type === 'datetime'
				|| /^(due|deadline|created|modified|expires|.*[Dd]ate|.*截止.*|.*到期.*|.*日期.*)$/.test(key) && !/^(update|candidate|validate)$/i.test(key)) {
				const input = cell.querySelector<HTMLInputElement>(
					'input[type="date"], input[type="datetime-local"]',
				);
				this.colourDate(cell,
					input?.value || cell.textContent?.trim() || '',
					isDueKey(key));
			}
			if (isSystemKey(key)) return;
			if (type === 'multitext' || isSelectKey(key)) {
				cell.querySelectorAll('.multi-select-pill').forEach((pill) => {
					const value = pill.querySelector('.multi-select-pill-content')
						?.textContent ?? pill.textContent ?? '';
					if (value.trim()) this.colourPill(pill, value);
					else this.uncolourPill(pill);
				});
			}
			if (isSelectKey(key)) {
				cell.querySelectorAll(
					'.metadata-input-longtext, .bases-cards-line, .bases-kanban-card-line',
				).forEach((el) => {
					const value = el.textContent?.trim() ?? '';
					if (value) this.colourPill(el, value);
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
		this.scanBasesList();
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

	/**
	 * Bases list rows lay out as aligned columns at a 40px desktop
	 * row height (48px on mobile): page-icon chip, title flexing,
	 * status pill in a fixed 104px column, date right-aligned in
	 * 88px, tags yielding. List values carry no property name, so
	 * columns classify by shape — resolved across all rendered rows
	 * at once, so an empty status or tag list keeps its track
	 * instead of knocking the row's later columns out of alignment —
	 * and only known status/priority words become pills. Rows are
	 * recycled by the virtual list, so chip text, column classes and
	 * pill colours are re-derived on every scan — a recycled row
	 * never keeps the previous row's pill.
	 */
	private scanBasesList(): void {
		// Group headings ride along: a list-only scan never reaches
		// scanPills (scanKindFor classifies the group container as
		// 'list' first), so without this the group pill stayed grey
		// while the same value coloured inside its rows.
		if (this.settings.propertyPills) {
			document.querySelectorAll(
				'.bases-list-group .bases-group-value',
			).forEach((el) => {
				const value = el.textContent?.trim() ?? '';
				if (value) this.colourPill(el, value);
				else this.uncolourPill(el);
			});
		}
		const containers = document.querySelectorAll('.bases-list-container');
		const groups: Element[][] = containers.length
			? Array.from(containers).map((container) =>
				Array.from(container.querySelectorAll('.bases-list-item')))
			: [Array.from(document.querySelectorAll('.bases-list-item'))];
		for (const items of groups) {
			const rows = items.flatMap((item) => {
				const props = item.querySelector('.bases-list-item-properties');
				return props ? [{ item, props }] : [];
			});
			const shapes = rows.map(({ props }) => Array.from(
				props.querySelectorAll(':scope > .bases-list-property'),
			).filter((prop) => !prop.hasClass('notia-list-placeholder'))
			.map((prop) => {
				const text = prop.querySelector('.bases-rendered-value')
					?.textContent?.trim() ?? '';
				return {
					isTitle: !!prop.querySelector('.internal-link'),
					hasDate: !!prop.querySelector(
						'.date-value, [data-property-type="date"], '
						+ '[data-property-type="datetime"]',
					),
					hasTag: !!prop.querySelector('.tag'),
					isSemantic: isSemanticValue(text),
				};
			}));
			const columns = resolveListColumns(shapes);
			const consensus = consensusListColumns(columns);
			rows.forEach(({ props }, rowIndex) => {
				// The app omits empty properties from the row, so a
				// row with empty status/date/tags renders short and
				// its title track swallows the missing columns. Pad
				// the missing indexes with inert placeholders wearing
				// the consensus column classes.
				const present = Array.from(props.querySelectorAll(
					':scope > .bases-list-property',
				)).filter((el) => !el.hasClass('notia-list-placeholder')).length;
				const wanted = consensus.slice(present)
					.map((column) => `notia-list-col-${column}`);
				const existing = Array.from(props.querySelectorAll(
					':scope > .notia-list-placeholder',
				));
				const settled = existing.length === wanted.length
					&& existing.every((el, i) => el.hasClass(wanted[i] ?? ''));
				if (!settled) {
					existing.forEach((el) => el.remove());
					for (const cls of wanted) {
						props.appendChild(createSpan({
							cls: 'bases-list-property '
								+ `notia-list-placeholder ${cls}`,
							attr: { 'aria-hidden': 'true' },
						}));
					}
				}
				// Simple list: no leading chip/icon (2026-12-29).
				props.querySelector(':scope > .notia-list-chip')?.remove();
				Array.from(props.querySelectorAll(
					':scope > .bases-list-property',
				)).filter((prop) => !prop.hasClass('notia-list-placeholder'))
				.forEach((prop, propIndex) => {
						const text = prop.querySelector('.bases-rendered-value')
							?.textContent?.trim() ?? '';
						const column = columns[rowIndex]?.[propIndex] ?? 'meta';
						for (const name of ['title', 'status', 'date', 'tags', 'meta']) {
							prop.toggleClass(
								`notia-list-col-${name}`, name === column,
							);
						}
						if (column === 'date') {
							this.colourDate(prop, text, false);
						} else {
							this.colourDate(prop, '', false);
						}
						prop.querySelectorAll(
							'.bases-rendered-value[data-property-type="text"]',
						).forEach((el) => {
							const value = el.textContent?.trim() ?? '';
							if (value && isSemanticValue(value)) {
								this.colourPill(el, value);
							} else if (el.hasClass('notia-pill')) {
								this.uncolourPill(el);
							}
						});
						prop.querySelectorAll('.tag').forEach((tag) => {
							const value = tag.textContent?.trim() ?? '';
							if (value) this.colourTag(tag, value);
							else this.uncolourPill(tag);
						});
					});
			});
		}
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
			const key = file instanceof TFile ? this.iconKeyFor(file) : '';
			let span = row.querySelector<HTMLElement>('.notia-tree-icon');
			if (span?.dataset.icon === key && key) return;
			if (!span) {
				span = createSpan({ cls: 'notia-tree-icon' });
				if (inner) row.insertBefore(span, inner);
			}
			// Every row reserves the slot (default glyph when the
			// page has no icon) so titles stay aligned.
			if (file instanceof TFile) this.fillIconSlot(span, file);
			else {
				span.dataset.icon = '';
				span.empty();
				span.addClass('is-default');
				setIcon(span, 'file-text');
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
			contentEl.querySelectorAll('.notia-page-header')
				.forEach((el) => el.remove());
			this.clearCoverTint(contentEl);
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
		this.applyCoverTint(contentEl, hasCover
			? {
				coverSrc, coverGradient, coverGenerated, coverPosition,
				coverFile: cover.kind === 'vault'
					? this.resolveImageFile(cover, file) : null,
			} : null);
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
			contentEl.querySelectorAll('.notia-page-header')
				.forEach((el) => el.remove());
			this.clearCoverTint(contentEl);
			return;
		}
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
				img.setAttribute('style',
					`object-position: 50% ${coverPosition}%`);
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
		if (coverSrc || coverGenerated) {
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

	/**
	 * Ambient cover extension (2026-12-29, third pass, after
	 * studying how others avoid a seam): Apple Music does not
	 * sample a flat colour — its background IS the artwork,
	 * layered and Gaussian-blurred; Pixel Banner / Quire fade
	 * the banner image itself out with a mask instead of
	 * painting a colour over the page. A flat main-colour
	 * gradient meeting the cover's top edge always leaves a
	 * visible line (the colour never matches the image's top
	 * row, and the gradient peak reads as a band). So the
	 * plugin stamps the cover image itself as
	 * --notia-cover-ambient and styles.css blurs + mask-fades
	 * it upward into the page ground while the cover's own
	 * top edge feathers into it. The sampled main colour
	 * stays only as a fallback wash under the blurred image.
	 * No cover keeps the original plain ground.
	 */
	private applyCoverTint(
		contentEl: HTMLElement,
		cover: {
			coverSrc: string | null;
			coverGradient: string | null;
			coverGenerated: { params: CoverGenParams } | null;
			coverPosition: number;
			coverFile: TFile | null;
		} | null,
	): void {
		if (!cover) {
			this.clearCoverTint(contentEl);
			return;
		}
		const key = (cover.coverGenerated
			? `gen:${serializeGeneratedCover(cover.coverGenerated.params)}`
			: cover.coverGradient
				? `css:${cover.coverGradient}`
				: `src:${cover.coverSrc ?? ''}`)
			+ `|${cover.coverPosition}`;
		if (contentEl.dataset.notiaTintKey === key
			&& contentEl.hasClass('notia-cover-tint')) return;
		contentEl.dataset.notiaTintKey = key;
		// The ambient layer is the cover image itself (or the
		// gradient), so it needs no colour sampling and works
		// even when a remote cover refuses CORS reads.
		const ambient = cover.coverGradient
			?? (cover.coverSrc || cover.coverGenerated
				? `url("${(cover.coverSrc
					?? coverSvgDataUri(
						cover.coverGenerated?.params
						?? DEFAULT_COVER_PARAMS))
					.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`
				: null);
		if (!ambient) {
			this.clearCoverTint(contentEl, key);
			return;
		}
		this.setElVar(contentEl, '--notia-cover-ambient', ambient);
		this.setElVar(contentEl, '--notia-cover-pos',
			`${cover.coverPosition}%`);
		contentEl.addClass('notia-cover-tint');
		const paint = (color: Rgb | null) => {
			// A newer cover may have superseded this one while an
			// image was sampling; never paint a stale colour.
			if (contentEl.dataset.notiaTintKey !== key) return;
			this.setElVar(contentEl, '--notia-cover-main',
				color ? rgbCss(color) : null);
		};
		if (cover.coverGenerated) {
			const palette = resolvePalette(cover.coverGenerated.params);
			const main = parseHexColor(palette.c[1]);
			const ground = parseHexColor(palette.bg);
			paint(main && ground ? mixRgb(main, ground, 0.25) : main);
			return;
		}
		if (cover.coverGradient) {
			paint(gradientMainColor(cover.coverGradient));
			return;
		}
		if (!cover.coverSrc) return;
		const cached = this.coverColorCache.get(key);
		if (cached !== undefined) {
			paint(cached);
			return;
		}
		void this.sampleCoverColor(cover.coverSrc, cover.coverFile)
			.then((color) => {
				this.coverColorCache.set(key, color);
				paint(color);
			});
	}

	/** Set/remove one CSS variable. setProperty (not string
	 * surgery on the style attribute) so values containing
	 * ';' or ')' — data URIs, remote URLs — survive intact. */
	private setElVar(
		el: HTMLElement, name: string, value: string | null,
	): void {
		if (value !== null) el.style.setProperty(name, value);
		else el.style.removeProperty(name);
	}

	private clearCoverTint(contentEl: HTMLElement, keepKey?: string): void {
		if (keepKey === undefined) delete contentEl.dataset.notiaTintKey;
		if (contentEl.hasClass('notia-cover-tint')) {
			contentEl.removeClass('notia-cover-tint');
			this.setElVar(contentEl, '--notia-cover-main', null);
			this.setElVar(contentEl, '--notia-cover-ambient', null);
			this.setElVar(contentEl, '--notia-cover-pos', null);
		}
	}

	/**
	 * Dominant colour of an image cover, sampled on a 48×48
	 * canvas. Vault files and data URIs read directly; remote
	 * images are retried with CORS — a server that refuses makes
	 * the canvas unreadable, and the tint simply stays off
	 * (the cover itself still displays either way).
	 */
	/**
	 * Vault covers sample from the file bytes: the app:// resource
	 * URL taints a canvas, a same-document Blob URL does not.
	 * Remote covers go through sampleImageColor's CORS attempt.
	 */
	private async sampleCoverColor(
		src: string, file: TFile | null,
	): Promise<Rgb | null> {
		if (!file) return this.sampleImageColor(src);
		try {
			const buffer = await this.app.vault.readBinary(file);
			const url = URL.createObjectURL(new Blob([buffer]));
			try {
				return await this.sampleImageColor(url);
			} finally {
				URL.revokeObjectURL(url);
			}
		} catch {
			return null;
		}
	}

	private sampleImageColor(src: string): Promise<Rgb | null> {
		const attempt = (cors: boolean) => new Promise<Rgb | null>(
			(resolve) => {
				const img = new Image();
				if (cors) img.crossOrigin = 'anonymous';
				img.onload = () => {
					try {
						const canvas = createEl('canvas');
						canvas.width = 48;
						canvas.height = 48;
						const ctx = canvas.getContext('2d',
							{ willReadFrequently: true });
						if (!ctx) {
							resolve(null);
							return;
						}
						ctx.drawImage(img, 0, 0, 48, 48);
						resolve(dominantColor(
							ctx.getImageData(0, 0, 48, 48).data));
					} catch {
						resolve(null);
					}
				};
				img.onerror = () => resolve(null);
				img.src = src;
			},
		);
		const remote = /^https?:\/\//i.test(src);
		return remote
			? attempt(true)
			: attempt(false);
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
					const pane = entry.target as HTMLElement;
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
		const add = gutter.createEl('button', {
			cls: 'notia-block-btn is-add',
			attr: { 'aria-label': this.t('addBlockBelow'), type: 'button' },
		});
		add.setAttribute('data-tooltip', this.t('addBlockBelow'));
		setIcon(add, 'plus');
		add.addEventListener('mousedown', (evt) => evt.preventDefault());
		add.addEventListener('click', () => this.addBlockBelow());
		const grip = gutter.createEl('button', {
			cls: 'notia-block-btn is-grip',
			attr: { 'aria-label': this.t('blockActions'), type: 'button' },
		});
		grip.setAttribute('data-tooltip', this.t('blockActions'));
		setIcon(grip, 'grip-vertical');
		grip.addEventListener('mousedown', (evt) => evt.preventDefault());
		grip.addEventListener('click', (evt) => this.openBlockMenu(evt));
		this.gutterEl = gutter;
		return gutter;
	}

	private hideGutter(): void {
		this.gutterEl?.removeClass('is-visible');
		this.gutterLine = -1;
	}

	private showGutterForLine(view: EditorView, lineNumber: number): void {
		const doc = view.state.doc;
		if (lineNumber < 1 || lineNumber > doc.lines) return this.hideGutter();
		const line = doc.line(lineNumber);
		if (!line.text.trim() || this.inFrontmatter(view, lineNumber)
			|| /^\s*(```|~~~|\|)/.test(line.text)) {
			return this.hideGutter();
		}
		const coords = view.coordsAtPos(line.from);
		if (!coords) return this.hideGutter();
		const gutter = this.ensureGutter();
		this.gutterView = view;
		this.gutterLine = lineNumber;
		this.gutterText = this.blockText(view)?.text ?? '';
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
		const anchor = /^#{1,6}\s/.test(line.text) ? coords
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
		const lineEl = view.domAtPos(line.from).node.parentElement
			?.closest('.cm-line');
		// The chevron DOM only materialises on hover for some
		// lines (headings measured null at gutter time), so also
		// derive foldability from the text: heading, callout, or
		// a list item whose next non-blank line is more indented.
		const indentOf = (text: string): number =>
			text.match(/^\s*/)?.[0].replace(/\t/g, '    ').length ?? 0;
		let hasChildren = false;
		if (/^\s*([-*+]|\d+[.)])\s/.test(line.text)) {
			for (let i = lineNumber + 1; i <= doc.lines; i++) {
				const next = doc.line(i).text;
				if (!next.trim()) continue;
				hasChildren = indentOf(next) > indentOf(line.text);
				break;
			}
		}
		const foldable = !!lineEl?.querySelector('.collapse-indicator')
			|| /^#{1,6}\s/.test(line.text)
			|| /^\s*>\s*\[!/.test(line.text)
			|| hasChildren;
		const btn = Platform.isMobile ? 44 : 24;
		const gap = foldable ? 28 : 6;
		const paneEl = view.dom.closest('.workspace-leaf');
		const paneLeft = paneEl ? this.cachedRect(paneEl).left : 0;
		let left = anchor.left - btn * 2 - gap;
		let compact = false;
		if (left < paneLeft + 2) {
			left = anchor.left - btn - gap;
			compact = true;
		}
		if (left < paneLeft + 2) return this.hideGutter();
		gutter.toggleClass('is-compact', compact);
		// Vertically centre on the first line (headings included).
		const top = coords.top + (coords.bottom - coords.top) / 2 - 12;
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

	private blockText(view: EditorView): { text: string; from: number; to: number } | null {
		if (this.gutterLine < 1) return null;
		const doc = view.state.doc;
		const lines = doc.toString().split('\n');
		const [start, end] = blockRange(lines, this.gutterLine - 1);
		const from = doc.line(start + 1).from;
		const to = doc.line(end + 1).to;
		return { text: doc.sliceString(from, to), from, to };
	}

	private addBlockBelow(): void {
		const view = this.gutterView;
		if (!view) return;
		const block = this.blockText(view);
		if (!block || !this.verifyBlock(view, block)) {
			new Notice(this.t('blockChanged'));
			this.hideGutter();
			return;
		}
		view.dispatch({
			changes: { from: block.to, insert: '\n\n/' },
			selection: { anchor: block.to + 3 },
			userEvent: 'input.type',
		});
		view.focus();
		this.hideGutter();
	}

	/** Menu actions re-check the block text: if the document changed
	 * under the open handle, act on nothing rather than wrong text. */
	private verifyBlock(
		view: EditorView, block: { text: string; from: number; to: number },
	): boolean {
		return view.state.doc.sliceString(block.from, block.to) === block.text
			&& block.text === this.gutterText;
	}

	private moveBlock(direction: -1 | 1): void {
		const view = this.gutterView;
		if (!view || this.gutterLine < 1) return;
		const doc = view.state.doc;
		const lines = doc.toString().split('\n');
		const [start, end] = blockRange(lines, this.gutterLine - 1);
		const moved = moveBlockLines(lines, start, end, direction);
		if (!moved) return;
		// Replace only the swapped span, not the whole document:
		// a full replace reset scroll/selection and made undo
		// restore the entire note instead of one block move.
		let lo = 0;
		while (lo < lines.length && lines[lo] === moved[lo]) lo++;
		let hi = lines.length - 1;
		while (hi > lo && lines[hi] === moved[hi]) hi--;
		const from = doc.line(lo + 1).from;
		const to = doc.line(hi + 1).to;
		view.dispatch({
			changes: { from, to, insert: moved.slice(lo, hi + 1).join('\n') },
		});
		view.focus();
		this.hideGutter();
	}

	private openBlockMenu(evt: MouseEvent): void {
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
		// Boundary state: move up/down grey out at the edges
		// instead of offering a click that does nothing.
		const lines = view.state.doc.toString().split('\n');
		const [start, end] = blockRange(lines, this.gutterLine - 1);
		const canUp = !!moveBlockLines(lines, start, end, -1);
		const canDown = !!moveBlockLines(lines, start, end, 1);
		const menu = new Menu();
		menu.addItem((item) => item
			.setTitle(this.t('blockCopy'))
			.setIcon('copy')
			.onClick(() => {
				if (stale()) return;
				navigator.clipboard.writeText(block.text)
					.then(() => new Notice(this.t('blockCopied')))
					.catch(() => new Notice(this.t('blockCopyFailed')));
			}));
		menu.addItem((item) => item
			.setTitle(this.t('moveUp'))
			.setIcon('arrow-up')
			.setDisabled(!canUp)
			.onClick(() => { if (!stale()) this.moveBlock(-1); }));
		menu.addItem((item) => item
			.setTitle(this.t('moveDown'))
			.setIcon('arrow-down')
			.setDisabled(!canDown)
			.onClick(() => { if (!stale()) this.moveBlock(1); }));
		menu.addItem((item) => item
			.setTitle(this.t('blockDuplicate'))
			.setIcon('copy-plus')
			.onClick(() => {
				if (stale()) return;
				view.dispatch({
					changes: { from: block.to, insert: `\n\n${block.text}` },
				});
				view.focus();
			}));
		menu.addSeparator();
		const turns: [BlockKind, TranslationKey, string][] = [
			['text', 'turnText', 'type'],
			['h1', 'turnH1', 'heading-1'],
			['h2', 'turnH2', 'heading-2'],
			['h3', 'turnH3', 'heading-3'],
			['todo', 'turnTodo', 'check-square'],
			['quote', 'turnQuote', 'quote'],
			['bullet', 'turnBullet', 'list'],
		];
		for (const [kind, label, icon] of turns) {
			menu.addItem((item) => item
				.setTitle(`${this.t('blockTurnInto')}: ${this.t(label)}`)
				.setIcon(icon)
				.onClick(() => {
					if (stale()) return;
					// Whole block converts (headings: first line only,
					// a heading cannot span lines). Conversion is
					// lossy (markers/indent), so offer undo.
					const converted = convertBlockLines(
						block.text.split('\n'), kind,
					).join('\n');
					if (converted === block.text) return;
					view.dispatch({
						changes: { from: block.from, to: block.to, insert: converted },
					});
					view.focus();
					this.undoNotice(
						`${this.t('blockTurnInto')}: ${this.t(label)}`,
						() => {
							const doc = view.state.doc;
							const endPos = block.from + converted.length;
							if (doc.sliceString(block.from, endPos) !== converted) {
								new Notice(this.t('blockChanged'));
								return;
							}
							view.dispatch({
								changes: { from: block.from, to: endPos, insert: block.text },
							});
							view.focus();
						},
					);
				}));
		}
		menu.addSeparator();
		menu.addItem((item) => item
			.setTitle(this.t('blockDelete'))
			.setIcon('trash')
			.setWarning(true)
			.onClick(() => {
				if (stale()) return;
				const doc = view.state.doc;
				let to = block.to;
				// Swallow one following blank line so no gap is left.
				if (doc.sliceString(to, to + 2) === '\n\n') to += 2;
				else if (doc.sliceString(to, to + 1) === '\n') to += 1;
				const removed = doc.sliceString(block.from, to);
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
			}));
		menu.showAtMouseEvent(evt);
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
			const onMove = (evt: MouseEvent): void => {
				if (!eligible() || moveQueued) return;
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
				// Keep the gutter while the pointer travels onto it.
				window.setTimeout(() => {
					if (!this.gutterEl?.matches(':hover')) this.hideGutter();
				}, 120);
			};
			const onScroll = (): void => this.hideGutter();
			view.dom.addEventListener('mousemove', onMove);
			view.dom.addEventListener('mouseleave', onLeave);
			view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
			return {
				update: (update: ViewUpdate): void => {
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
		const input = pane.createEl('input', {
			cls: 'notia-modal-input',
			attr: {
				type: 'text',
				placeholder: t(isCover ? 'coverDesc' : 'iconDesc'),
				'aria-label': t(isCover ? 'coverTitle' : 'iconTitle'),
			},
		});
		input.value = rawTokenCurrent ? '' : this.current;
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
		} else {
			pane.createDiv({
				cls: 'notia-picker-label', text: t('coverGradients'),
			});
			const grid = pane.createDiv({ cls: 'notia-gradient-grid' });
			for (const [token, css] of Object.entries(COVER_GRADIENTS)) {
				// Friendly name only; the stored token stays internal.
				const name = token.replace(/^(gradient|pattern)-/, '')
					.replace(/^./, (c) => c.toUpperCase());
				const btn = grid.createEl('button', {
					cls: 'notia-gradient-btn',
					attr: {
						type: 'button',
						'aria-label': `${t('coverGradients')}: ${name}`,
						'aria-pressed': 'false',
						title: name,
					},
				});
				btn.dataset.notiaValue = token;
				btn.setAttribute('style', `background: ${css}`);
				btn.addEventListener('click', () => select(token));
			}
		}

		// Images already in the vault: newest first, searchable,
		// paged — a large vault must not render thousands of tiles
		// or bury recent images behind arbitrary order.
		const allImages = this.app.vault.getFiles()
			.filter((f) => /^(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(f.extension))
			.sort((a, b) => b.stat.mtime - a.stat.mtime
				|| a.path.localeCompare(b.path));
		if (allImages.length) {
			pane.createDiv({
				cls: 'notia-picker-label', text: t('vaultImages'),
			});
			const search = pane.createEl('input', {
				cls: 'notia-modal-input notia-vault-search',
				attr: {
					type: 'search',
					placeholder: t('vaultImagesSearch'),
					'aria-label': t('vaultImagesSearch'),
				},
			});
			const list = pane.createDiv({
				cls: 'notia-vault-images'
					+ (isCover ? ' is-cover' : ' is-icon'),
			});
			const empty = pane.createDiv({
				cls: 'notia-vault-empty is-hidden',
				text: t('vaultImagesNoResults'),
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
				empty.toggleClass('is-hidden', images.length > 0);
				list.toggleClass('is-hidden', images.length === 0);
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
		input.addEventListener('input', () => {
			validateInput();
			pane.dispatchEvent(new CustomEvent('notia-pending', {
				detail: presetPending,
			}));
		});
		input.addEventListener('keydown', (evt) => {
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
			window.setTimeout(() => input.focus(), 50);
		}
		// Referenced so the icon parse is not dead code when the
		// current value is a plain emoji (preview covers it).
		void currentIcon;
	}

	private genCleanup: (() => void) | null = null;

	/**
	 * Make-your-own cover: parametric generator inside the picker.
	 * Live preview on top, one main action (shuffle), then style
	 * thumbnails, palette dots, a few sliders; fine-tuning and the
	 * title overlay stay folded until asked for. Nothing is written
	 * until Apply — this only reports params upward.
	 * Returns a cleanup for timers/frames.
	 */
	private buildCoverGenerator(
		pane: HTMLElement,
		initial: CoverGenParams,
		onChange: (params: CoverGenParams) => void,
	): () => void {
		const t = (key: TranslationKey) => this.plugin.t(key);
		const win = pane.ownerDocument.defaultView ?? window;
		const params: CoverGenParams = {
			...initial,
			custom: initial.custom ? { ...initial.custom } : null,
		};
		let lastPos: CoverTitlePos = params.pos !== 'none' ? params.pos : 'bl';
		const emit = (): void => onChange(params);
		const styleKeys: Record<CoverStyle, TranslationKey> = {
			hills: 'coverStyleHills', waves: 'coverStyleWaves',
			contour: 'coverStyleContour', arch: 'coverStyleArch',
			night: 'coverStyleNight', dots: 'coverStyleDots',
			ridge: 'coverStyleRidge', blobs: 'coverStyleBlobs',
			gradient: 'coverStyleGradient', grid: 'coverStyleGrid',
			bauhaus: 'coverStyleBauhaus', flow: 'coverStyleFlow',
		};
		const paletteKeys: Record<string, TranslationKey> = {
			warm: 'coverPaletteWarm', mist: 'coverPaletteMist',
			sea: 'coverPaletteSea', matcha: 'coverPaletteMatcha',
			sakura: 'coverPaletteSakura', night: 'coverPaletteNight',
			terra: 'coverPaletteTerra', lemon: 'coverPaletteLemon',
			grape: 'coverPaletteGrape', ink: 'coverPaletteInk',
			mint: 'coverPaletteMint', dusk: 'coverPaletteDusk',
		};

		// Live preview.
		const previewWrap = pane.createDiv({ cls: 'notia-gen-preview' });
		const previewImg = previewWrap.createEl('img', {
			cls: 'notia-gen-preview-img',
			attr: { alt: '', 'aria-label': t('coverGenPreview') },
		});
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

		// Main action + seed.
		const actions = pane.createDiv({ cls: 'notia-gen-actions' });
		const shuffleBtn = actions.createEl('button', {
			cls: 'notia-gen-shuffle mod-cta',
			attr: {
				type: 'button',
				'aria-label': t('coverGenShuffle'),
				title: t('coverGenShuffle'),
			},
		});
		setIcon(shuffleBtn.createSpan({ cls: 'notia-gen-btn-icon' }), 'shuffle');
		const seedInput = actions.createEl('input', {
			cls: 'notia-modal-input notia-gen-seed',
			attr: {
				type: 'text', maxlength: '64',
				placeholder: t('coverGenSeed'),
				'aria-label': t('coverGenSeed'),
			},
		});
		seedInput.value = params.seed;
		const diceBtn = actions.createEl('button', {
			cls: 'notia-gen-dice',
			attr: {
				type: 'button',
				'aria-label': t('coverGenSeedRandom'),
				title: t('coverGenSeedRandom'),
			},
		});
		setIcon(diceBtn, 'dices');

		// Style thumbnails: one scroll row, expandable to a grid.
		const styleHead = pane.createDiv({ cls: 'notia-gen-style-head' });
		styleHead.createDiv({
			cls: 'notia-picker-label', text: t('coverGenStyle'),
		});
		const expandBtn = styleHead.createEl('button', {
			cls: 'notia-gen-expand',
			text: t('coverGenExpand'),
			attr: { type: 'button', 'aria-expanded': 'false' },
		});
		const styleRow = pane.createDiv({ cls: 'notia-gen-styles' });
		expandBtn.addEventListener('click', () => {
			const open = !styleRow.hasClass('is-expanded');
			styleRow.toggleClass('is-expanded', open);
			expandBtn.setText(t(open
				? 'coverGenCollapse' : 'coverGenExpand'));
			expandBtn.setAttribute('aria-expanded', String(open));
		});
		const styleBtns = new Map<CoverStyle, HTMLButtonElement>();
		const styleThumbs = new Map<CoverStyle, HTMLImageElement>();
		for (const style of COVER_STYLES) {
			const btn = styleRow.createEl('button', {
				cls: 'notia-gen-style-btn',
				attr: { type: 'button', 'aria-pressed': 'false' },
			});
			const img = btn.createEl('img', {
				cls: 'notia-gen-style-thumb', attr: { alt: '' },
			});
			btn.createSpan({ cls: 'notia-gen-style-name', text: t(styleKeys[style]) });
			btn.addEventListener('click', () => {
				params.style = style;
				syncPressed();
				emit();
				renderPreview();
			});
			styleBtns.set(style, btn);
			styleThumbs.set(style, img);
		}
		let thumbTimer = 0;
		const renderThumbsNow = (): void => {
			for (const style of COVER_STYLES) {
				const img = styleThumbs.get(style);
				if (!img) continue;
				img.src = coverSvgDataUri({
					...params, style,
					pos: 'none', title: '', sub: '', ratio: 'cover',
					grain: false, vignette: false,
				});
			}
		};
		const renderThumbsSoon = (): void => {
			win.clearTimeout(thumbTimer);
			thumbTimer = win.setTimeout(renderThumbsNow, 150);
		};

		// Palette dots + custom three colours.
		pane.createDiv({ cls: 'notia-picker-label', text: t('coverGenPalette') });
		const paletteRow = pane.createDiv({ cls: 'notia-gen-palettes' });
		const paletteBtns = new Map<string, HTMLButtonElement>();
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
				`background: linear-gradient(135deg, ${palette.bg} 0 34%, `
				+ `${palette.c[1]} 34% 67%, ${palette.c[3]} 67% 100%)`);
			btn.addEventListener('click', () => {
				params.palette = palette.id;
				params.custom = null;
				syncPressed();
				syncCustomInputs();
				emit();
				renderPreview();
				renderThumbsSoon();
			});
			paletteBtns.set(palette.id, btn);
		}
		const customRow = pane.createDiv({ cls: 'notia-gen-custom' });
		const colorInputs: Record<'bg' | 'main' | 'accent', HTMLInputElement> =
			{} as Record<'bg' | 'main' | 'accent', HTMLInputElement>;
		const colorFields: ['bg' | 'main' | 'accent', TranslationKey][] = [
			['bg', 'coverGenCustomBg'],
			['main', 'coverGenCustomMain'],
			['accent', 'coverGenCustomAccent'],
		];
		for (const [field, label] of colorFields) {
			const wrap = customRow.createEl('label', { cls: 'notia-gen-color' });
			const input = wrap.createEl('input', {
				cls: 'notia-gen-color-input',
				attr: { type: 'color', 'aria-label': t(label) },
			});
			wrap.createSpan({ text: t(label) });
			colorInputs[field] = input;
			input.addEventListener('input', () => {
				params.palette = 'custom';
				params.custom = {
					bg: colorInputs.bg.value,
					main: colorInputs.main.value,
					accent: colorInputs.accent.value,
				};
				syncPressed();
				emit();
				renderPreview();
				renderThumbsSoon();
			});
		}
		const syncCustomInputs = (): void => {
			const palette = resolvePalette(params);
			colorInputs.bg.value = palette.bg;
			colorInputs.main.value = palette.c[1];
			colorInputs.accent.value = palette.c[3];
		};
		const syncPressed = (): void => {
			for (const [style, btn] of styleBtns) {
				btn.setAttribute('aria-pressed', String(style === params.style));
				btn.toggleClass('is-active', style === params.style);
			}
			for (const [id, btn] of paletteBtns) {
				const active = params.palette === id;
				btn.setAttribute('aria-pressed', String(active));
				btn.toggleClass('is-active', active);
			}
		};

		// Sliders / chips / toggles, shared builders.
		const syncs: (() => void)[] = [];
		type SliderKey = 'density' | 'amp' | 'scale' | 'shiftX' | 'shiftY'
			| 'radius' | 'tsize' | 'tspace';
		const addSlider = (
			parent: HTMLElement, key: SliderKey, label: TranslationKey,
			min: number, max: number, unit = '',
		): void => {
			const row = parent.createDiv({ cls: 'notia-gen-slider-row' });
			row.createSpan({ cls: 'notia-gen-slider-label', text: t(label) });
			const input = row.createEl('input', {
				cls: 'notia-gen-slider',
				attr: {
					type: 'range', min: String(min), max: String(max),
					step: '1', 'aria-label': t(label),
				},
			});
			const value = row.createSpan({ cls: 'notia-gen-slider-value' });
			const sync = (): void => {
				input.value = String(params[key]);
				value.setText(`${params[key]}${unit}`);
				const pct = (params[key] - min) / (max - min) * 100;
				input.setAttribute('style', `--notia-gen-fill: ${pct}%`);
			};
			input.addEventListener('input', () => {
				params[key] = Number(input.value);
				value.setText(`${params[key]}${unit}`);
				const pct = (params[key] - min) / (max - min) * 100;
				input.setAttribute('style', `--notia-gen-fill: ${pct}%`);
				emit();
				renderPreview();
			});
			syncs.push(sync);
			sync();
		};
		const addChips = <T extends string>(
			parent: HTMLElement, label: TranslationKey,
			options: { value: T; label: string }[],
			get: () => T, set: (value: T) => void,
		): void => {
			const row = parent.createDiv({ cls: 'notia-gen-chip-row' });
			row.createSpan({ cls: 'notia-gen-chip-label', text: t(label) });
			const chips = row.createDiv({ cls: 'notia-gen-chips' });
			const btns = new Map<T, HTMLButtonElement>();
			const sync = (): void => {
				for (const [value, btn] of btns) {
					btn.setAttribute('aria-pressed', String(value === get()));
					btn.toggleClass('is-active', value === get());
				}
			};
			for (const option of options) {
				const btn = chips.createEl('button', {
					cls: 'notia-gen-chip', text: option.label,
					attr: { type: 'button', 'aria-pressed': 'false' },
				});
				btn.addEventListener('click', () => {
					set(option.value);
					sync();
					emit();
					renderPreview();
				});
				btns.set(option.value, btn);
			}
			syncs.push(sync);
			sync();
		};
		const addToggle = (
			parent: HTMLElement, label: TranslationKey,
			get: () => boolean, set: (value: boolean) => void,
			after?: () => void,
		): void => {
			const row = parent.createEl('label', { cls: 'notia-gen-toggle' });
			row.createSpan({ text: t(label) });
			const input = row.createEl('input', {
				cls: 'notia-gen-toggle-input',
				attr: { type: 'checkbox', 'aria-label': t(label) },
			});
			const sync = (): void => { input.checked = get(); };
			input.addEventListener('change', () => {
				set(input.checked);
				emit();
				renderPreview();
				after?.();
			});
			syncs.push(sync);
			sync();
		};

		const sliders = pane.createDiv({ cls: 'notia-gen-sliders' });
		addSlider(sliders, 'density', 'coverGenDensity', 1, 10);
		addSlider(sliders, 'amp', 'coverGenAmp', 0, 100);
		addSlider(sliders, 'scale', 'coverGenScale', 50, 180, '%');

		// Fine-tune, folded by default.
		const moreBtn = pane.createEl('button', {
			cls: 'notia-gen-more',
			attr: { type: 'button', 'aria-expanded': 'false' },
		});
		moreBtn.createSpan({ text: t('coverGenMore') });
		setIcon(moreBtn.createSpan({ cls: 'notia-gen-more-icon' }),
			'chevron-down');
		const morePane = pane.createDiv({ cls: 'notia-gen-more-pane is-hidden' });
		moreBtn.addEventListener('click', () => {
			const open = morePane.hasClass('is-hidden');
			morePane.toggleClass('is-hidden', !open);
			moreBtn.setAttribute('aria-expanded', String(open));
		});
		const moreSliders = morePane.createDiv({ cls: 'notia-gen-sliders' });
		addSlider(moreSliders, 'shiftX', 'coverGenShiftX', -50, 50);
		addSlider(moreSliders, 'shiftY', 'coverGenShiftY', -50, 50);
		addChips<CoverRatio>(morePane, 'coverGenRatio', [
			{ value: 'cover', label: '2.5:1' },
			{ value: 'wide', label: '3:1' },
			{ value: '169', label: '16:9' },
			{ value: '43', label: '4:3' },
			{ value: '11', label: '1:1' },
		], () => params.ratio, (value) => { params.ratio = value; });
		const radiusSliders = morePane.createDiv({ cls: 'notia-gen-sliders' });
		addSlider(radiusSliders, 'radius', 'coverGenRadius', 0, 60);
		addToggle(morePane, 'coverGenGrain',
			() => params.grain, (value) => { params.grain = value; });
		addToggle(morePane, 'coverGenVignette',
			() => params.vignette, (value) => { params.vignette = value; });
		addToggle(morePane, 'coverGenOrb',
			() => params.orb, (value) => { params.orb = value; },
			renderThumbsSoon);

		// Title overlay, off by default, folded until switched on.
		const titleRow = pane.createEl('label', { cls: 'notia-gen-toggle' });
		titleRow.createSpan({ text: t('coverGenTitle') });
		const titleToggle = titleRow.createEl('input', {
			cls: 'notia-gen-toggle-input',
			attr: { type: 'checkbox', 'aria-label': t('coverGenTitle') },
		});
		const titlePane = pane.createDiv({ cls: 'notia-gen-title-pane' });
		const titleInput = titlePane.createEl('input', {
			cls: 'notia-modal-input',
			attr: {
				type: 'text', maxlength: '40',
				placeholder: t('coverGenTitlePlaceholder'),
				'aria-label': t('coverGenTitlePlaceholder'),
			},
		});
		titleInput.value = params.title;
		const subInput = titlePane.createEl('input', {
			cls: 'notia-modal-input',
			attr: {
				type: 'text', maxlength: '60',
				placeholder: t('coverGenSubPlaceholder'),
				'aria-label': t('coverGenSubPlaceholder'),
			},
		});
		subInput.value = params.sub;
		titleInput.addEventListener('input', () => {
			params.title = titleInput.value;
			emit();
			renderPreview();
		});
		subInput.addEventListener('input', () => {
			params.sub = subInput.value;
			emit();
			renderPreview();
		});
		addChips<CoverTitlePos>(titlePane, 'coverGenPos', [
			{ value: 'bl', label: t('coverGenPosBl') },
			{ value: 'tl', label: t('coverGenPosTl') },
			{ value: 'c', label: t('coverGenPosC') },
			{ value: 'br', label: t('coverGenPosBr') },
		], () => params.pos, (value) => {
			params.pos = value;
			lastPos = value;
		});
		addChips<CoverFont>(titlePane, 'coverGenFont', [
			{ value: 'sans', label: t('coverGenFontSans') },
			{ value: 'serif', label: t('coverGenFontSerif') },
			{ value: 'mono', label: t('coverGenFontMono') },
		], () => params.font, (value) => { params.font = value; });
		addChips<CoverTitleColor>(titlePane, 'coverGenTextColor', [
			{ value: 'auto', label: t('coverGenColorAuto') },
			{ value: 'white', label: t('coverGenColorWhite') },
			{ value: 'dark', label: t('coverGenColorDark') },
			{ value: 'accent', label: t('coverGenColorAccent') },
		], () => params.tcolor, (value) => { params.tcolor = value; });
		const titleSliders = titlePane.createDiv({ cls: 'notia-gen-sliders' });
		addSlider(titleSliders, 'tsize', 'coverGenTextSize', 28, 120);
		addSlider(titleSliders, 'tspace', 'coverGenTextSpace', -2, 16);
		addToggle(titlePane, 'coverGenPill',
			() => params.pill, (value) => { params.pill = value; });
		addToggle(titlePane, 'coverGenShadow',
			() => params.shadow, (value) => { params.shadow = value; });
		const syncTitle = (): void => {
			const on = params.pos !== 'none';
			titleToggle.checked = on;
			titlePane.toggleClass('is-hidden', !on);
		};
		titleToggle.addEventListener('change', () => {
			if (titleToggle.checked) {
				params.pos = lastPos;
				if (!params.title) {
					params.title = this.file.basename;
					titleInput.value = params.title;
				}
			} else {
				if (params.pos !== 'none') lastPos = params.pos;
				params.pos = 'none';
			}
			syncTitle();
			for (const sync of syncs) sync();
			emit();
			renderPreview();
		});
		syncTitle();

		// Seed + shuffle wiring.
		seedInput.addEventListener('input', () => {
			params.seed = seedInput.value;
			emit();
			renderPreview();
			renderThumbsSoon();
		});
		const randomSeed = (): string =>
			String(Math.floor(Math.random() * 999999));
		diceBtn.addEventListener('click', () => {
			params.seed = randomSeed();
			seedInput.value = params.seed;
			emit();
			renderPreview();
			renderThumbsSoon();
		});
		shuffleBtn.addEventListener('click', () => {
			params.style = COVER_STYLES[
				Math.floor(Math.random() * COVER_STYLES.length)
			] ?? params.style;
			params.palette = COVER_PALETTES[
				Math.floor(Math.random() * COVER_PALETTES.length)
			]?.id ?? params.palette;
			params.custom = null;
			params.density = 2 + Math.floor(Math.random() * 8);
			params.amp = 25 + Math.floor(Math.random() * 70);
			params.scale = 75 + Math.round(Math.random() * 70);
			params.shiftX = Math.round((Math.random() - 0.5) * 36);
			params.shiftY = Math.round((Math.random() - 0.5) * 36);
			params.seed = randomSeed();
			seedInput.value = params.seed;
			syncPressed();
			syncCustomInputs();
			for (const sync of syncs) sync();
			emit();
			renderPreview();
			renderThumbsSoon();
		});

		syncPressed();
		syncCustomInputs();
		renderPreviewNow();
		renderThumbsNow();
		emit();
		return () => {
			if (raf) win.cancelAnimationFrame(raf);
			win.clearTimeout(thumbTimer);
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
			cls: 'notia-auto-emoji-btn', text: t('autoEmoji'),
			attr: { type: 'button', title: t('autoEmojiTip') },
		});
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
				setting?.openTabById('lambda23-notia');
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
			btn.setText(t('autoEmojiPicking'));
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
				btn.setText(t('autoEmoji'));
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
			chip.addEventListener('click', () => {
				active = key;
				search.value = '';
				chips.querySelectorAll('.notia-emoji-chip')
					.forEach((c) => {
						c.removeClass('is-active');
						c.setAttribute('aria-selected', 'false');
					});
				chip.addClass('is-active');
				chip.setAttribute('aria-selected', 'true');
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
	constructor(app: App, private plugin: NotiaPlugin) {
		super(app, plugin);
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

	getSettingDefinitions(): SettingDefinitionItem[] {
		const t = (key: TranslationKey) => this.plugin.t(key);
		const toggle = (
			name: TranslationKey, desc: TranslationKey,
			key: keyof NotiaSettings, defaultValue: boolean,
		): SettingDefinition => ({
			name: t(name),
			desc: t(desc),
			control: { type: 'toggle', key, defaultValue },
		});
		const themeOn = this.themeActive();
		const conflicts = this.conflicts();
		const autoOn = () => this.plugin.settings.autoEmojiEnabled;
		return [
			{
				name: t(themeOn ? 'themeActive' : 'themeInactive'),
				desc: themeOn ? undefined : t('openThemeGallery'),
				action: () => {
					if (themeOn) return;
					const setting = (this.app as unknown as {
						setting?: {
							open: () => void;
							openTabById: (id: string) => void;
						};
					}).setting;
					setting?.open();
					setting?.openTabById('appearance');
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
				],
			},
			{
				type: 'group', heading: t('settingPage'),
				items: [
					toggle('propertyPills', 'propertyPillsDesc', 'propertyPills', true),
					toggle('relativeDates', 'relativeDatesDesc', 'relativeDates', true),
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
		const customCss = (this.app as unknown as {
			customCss?: { theme?: string };
		}).customCss;
		return customCss?.theme === 'Lambda23 Notia';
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
		const { containerEl } = this;
		const plugin = this.plugin;
		const t = (key: TranslationKey) => plugin.t(key);
		containerEl.empty();
		const themeOn = this.themeActive();
		const status = new Setting(containerEl)
			.setName(t(themeOn ? 'themeActive' : 'themeInactive'))
			.setClass('notia-theme-status');
		if (!themeOn) {
			status.addButton((btn) => btn
				.setButtonText(t('openThemeGallery'))
				.onClick(() => {
					const setting = (this.app as unknown as {
						setting?: {
							open: () => void;
							openTabById: (id: string) => void;
						};
					}).setting;
					setting?.open();
					setting?.openTabById('appearance');
				}));
		}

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
		const fontSetting = new Setting(containerEl)
			.setName(t('pageFont'))
			.setDesc(t('pageFontDesc'));
		fontSetting.setDisabled(!themeOn);
		fontSetting.addDropdown((dropdown) => dropdown
				.addOption('default', t('fontDefault'))
				.addOption('serif', t('fontSerif'))
				.addOption('mono', t('fontMono'))
				.setValue(plugin.settings.pageFont)
				.onChange(async (value) => {
					plugin.settings.pageFont = value as PageFont;
					await plugin.applySettings();
				}));

		heading('settingPage');
		toggle('propertyPills', 'propertyPillsDesc', 'propertyPills');
		toggle('relativeDates', 'relativeDatesDesc', 'relativeDates');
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
