import { describe, expect, it } from 'vitest'
import { aspnetPlugin, matchesRoute, nextjsPlugin, sitemapPlugin, visitedPaths } from './pages'

const repo = (files: Record<string, string>): [string[], (p: string) => string] => [Object.keys(files), (p) => files[p] ?? '']
const routes = (pages: { route: string; kind: string }[]): string[] => pages.map((p) => `${p.kind} ${p.route}`).sort()

describe('Next.js pages', () => {
  it('reads the app router: groups, dynamic and catch-all routes, route handlers, middleware', () => {
    const [files, read] = repo({
      'web/package.json': '{ "dependencies": { "next": "15.0.0" } }',
      'web/middleware.ts': "export const config = { matcher: ['/account/:path*'] }",
      'web/src/app/page.tsx': '',
      'web/src/app/(marketing)/pricing/page.tsx': '',
      'web/src/app/blog/[slug]/page.tsx': "export async function generateStaticParams() { return [{ slug: 'hello-world' }, { slug: 'b' }] }",
      'web/src/app/docs/[...path]/page.mdx': '',
      'web/src/app/account/orders/[id]/page.tsx': '',
      'web/src/app/@modal/(.)photo/[id]/page.tsx': '',
      'web/src/app/_lib/page.tsx': '',
      'web/src/app/api/orders/route.ts': 'export async function GET() {}\nexport async function POST() {}',
      'web/src/app/layout.tsx': ''
    })
    const pages = nextjsPlugin.find(files, read)
    expect(routes(pages)).toEqual(['api /api/orders', 'page /', 'page /account/orders/:id', 'page /blog/:slug', 'page /docs/*', 'page /pricing'])
    expect(pages.find((p) => p.route === '/pricing')?.section).toBe('(marketing)')
    expect(pages.find((p) => p.route === '/blog/:slug')?.example).toBe('/blog/hello-world')
    expect(pages.find((p) => p.route === '/account/orders/:id')?.protected).toBe(true)
    expect(pages.find((p) => p.kind === 'api')?.methods).toEqual(['GET', 'POST'])
  })
  it('reads the pages router, and nothing without next in package.json', () => {
    const [files, read] = repo({ 'package.json': '{"dependencies":{"next":"13"}}', 'pages/index.tsx': '', 'pages/_app.tsx': '', 'pages/orders/[id].tsx': '', 'pages/api/hello.ts': '' })
    expect(routes(nextjsPlugin.find(files, read))).toEqual(['api /api/hello', 'page /', 'page /orders/:id'])
    expect(nextjsPlugin.find(['app/page.tsx'], () => '')).toEqual([])
  })
})

describe('ASP.NET Core pages', () => {
  it('reads Razor Pages, areas and route templates, skipping layouts and partials', () => {
    const [files, read] = repo({
      'src/Shop/Pages/Index.cshtml': '@page\n<h1>Home</h1>',
      'src/Shop/Pages/Orders/Details.cshtml': '@page "{id:int}"\n@attribute [Authorize]',
      'src/Shop/Pages/Orders/Index.cshtml': '@page\n',
      'src/Shop/Pages/Shared/_Layout.cshtml': '<html>',
      'src/Shop/Pages/_ViewStart.cshtml': '@{ Layout = "_Layout"; }',
      'src/Shop/Pages/Privacy.cshtml': '<p>no directive: a view, not a page</p>',
      'src/Shop/Areas/Admin/Pages/Users.cshtml': '@page "/admin/people/{*rest}"'
    })
    const pages = aspnetPlugin.find(files, read)
    expect(routes(pages)).toEqual(['page /', 'page /Orders', 'page /Orders/Details/:id', 'page /admin/people/*'])
    expect(pages.find((p) => p.route === '/Orders/Details/:id')?.protected).toBe(true)
    expect(pages.find((p) => p.route === '/admin/people/*')?.section).toBe('Admin')
  })
  it('reads Blazor components', () => {
    const [files, read] = repo({ 'App/Pages/Counter.razor': '@page "/counter"\n@page "/counter/{start:int}"', 'App/Shared/NavMenu.razor': '<nav/>' })
    expect(routes(aspnetPlugin.find(files, read))).toEqual(['page /counter', 'page /counter/:start'])
  })
  it('reads MVC controllers by convention and API controllers by their attributes', () => {
    const [files, read] = repo({
      'Web/Controllers/HomeController.cs': `namespace Shop.Controllers;
public class HomeController : Controller {
  public IActionResult Index() => View();
  public IActionResult Privacy() => View();
  [HttpPost] public IActionResult Contact(Form f) => View();
}`,
      'Web/Controllers/OrdersApiController.cs': `using X;
namespace Shop.Api;
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class OrdersApiController : ControllerBase {
  [HttpGet] public async Task<ActionResult<List<Order>>> List() => Ok();
  [HttpGet("{id:int}")] public ActionResult<Order> Get(int id) => Ok();
  [HttpDelete("{id}")] public IActionResult Delete(int id) => NoContent();
}`
    })
    const pages = aspnetPlugin.find(files, read)
    expect(routes(pages)).toEqual(['api /Home/Contact', 'api /api/OrdersApi', 'api /api/OrdersApi/:id', 'api /api/OrdersApi/:id', 'page /', 'page /Home/Privacy'])
    expect(pages.filter((p) => p.route === '/api/OrdersApi/:id').map((p) => p.methods?.[0])).toEqual(['GET', 'DELETE'])
    expect(pages.every((p) => !p.route.startsWith('/api') || p.protected)).toBe(true)
  })
})

describe('any web app', () => {
  it('reads sitemap.xml', () => {
    const [files, read] = repo({ 'wwwroot/sitemap.xml': '<urlset><url><loc>https://shop.acme.com/</loc></url><url><loc>https://shop.acme.com/about-us</loc></url></urlset>' })
    expect(routes(sitemapPlugin.find(files, read))).toEqual(['page /', 'page /about-us'])
  })
  it('finds the paths specs open, and matches them to routes', () => {
    expect(visitedPaths("await page.goto('/orders/1001?x=1'); await page.goto(`${baseURL}/cart`); page.goto('https://shop.acme.com/')")).toEqual(['/orders/1001', '/cart', '/'])
    expect(matchesRoute('/orders/:id', '/orders/1001')).toBe(true)
    expect(matchesRoute('/docs/*', '/docs/a/b')).toBe(true)
    expect(matchesRoute('/orders/:id', '/orders')).toBe(false)
  })
})

describe("Claude's route rules", () => {
  it('turns file paths into routes, for any framework', async () => {
    const { globRe, routeByRule } = await import('./pages')
    expect(globRe('web/src/pages/**/*.vue').test('web/src/pages/index.vue')).toBe(true)
    expect(globRe('web/src/pages/**/*.vue').test('web/src/pages/a/b.vue')).toBe(true)
    expect(globRe('web/src/pages/**/*.vue').test('web/src/other/a.vue')).toBe(false)
    expect(globRe('app/routes/*.{ts,tsx}').test('app/routes/x.tsx')).toBe(true)
    const rule = { files: 'web/src/pages/**/*.vue', root: 'web/src/pages' }
    expect(routeByRule('web/src/pages/index.vue', rule)).toBe('/')
    expect(routeByRule('web/src/pages/orders/[id].vue', rule)).toBe('/orders/:id')
    expect(routeByRule('web/src/pages/(shop)/cart/index.vue', rule)).toBe('/cart')
    expect(routeByRule('web/src/pages/docs/[...slug].vue', rule)).toBe('/docs/*')
    const kit = { files: 'src/routes/**/+page.svelte', root: 'src/routes' }
    expect(routeByRule('src/routes/+page.svelte', kit)).toBe('/')
    expect(routeByRule('src/routes/profile/@[user]/+page.svelte', kit)).toBe('/profile/@:user')
    expect(routeByRule('src/routes/(app)/settings/+page@.svelte', kit)).toBe('/settings')
    expect(routeByRule('app/routes/$id.tsx', { files: 'app/routes/*', root: 'app/routes' })).toBe('/:id')
    expect(routeByRule('api/users.php', { files: 'api/*.php', root: 'api', kind: 'api', prefix: '/api' })).toBe('/api/users')
  })
})
