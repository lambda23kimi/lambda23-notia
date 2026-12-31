import { Platform } from 'obsidian';
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import {
	buildDragBlocks, dragBlockAt, minimalTextEdit, moveBlockTo,
} from './logic';
import type { DragBlockNode, DragWhere } from './logic';

export interface BlockDragHost {
	indentUnit(): string;
	onStale(): void;
	onDrop(): void;
}

interface DropVariant {
	target: DragBlockNode;
	where: DragWhere;
	parentLine: number | null;
	key: string;
}

interface VariantGeometry {
	key: string;
	variant: DropVariant;
	y: number;
	left: number;
}

interface PendingDrag {
	x: number;
	y: number;
	view: EditorView;
	line: number;
	doc: Document;
	win: Window;
	cleanup: () => void;
}

interface ActiveDrag {
	view: EditorView;
	doc: Document;
	source: DragBlockNode;
	blocks: DragBlockNode[];
	lines: string[];
	docLength: number;
	variants: DropVariant[];
	anchors: Map<number, number | null>;
	contentLeft: number;
	contentRight: number;
	indentStep: number;
	drop: HTMLElement;
	guide: HTMLElement;
	variant: DropVariant | null;
	parentPos: number | null;
	cleanup: () => void;
}

const setDraggingLines = StateEffect.define<number[]>();
const setDropLine = StateEffect.define<number | null>();
const draggingLineDeco = Decoration.line({ class: 'notia-block-dragging-line' });
const droppingLineDeco = Decoration.line({ class: 'notia-block-dropping-line' });

const draggingLinesField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(value, tr) {
		let next = value.map(tr.changes);
		for (const effect of tr.effects) {
			if (!effect.is(setDraggingLines)) continue;
			next = effect.value.length
				? Decoration.set(
					effect.value.map((pos) => draggingLineDeco.range(pos)),
					true,
				)
				: Decoration.none;
		}
		return next;
	},
	provide: (field) => EditorView.decorations.from(field),
});

const droppingLineField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(value, tr) {
		let next = value.map(tr.changes);
		for (const effect of tr.effects) {
			if (!effect.is(setDropLine)) continue;
			next = effect.value === null
				? Decoration.none
				: Decoration.set([droppingLineDeco.range(effect.value)]);
		}
		return next;
	},
	provide: (field) => EditorView.decorations.from(field),
});

export const blockDragDecorations = [draggingLinesField, droppingLineField];

/**
 * Pointer drag for the block handle. Modelled on obsidian-outliner's
 * drag and drop: the dragged block dims with an accent wash, a 4px
 * accent drop line follows the pointer at the target block's indent
 * (with a dashed guide for nested levels), the target parent row gets
 * the dropping highlight, Escape cancels and the handle click is
 * suppressed after a drag so the action menu does not pop up.
 */
export class BlockDragController {
	private pending: PendingDrag | null = null;
	private state: ActiveDrag | null = null;
	private suppressClick = false;
	private suppressTimer: number | null = null;
	private suppressTimerWin: Window | null = null;
	private releaseCleanup: (() => void) | null = null;

	constructor(private readonly host: BlockDragHost) {}

	isBusy(): boolean {
		return !!this.pending || !!this.state;
	}

	/** True once after a drag gesture started; swallows the trailing click. */
	consumeSuppressedClick(): boolean {
		if (!this.suppressClick) return false;
		this.suppressClick = false;
		return true;
	}

	begin(evt: MouseEvent, view: EditorView | null, line: number): void {
		if (evt.button !== 0 || !view || line < 1 || Platform.isMobile) return;
		this.cancel();
		this.clearReleaseHold();
		this.clearSuppressTimer();
		this.suppressClick = false;
		evt.preventDefault();
		evt.stopPropagation();
		const doc = view.dom.ownerDocument;
		const win = doc.defaultView ?? window;
		const onMove = (e: MouseEvent): void => this.onMouseMove(e);
		const onUp = (e: MouseEvent): void => this.onMouseUp(e);
		const onKey = (e: KeyboardEvent): void => {
			if (e.key !== 'Escape') return;
			e.preventDefault();
			// Escape ends the gesture while the button is still down;
			// hold click suppression until that release so it cannot
			// fall through to the handle's action menu.
			this.cancel(true);
		};
		const onBlur = (): void => this.cancel();
		doc.addEventListener('mousemove', onMove, true);
		doc.addEventListener('mouseup', onUp, true);
		doc.addEventListener('keydown', onKey, true);
		win.addEventListener('blur', onBlur);
		const cleanup = (): void => {
			doc.removeEventListener('mousemove', onMove, true);
			doc.removeEventListener('mouseup', onUp, true);
			doc.removeEventListener('keydown', onKey, true);
			win.removeEventListener('blur', onBlur);
		};
		this.pending = {
			x: evt.clientX, y: evt.clientY, view, line, doc, win, cleanup,
		};
	}

	private onMouseMove(evt: MouseEvent): void {
		if (!this.pending && !this.state) return;
		if ((evt.buttons & 1) === 0) {
			this.cancel();
			return;
		}
		if (this.state) {
			this.updateDrag(evt.clientX, evt.clientY);
			return;
		}
		const pending = this.pending;
		if (!pending) return;
		if (Math.hypot(evt.clientX - pending.x, evt.clientY - pending.y) < 4) return;
		this.startDrag(pending, evt);
		if (this.state) this.updateDrag(evt.clientX, evt.clientY);
	}

	private onMouseUp(_evt: MouseEvent): void {
		const state = this.state;
		if (state) {
			if (state.variant) this.applyDrop(state, state.variant);
			this.finish();
			return;
		}
		this.cancel();
	}

	private startDrag(pending: PendingDrag, evt: MouseEvent): void {
		const { view } = pending;
		if (!view.dom.isConnected) {
			this.cancel();
			return;
		}
		const raw = view.state.doc.toString();
		const lines = raw.split('\n');
		const blocks = buildDragBlocks(lines);
		const source = dragBlockAt(blocks, pending.line - 1);
		if (!source) {
			this.cancel();
			return;
		}
		const variants = this.collectVariants(blocks, source);
		if (!variants.length) {
			this.cancel();
			return;
		}
		const doc = pending.doc;
		const viewRect = this.contentRect(view);
		const drop = doc.body.createDiv({ cls: 'notia-block-dropzone' });
		const guide = doc.body.createDiv({ cls: 'notia-block-dropzone-guide' });
		const linePositions: number[] = [];
		for (let i = source.start; i <= source.end; i++) {
			linePositions.push(view.state.doc.line(i + 1).from);
		}
		try {
			view.dispatch({ effects: [setDraggingLines.of(linePositions)] });
		} catch {
			drop.remove();
			guide.remove();
			this.cancel();
			return;
		}
		doc.body.addClass('notia-block-dragging');
		this.pending = null;
		this.suppressClick = true;
		this.state = {
			view, doc, source, blocks, lines,
			docLength: raw.length,
			variants,
			anchors: new Map(),
			contentLeft: viewRect.left,
			contentRight: viewRect.right,
			indentStep: this.indentStep(view),
			drop, guide,
			variant: null,
			parentPos: null,
			cleanup: pending.cleanup,
		};
		this.updateDrag(evt.clientX, evt.clientY);
	}

	private collectVariants(
		blocks: readonly DragBlockNode[], source: DragBlockNode,
	): DropVariant[] {
		const variants: DropVariant[] = [];
		for (const target of blocks) {
			const isSelf = target.start === source.start && target.end === source.end;
			const withinSource = target.start >= source.start
				&& target.end <= source.end;
			if (!isSelf && withinSource) continue;
			if (!source.isList && target.indent > 0) continue;
			const parent = target.parent !== null ? blocks[target.parent] : null;
			const parentLine = parent ? parent.start : null;
			variants.push({
				target, where: 'before', parentLine,
				key: `${target.start}:${target.end}:before`,
			});
			variants.push({
				target, where: 'after', parentLine,
				key: `${target.start}:${target.end}:after`,
			});
			if (source.isList && target.isList && !isSelf
				&& target.children.length === 0) {
				variants.push({
					target, where: 'inside', parentLine: target.start,
					key: `${target.start}:${target.end}:inside`,
				});
			}
		}
		return variants;
	}

	private contentRect(view: EditorView): { left: number; right: number } {
		const line = view.contentDOM.querySelector<HTMLElement>('.cm-line');
		const rect = line?.getBoundingClientRect();
		if (rect && rect.width > 0) return { left: rect.left, right: rect.right };
		const fallback = view.contentDOM.getBoundingClientRect();
		return { left: fallback.left, right: fallback.right };
	}

	private indentStep(view: EditorView): number {
		const raw = getComputedStyle(view.dom).getPropertyValue('--list-indent')
			.trim();
		const parsed = parseFloat(raw);
		if (Number.isFinite(parsed) && parsed > 0) return parsed;
		const unit = this.host.indentUnit();
		const cols = unit === '\t' ? 4 : Math.max(1, unit.length);
		return Math.max(1, view.defaultCharacterWidth * cols);
	}

	private variantGeometry(
		state: ActiveDrag, variant: DropVariant,
	): { y: number; left: number } | null {
		const doc = state.view.state.doc;
		const { target, where } = variant;
		const firstNo = target.start + 1;
		const lastNo = target.end + 1;
		if (firstNo < 1 || lastNo > doc.lines) return null;
		const firstLine = doc.line(firstNo);
		let anchor = state.anchors.get(target.start);
		if (anchor === undefined) {
			anchor = this.lineAnchorX(state.view, firstLine.from);
			state.anchors.set(target.start, anchor);
		}
		if (anchor === null) return null;
		const edgeLine = where === 'before' ? firstLine : doc.line(lastNo);
		const edgeCoords = state.view.coordsAtPos(
			where === 'before' ? edgeLine.from : edgeLine.to);
		if (!edgeCoords) return null;
		let left = anchor;
		if (where === 'inside') left += state.indentStep;
		const y = where === 'before' ? edgeCoords.top : edgeCoords.bottom;
		return { y, left };
	}

	/** Visual left edge of a block: the list marker when the line is a
	 * list item (nested items have inline padding, so coordsAtPos on
	 * line.from sits mid-padding), else the line box edge. Blocks
	 * rendered as widgets (callouts, tables, math) have no .cm-line;
	 * their first line's coords are the widget's left edge. */
	private lineAnchorX(view: EditorView, pos: number): number | null {
		try {
			const dom = view.domAtPos(pos);
			const node = dom.node;
			const el = (node.nodeType === 1 ? node as HTMLElement : node.parentElement)
				?.closest<HTMLElement>('.cm-line');
			if (el) {
				const checkbox = el.querySelector<HTMLInputElement>(
					'input.task-list-item-checkbox');
				const marker = el.querySelector<HTMLElement>('.cm-formatting-list');
				const rect = (checkbox ?? marker ?? el).getBoundingClientRect();
				return rect.left;
			}
		} catch {
			// Fall through to the coords fallback.
		}
		const coords = view.coordsAtPos(pos);
		return coords ? coords.left : null;
	}

	private updateDrag(clientX: number, clientY: number): void {
		const state = this.state;
		if (!state) return;
		if (!state.view.dom.isConnected
			|| state.view.state.doc.length !== state.docLength) {
			this.cancel();
			this.host.onStale();
			return;
		}
		const candidates: VariantGeometry[] = [];
		for (const variant of state.variants) {
			const geometry = this.variantGeometry(state, variant);
			if (!geometry) continue;
			candidates.push({ key: variant.key, variant, ...geometry });
		}
		if (!candidates.length) {
			this.hideDrop(state);
			return;
		}
		let nearestDy = Infinity;
		for (const candidate of candidates) {
			nearestDy = Math.min(nearestDy, Math.abs(clientY - candidate.y));
		}
		let chosen: VariantGeometry | null = null;
		let bestDx = Infinity;
		for (const candidate of candidates) {
			if (Math.abs(clientY - candidate.y) > nearestDy + 4) continue;
			const dx = Math.abs(clientX - candidate.left);
			if (dx < bestDx) {
				bestDx = dx;
				chosen = candidate;
			}
		}
		if (!chosen) {
			this.hideDrop(state);
			return;
		}
		state.variant = chosen.variant;
		const top = Math.round(chosen.y) - 2;
		state.drop.setCssProps({
			'--notia-drop-top': `${top}px`,
			'--notia-drop-left': `${Math.round(chosen.left)}px`,
			'--notia-drop-width': `${Math.max(0, state.contentRight - chosen.left)}px`,
		});
		state.drop.addClass('is-visible');
		const guideWidth = chosen.left - state.contentLeft;
		if (guideWidth > 1) {
			state.guide.setCssProps({
				'--notia-drop-top': `${top}px`,
				'--notia-drop-left': `${Math.round(state.contentLeft)}px`,
				'--notia-drop-width': `${Math.round(guideWidth)}px`,
				'--notia-drop-dash': `${Math.round(state.indentStep)}px`,
			});
			state.guide.addClass('is-visible');
		} else {
			state.guide.removeClass('is-visible');
		}
		const parentPos = chosen.variant.parentLine !== null
			? state.view.state.doc.line(chosen.variant.parentLine + 1).from
			: null;
		if (parentPos !== state.parentPos) {
			state.parentPos = parentPos;
			state.view.dispatch({
				effects: [setDropLine.of(parentPos)],
			});
		}
	}

	private hideDrop(state: ActiveDrag): void {
		state.variant = null;
		state.drop.removeClass('is-visible');
		state.guide.removeClass('is-visible');
		if (state.parentPos !== null) {
			state.parentPos = null;
			state.view.dispatch({ effects: [setDropLine.of(null)] });
		}
	}

	private applyDrop(state: ActiveDrag, variant: DropVariant): void {
		const { view } = state;
		if (!view.dom.isConnected
			|| view.state.doc.toString() !== state.lines.join('\n')) return;
		const next = moveBlockTo(
			state.lines, state.source, variant.target, variant.where,
			this.host.indentUnit(),
		);
		if (!next) return;
		const edit = minimalTextEdit(state.lines.join('\n'), next.join('\n'));
		if (!edit) {
			this.host.onDrop();
			return;
		}
		try {
			view.dispatch({
				changes: edit,
				userEvent: 'move.drop',
			});
			view.focus();
		} catch {
			this.host.onStale();
		}
		this.host.onDrop();
	}

	private finish(): void {
		const state = this.state;
		if (!state) return;
		state.cleanup();
		state.drop.remove();
		state.guide.remove();
		state.doc.body.removeClass('notia-block-dragging');
		try {
			state.view.dispatch({
				effects: [setDraggingLines.of([]), setDropLine.of(null)],
			});
		} catch {
			// View closed mid-drag.
		}
		this.state = null;
		const win = state.doc.defaultView;
		if (this.suppressClick && win) {
			this.suppressTimerWin = win;
			this.suppressTimer = win.setTimeout(() => {
				this.suppressClick = false;
				this.suppressTimer = null;
				this.suppressTimerWin = null;
			}, 0);
		}
	}

	private clearSuppressTimer(): void {
		if (this.suppressTimer === null) return;
		this.suppressTimerWin?.clearTimeout(this.suppressTimer);
		this.suppressTimer = null;
		this.suppressTimerWin = null;
	}

	/** Keep the trailing click from firing the handle menu until the
	 * gesture's mouse button is released. */
	private holdClickSuppression(doc: Document, win: Window): void {
		this.clearReleaseHold();
		// finish() may have queued a 0ms clear for a normal drop; keep
		// suppression armed until this held gesture's mouseup instead.
		this.clearSuppressTimer();
		this.suppressClick = true;
		const onUp = (): void => {
			doc.removeEventListener('mouseup', onUp, true);
			this.releaseCleanup = null;
			this.clearSuppressTimer();
			this.suppressTimerWin = win;
			this.suppressTimer = win.setTimeout(() => {
				this.suppressClick = false;
				this.suppressTimer = null;
				this.suppressTimerWin = null;
			}, 0);
		};
		doc.addEventListener('mouseup', onUp, true);
		this.releaseCleanup = () => doc.removeEventListener('mouseup', onUp, true);
	}

	private clearReleaseHold(): void {
		this.releaseCleanup?.();
		this.releaseCleanup = null;
	}

	cancel(armClick = false): void {
		const pending = this.pending;
		this.pending = null;
		if (pending) pending.cleanup();
		const state = this.state;
		this.finish();
		if (armClick && state) {
			const win = state.doc.defaultView;
			if (win) this.holdClickSuppression(state.doc, win);
		}
	}

	destroy(): void {
		this.clearReleaseHold();
		this.clearSuppressTimer();
		this.cancel();
		this.suppressClick = false;
	}
}

