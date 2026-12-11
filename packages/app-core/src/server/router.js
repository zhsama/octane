// @ts-check
/**
 * @typedef {import('@octanejs/app-core').Route} Route
 * @typedef {import('@octanejs/app-core').RenderRoute} RenderRoute
 * @typedef {import('@octanejs/app-core').ServerRoute} ServerRoute
 */

/**
 * @typedef {Object} RouteMatch
 * @property {Route} route
 * @property {Record<string, string>} params
 */

/**
 * @typedef {Object} CompiledRoute
 * @property {Route} route
 * @property {string | RegExp} pattern
 * @property {string[]} paramNames
 * @property {number} specificity - Higher = more specific (static > param > catch-all)
 * @property {number} order - Original registration index for deterministic tie-breaking
 */

/**
 * @typedef {Object} TrieNode
 * @property {Map<string, TrieNode> | null} staticChildren
 * @property {TrieNode | null} paramChild
 * @property {CompiledRoute[] | null} routes
 * @property {CompiledRoute[] | null} catchAllRoutes
 * @property {number} maxSpecificity
 */

/**
 * @typedef {Object} MatchState
 * @property {string} method
 * @property {string | undefined} normalizedMethod
 * @property {string} pathname
 * @property {CompiledRoute | null} bestRoute
 * @property {number[] | null} bestCaptureStarts
 * @property {number[] | null} bestCaptureEnds
 * @property {RegExpMatchArray | null} bestRegexMatch
 * @property {number[]} capStarts
 * @property {number[]} capEnds
 */

/**
 * Compile a route path into an exact string or capturing RegExp
 * Supports:
 * - Static segments: /about, /api/hello
 * - Named params: /posts/:id, /users/:userId/posts/:postId
 * - Catch-all: /docs/*slug
 *
 * @param {string} path
 * @returns {{
 *   pattern: string | RegExp,
 *   paramNames: string[],
 *   specificity: number,
 *   hasCatchAll: boolean,
 *   trieSegments: string[] | null,
 * }}
 */
function compilePath(path) {
	/** @type {string[]} */
	const paramNames = [];
	let specificity = 0;
	let hasCatchAll = false;
	const rawSegments = path.split('/');

	// Escape special regex characters except our param syntax
	const regexString = rawSegments
		.map((segment) => {
			if (!segment) return '';

			// Catch-all param: *slug
			if (segment.startsWith('*')) {
				const paramName = segment.slice(1);
				paramNames.push(paramName);
				specificity += 1; // Lowest specificity
				hasCatchAll = true;
				return '(.+)';
			}

			// Named param: :id
			if (segment.startsWith(':')) {
				const paramName = segment.slice(1);
				paramNames.push(paramName);
				specificity += 10; // Medium specificity
				return '([^/]+)';
			}

			// Static segment
			specificity += 100; // Highest specificity
			return escapeRegex(segment);
		})
		.join('/');

	// Static paths are already exact matchers. Keep RegExp capture work for the
	// parameter and catch-all routes that need it.
	if (paramNames.length === 0) {
		return {
			pattern: path || '/',
			paramNames,
			specificity,
			hasCatchAll: false,
			trieSegments: null,
		};
	}

	// Dynamic routes with leading '/', no empty segments (no '//' or trailing '/'),
	// and at most one catch-all at the terminal segment can be indexed in the segment trie.
	let trieEligible = path.length > 1 && path.charCodeAt(0) === 47 && rawSegments.length >= 2;
	if (trieEligible) {
		for (let i = 1; i < rawSegments.length; i++) {
			const seg = rawSegments[i];
			if (!seg || (seg.startsWith('*') && i !== rawSegments.length - 1)) {
				trieEligible = false;
				break;
			}
		}
	}

	return {
		pattern: new RegExp(`^${regexString || '/'}$`),
		paramNames,
		specificity,
		hasCatchAll,
		trieSegments: trieEligible ? rawSegments.slice(1) : null,
	};
}

/**
 * Escape special regex characters
 * @param {string} str
 * @returns {string}
 */
function escapeRegex(str) {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @returns {TrieNode}
 */
function createTrieNode() {
	return {
		staticChildren: null,
		paramChild: null,
		routes: null,
		catchAllRoutes: null,
		maxSpecificity: -1,
	};
}

/**
 * @param {CompiledRoute} a
 * @param {CompiledRoute} b
 * @returns {number}
 */
function compareCompiledRoutes(a, b) {
	return b.specificity - a.specificity || a.order - b.order;
}

/**
 * @param {CompiledRoute[]} bucket
 * @param {CompiledRoute} entry
 */
function insertSortedRoute(bucket, entry) {
	let i = bucket.length;
	while (i > 0 && compareCompiledRoutes(entry, bucket[i - 1]) < 0) {
		bucket[i] = bucket[i - 1];
		i--;
	}
	bucket[i] = entry;
}

/**
 * @param {CompiledRoute} candidate
 * @param {CompiledRoute | null} current
 * @returns {boolean}
 */
function isBetterRoute(candidate, current) {
	if (current === null) return true;
	return (
		candidate.specificity > current.specificity ||
		(candidate.specificity === current.specificity && candidate.order < current.order)
	);
}

/**
 * @param {Route} route
 * @param {string} method
 * @param {string | undefined} normalizedMethod
 * @returns {{ allowed: boolean, normalizedMethod: string | undefined }}
 */
function checkMethod(route, method, normalizedMethod) {
	if (route.type !== 'server') return { allowed: true, normalizedMethod };
	const methods = /** @type {ServerRoute} */ (route).methods;
	const norm = normalizedMethod ?? method.toUpperCase();
	return { allowed: methods.includes(norm), normalizedMethod: norm };
}

/**
 * @param {CompiledRoute[]} bucket
 * @param {MatchState} state
 * @returns {CompiledRoute | null}
 */
function firstAllowedInState(bucket, state) {
	for (let i = 0; i < bucket.length; i++) {
		const candidate = bucket[i];
		const route = candidate.route;
		if (route.type !== 'server') return candidate;
		const methods = /** @type {ServerRoute} */ (route).methods;
		const norm = (state.normalizedMethod ??= state.method.toUpperCase());
		if (methods.includes(norm)) return candidate;
	}
	return null;
}

/**
 * @param {TrieNode} node
 * @param {number} pos
 * @param {MatchState} state
 */
function visitTrie(node, pos, state) {
	if (state.bestRoute !== null && node.maxSpecificity < state.bestRoute.specificity) return;

	const pathname = state.pathname;
	const len = pathname.length;
	if (pos >= len) return;

	const slash = pathname.indexOf('/', pos);
	const end = slash === -1 ? len : slash;
	if (end > pos) {
		const isLast = slash === -1;

		if (node.staticChildren !== null) {
			const child = node.staticChildren.get(pathname.slice(pos, end));
			if (
				child !== undefined &&
				(state.bestRoute === null || child.maxSpecificity >= state.bestRoute.specificity)
			) {
				if (isLast) {
					if (child.routes !== null) {
						const hit = firstAllowedInState(child.routes, state);
						if (hit !== null && isBetterRoute(hit, state.bestRoute)) {
							state.bestRoute = hit;
							state.bestCaptureStarts = state.capStarts.slice();
							state.bestCaptureEnds = state.capEnds.slice();
							state.bestRegexMatch = null;
						}
					}
				} else {
					visitTrie(child, slash + 1, state);
				}
			}
		}

		if (
			node.paramChild !== null &&
			(state.bestRoute === null || node.paramChild.maxSpecificity >= state.bestRoute.specificity)
		) {
			state.capStarts.push(pos);
			state.capEnds.push(end);
			if (isLast) {
				if (node.paramChild.routes !== null) {
					const hit = firstAllowedInState(node.paramChild.routes, state);
					if (hit !== null && isBetterRoute(hit, state.bestRoute)) {
						state.bestRoute = hit;
						state.bestCaptureStarts = state.capStarts.slice();
						state.bestCaptureEnds = state.capEnds.slice();
						state.bestRegexMatch = null;
					}
				}
			} else {
				visitTrie(node.paramChild, slash + 1, state);
			}
			state.capStarts.pop();
			state.capEnds.pop();
		}
	}

	if (node.catchAllRoutes !== null) {
		const hit = firstAllowedInState(node.catchAllRoutes, state);
		if (hit !== null && isBetterRoute(hit, state.bestRoute)) {
			state.bestRoute = hit;
			const starts = state.capStarts.slice();
			const ends = state.capEnds.slice();
			starts.push(pos);
			ends.push(len);
			state.bestCaptureStarts = starts;
			state.bestCaptureEnds = ends;
			state.bestRegexMatch = null;
		}
	}
}

/**
 * Create a router from a list of routes
 * @param {Route[]} routes
 * @returns {{ match: (method: string, pathname: string) => RouteMatch | null }}
 */
export function createRouter(routes) {
	/** @type {Map<string, CompiledRoute[]>} */
	const staticRoutes = new Map();
	/** @type {TrieNode | null} */
	let trieRoot = null;
	/** @type {CompiledRoute[]} */
	const fallbackRoutes = [];
	let hasCatchAll = false;

	for (let order = 0; order < routes.length; order++) {
		const route = routes[order];
		const {
			pattern,
			paramNames,
			specificity,
			hasCatchAll: routeHasCatchAll,
			trieSegments,
		} = compilePath(route.path);
		if (routeHasCatchAll) hasCatchAll = true;
		/** @type {CompiledRoute} */
		const entry = { route, pattern, paramNames, specificity, order };

		if (typeof pattern === 'string') {
			let bucket = staticRoutes.get(pattern);
			if (bucket === undefined) {
				bucket = [entry];
				staticRoutes.set(pattern, bucket);
			} else {
				insertSortedRoute(bucket, entry);
			}
			continue;
		}

		if (trieSegments !== null) {
			trieRoot ??= createTrieNode();
			let node = trieRoot;
			if (specificity > node.maxSpecificity) node.maxSpecificity = specificity;
			let isTerminalCatchAll = false;
			for (let i = 0; i < trieSegments.length; i++) {
				const seg = trieSegments[i];
				if (seg.startsWith('*')) {
					isTerminalCatchAll = true;
					break;
				}
				if (seg.startsWith(':')) {
					node.paramChild ??= createTrieNode();
					node = node.paramChild;
				} else {
					node.staticChildren ??= new Map();
					let next = node.staticChildren.get(seg);
					if (next === undefined) {
						next = createTrieNode();
						node.staticChildren.set(seg, next);
					}
					node = next;
				}
				if (specificity > node.maxSpecificity) node.maxSpecificity = specificity;
			}
			if (isTerminalCatchAll) {
				node.catchAllRoutes ??= [];
				insertSortedRoute(node.catchAllRoutes, entry);
			} else {
				node.routes ??= [];
				insertSortedRoute(node.routes, entry);
			}
			continue;
		}

		fallbackRoutes.push(entry);
	}

	if (fallbackRoutes.length > 1) {
		fallbackRoutes.sort(compareCompiledRoutes);
	}

	const hasFallback = fallbackRoutes.length > 0;
	const hasDynamic = trieRoot !== null || hasFallback;
	const hasStatic = staticRoutes.size > 0;

	return {
		/**
		 * Match a request to a route
		 * @param {string} method
		 * @param {string} pathname
		 * @returns {RouteMatch | null}
		 */
		match(method, pathname) {
			/** @type {string | undefined} */
			let normalizedMethod;
			/** @type {CompiledRoute | null} */
			let bestStatic = null;

			// Static lookup: exact match has strictly higher specificity than any
			// dynamic route whenever pathname has no empty segments ('//') and no
			// non-trie catch-all fallback exists.
			if (hasStatic) {
				const staticBucket = staticRoutes.get(pathname);
				if (staticBucket !== undefined) {
					for (let i = 0; i < staticBucket.length; i++) {
						const candidate = staticBucket[i];
						const checked = checkMethod(candidate.route, method, normalizedMethod);
						normalizedMethod = checked.normalizedMethod;
						if (checked.allowed) {
							if (!hasFallback && (!hasCatchAll || !pathname.includes('//'))) {
								return { route: candidate.route, params: {} };
							}
							bestStatic = candidate;
							break;
						}
					}
				}
			}

			if (!hasDynamic) {
				return bestStatic !== null ? { route: bestStatic.route, params: {} } : null;
			}

			/** @type {MatchState} */
			const state = {
				method,
				normalizedMethod,
				pathname,
				bestRoute: bestStatic,
				bestCaptureStarts: null,
				bestCaptureEnds: null,
				bestRegexMatch: null,
				capStarts: [],
				capEnds: [],
			};

			// Segment trie match for standard dynamic & terminal catch-all routes.
			if (trieRoot !== null && pathname.length > 1 && pathname.charCodeAt(0) === 47) {
				visitTrie(trieRoot, 1, state);
			}

			// Fallback RegExp scan for non-trie dynamic shapes (e.g. non-terminal
			// catch-all `/docs/*slug/edit` or dynamic routes with trailing slashes).
			if (hasFallback) {
				for (let i = 0; i < fallbackRoutes.length; i++) {
					const candidate = fallbackRoutes[i];
					if (state.bestRoute !== null && candidate.specificity < state.bestRoute.specificity) {
						break;
					}
					if (!isBetterRoute(candidate, state.bestRoute)) continue;
					const route = candidate.route;
					if (route.type === 'server') {
						const methods = /** @type {ServerRoute} */ (route).methods;
						const norm = (state.normalizedMethod ??= method.toUpperCase());
						if (!methods.includes(norm)) continue;
					}
					const match = pathname.match(/** @type {RegExp} */ (candidate.pattern));
					if (!match) continue;
					state.bestRoute = candidate;
					state.bestRegexMatch = match;
					state.bestCaptureStarts = null;
					state.bestCaptureEnds = null;
					break;
				}
			}

			const winner = state.bestRoute;
			if (winner === null) return null;

			/** @type {Record<string, string>} */
			const params = {};
			const paramNames = winner.paramNames;
			if (state.bestCaptureStarts !== null && state.bestCaptureEnds !== null) {
				for (let i = 0; i < paramNames.length; i++) {
					params[paramNames[i]] = decodeURIComponent(
						pathname.slice(state.bestCaptureStarts[i], state.bestCaptureEnds[i]),
					);
				}
			} else if (state.bestRegexMatch !== null) {
				for (let i = 0; i < paramNames.length; i++) {
					params[paramNames[i]] = decodeURIComponent(state.bestRegexMatch[i + 1]);
				}
			}
			return { route: winner.route, params };
		},
	};
}
