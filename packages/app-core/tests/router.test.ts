import { describe, expect, it } from 'vitest';
import { RenderRoute, ServerRoute, createRouter } from '../src/routes.js';

describe('app-core request router', () => {
	it('preserves static, parameter, catch-all, and method matching contracts', () => {
		const staticRoute = new RenderRoute({ path: '/posts/new', entry: '/src/new.tsrx' });
		const parameterRoute = new RenderRoute({ path: '/posts/:id', entry: '/src/post.tsrx' });
		const catchAllRoute = new RenderRoute({ path: '/docs/*slug', entry: '/src/docs.tsrx' });
		const rootRoute = new RenderRoute({ path: '/', entry: '/src/home.tsrx' });
		const literalRoute = new RenderRoute({
			path: '/files/report+(final).txt',
			entry: '/src/file.tsrx',
		});
		const serverRoute = new ServerRoute({
			path: '/api/posts',
			methods: ['POST'],
			handler: () => new Response(),
		});
		const router = createRouter([
			parameterRoute,
			catchAllRoute,
			serverRoute,
			staticRoute,
			rootRoute,
			literalRoute,
		]);

		expect(router.match('GET', '/')).toEqual({ route: rootRoute, params: {} });
		expect(router.match('GET', '/posts/new')).toEqual({ route: staticRoute, params: {} });
		expect(router.match('GET', '/files/report+(final).txt')).toEqual({
			route: literalRoute,
			params: {},
		});
		expect(router.match('GET', '/posts/hello%20world')).toEqual({
			route: parameterRoute,
			params: { id: 'hello world' },
		});
		expect(router.match('GET', '/docs/guides/setup')).toEqual({
			route: catchAllRoute,
			params: { slug: 'guides/setup' },
		});
		expect(router.match('post', '/api/posts')).toEqual({ route: serverRoute, params: {} });
		expect(router.match('GET', '/api/posts')).toBeNull();
	});

	it('matches reference specificity, tie-breaking, fallback, and catch-all edge cases identically', () => {
		const routes = [
			new RenderRoute({ path: '/', entry: '/root' }),
			new ServerRoute({ path: '/posts/new', methods: ['POST'], handler: () => new Response() }),
			new RenderRoute({ path: '/posts/:id', entry: '/posts-id' }),
			new RenderRoute({ path: '/:section/new', entry: '/section-new' }),
			new RenderRoute({ path: '/:section/:slug', entry: '/section-slug' }),
			new RenderRoute({ path: '/docs/*slug', entry: '/docs-catchall' }),
			new RenderRoute({ path: '/docs/*slug/edit', entry: '/docs-nonterminal' }),
			new RenderRoute({ path: '/posts/:id/', entry: '/posts-id-trailing' }),
			new RenderRoute({ path: '/a///b', entry: '/a-triple-b' }),
			new RenderRoute({ path: '/a/*mid/b', entry: '/a-mid-b' }),
			new RenderRoute({ path: '/files/:id/report+(final).txt', entry: '/files-special' }),
			new RenderRoute({ path: '/*rest', entry: '/root-catchall' }),
		];

		// Reference linear RegExp matcher matching the original router contract.
		function referenceCompile(path: string) {
			const paramNames: string[] = [];
			let specificity = 0;
			const regexString = path
				.split('/')
				.map((segment) => {
					if (!segment) return '';
					if (segment.startsWith('*')) {
						paramNames.push(segment.slice(1));
						specificity += 1;
						return '(.+)';
					}
					if (segment.startsWith(':')) {
						paramNames.push(segment.slice(1));
						specificity += 10;
						return '([^/]+)';
					}
					specificity += 100;
					return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
				})
				.join('/');
			return {
				pattern: paramNames.length === 0 ? path || '/' : new RegExp(`^${regexString || '/'}$`),
				paramNames,
				specificity,
			};
		}

		const referenceCompiled = routes
			.map((route) => ({ route, ...referenceCompile(route.path) }))
			.sort((a, b) => b.specificity - a.specificity);

		function referenceMatch(method: string, pathname: string) {
			const normalized = method.toUpperCase();
			for (const entry of referenceCompiled) {
				if (entry.route.type === 'server' && !entry.route.methods.includes(normalized)) continue;
				if (typeof entry.pattern === 'string') {
					if (pathname === entry.pattern) return { route: entry.route, params: {} };
					continue;
				}
				const m = pathname.match(entry.pattern);
				if (!m) continue;
				const params: Record<string, string> = {};
				for (let i = 0; i < entry.paramNames.length; i++) {
					params[entry.paramNames[i]] = decodeURIComponent(m[i + 1]);
				}
				return { route: entry.route, params };
			}
			return null;
		}

		const router = createRouter(routes);
		const testPaths = [
			'/',
			'',
			'//',
			'/posts/new',
			'/posts/123',
			'/posts/123/',
			'/posts//123',
			'/blog/new',
			'/blog/hello%20world',
			'/docs/',
			'/docs/a',
			'/docs/a/b/c',
			'/docs/a/b/',
			'/docs//',
			'/docs/guides/setup/edit',
			'/a///b',
			'/a/x/y/b',
			'/files/42/report+(final).txt',
			'/unmatched/deep/path',
		];
		for (const method of ['GET', 'post', 'DELETE']) {
			for (const pathname of testPaths) {
				expect(router.match(method, pathname)).toEqual(referenceMatch(method, pathname));
			}
		}

		// Reversed tie-break registration order: /:section/new before /posts/:id
		const reversedRouter = createRouter([
			new RenderRoute({ path: '/:section/new', entry: '/section-new' }),
			new RenderRoute({ path: '/posts/:id', entry: '/posts-id' }),
		]);
		expect(reversedRouter.match('GET', '/posts/new')?.route.path).toBe('/:section/new');
	});
});
