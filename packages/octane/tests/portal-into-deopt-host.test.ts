import { describe, it, expect } from 'vitest';
import { mount, flushEffects } from './_helpers';
import { createElement, createPortal, flushSync, useState } from '../src/index.js';

// Regression: the raw de-opt reconciler assumed FULL ownership of its element's live
// children — a createPortal targeting an octane-managed de-opt host had its whole
// `<!--portal-->…<!--/portal-->` range removed on the owner's next re-render
// (real-world: Radix Toast portals each toast <li> into the viewport <ol>; every
// provider re-render deleted all toasts). Portal ranges are now tagged and skipped:
// they coexist with the container's rendered children, exactly like React portals.
let setTargetFn: ((el: HTMLElement | null) => void) | null = null;
let bumpFn: (() => void) | null = null;

function Host() {
	const [target, setTarget] = useState<HTMLElement | null>(null, Symbol.for('pidh.target'));
	const [n, bump] = useState(0, Symbol.for('pidh.n'));
	setTargetFn = setTarget;
	bumpFn = () => bump((x) => x + 1);
	return createElement('div', {
		children: [
			createElement('ol', {
				key: 'list',
				id: 'list',
				'data-n': n,
				ref: setTarget,
				// The container ALSO renders its own children, which must keep
				// reconciling around the foreign portal range.
				children: createElement('li', { id: 'own', children: 'own-' + n }),
			}),
			target ? createPortal(createElement('li', { id: 'toast', children: 'hi' }), target) : null,
		],
	});
}

describe('createPortal into a de-opt-managed host', () => {
	it('portal content survives the owner re-rendering, alongside the owner children', async () => {
		const r = mount(Host as any);
		flushEffects();
		await new Promise((res) => setTimeout(res, 10));
		flushSync(() => {});
		const list = () => r.container.querySelector('#list')!;
		expect(list().querySelector('#toast')).not.toBe(null);
		expect(list().querySelector('#own')!.textContent).toBe('own-0');

		flushSync(() => bumpFn!());
		flushEffects();
		// The owner's own children updated; the foreign portal range is untouched.
		expect(list().getAttribute('data-n')).toBe('1');
		expect(list().querySelector('#own')!.textContent).toBe('own-1');
		expect(list().querySelector('#toast')).not.toBe(null);
		expect(list().querySelector('#toast')!.textContent).toBe('hi');
		r.unmount();
	});

	it('preserves owned child order, identity, and portal survival across reorders, inserts, and removals', async () => {
		let setOrder!: (next: string[]) => void;
		const SLOT_TARGET = Symbol('pidh.reorder.target');
		const SLOT_ITEMS = Symbol('pidh.reorder.items');

		function ReorderHost() {
			const [target, setTarget] = useState<HTMLElement | null>(null, SLOT_TARGET);
			const [items, setItems] = useState(['a', 'b', 'c', 'd'], SLOT_ITEMS);
			setOrder = setItems;
			return createElement('div', {
				children: [
					createElement('ul', {
						key: 'list',
						id: 'reorder-list',
						ref: setTarget,
						children: items.map((id) =>
							createElement('li', { key: id, 'data-own': id, children: id }),
						),
					}),
					target
						? createPortal(createElement('li', { id: 'floating-portal', children: 'P' }), target)
						: null,
				],
			});
		}

		const r = mount(ReorderHost as any);
		flushEffects();
		await new Promise((res) => setTimeout(res, 10));
		flushSync(() => {});

		const list = () => r.container.querySelector('#reorder-list')!;
		const ownOrder = () =>
			Array.from(list().querySelectorAll('[data-own]'), (el) => el.getAttribute('data-own'));
		const nodeA = list().querySelector('[data-own="a"]');
		const nodeD = list().querySelector('[data-own="d"]');
		const portalNode = list().querySelector('#floating-portal');
		expect(ownOrder()).toEqual(['a', 'b', 'c', 'd']);
		expect(portalNode?.textContent).toBe('P');

		// Reverse order around the portal
		flushSync(() => setOrder(['d', 'c', 'b', 'a']));
		expect(ownOrder()).toEqual(['d', 'c', 'b', 'a']);
		expect(list().querySelector('[data-own="a"]')).toBe(nodeA);
		expect(list().querySelector('[data-own="d"]')).toBe(nodeD);
		expect(list().querySelector('#floating-portal')).toBe(portalNode);

		// Insert new head/middle and remove 'c'
		flushSync(() => setOrder(['x', 'b', 'y', 'a', 'z']));
		expect(ownOrder()).toEqual(['x', 'b', 'y', 'a', 'z']);
		expect(list().querySelector('[data-own="a"]')).toBe(nodeA);
		expect(list().querySelector('#floating-portal')).toBe(portalNode);
		r.unmount();
	});
});
