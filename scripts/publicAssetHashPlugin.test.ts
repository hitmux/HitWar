import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import {
    buildHashedPath,
    collectPublicAssets,
    computeContentHash,
    publicAssetHashPlugin,
    removePublicAsset,
    replaceHashInAssetFileName,
    rewriteCssAssetUrls,
    rewriteHtmlAssetUrls,
} from './publicAssetHashPlugin.mjs';

function withTempDir(fn: (dir: string) => Promise<void> | void): Promise<void> | void {
    const dir = mkdtempSync(join(tmpdir(), 'hitwar-hash-test-'));
    const cleanup = () => rmSync(dir, { recursive: true, force: true });
    try {
        const result = fn(dir);
        if (result && typeof (result as Promise<void>).finally === 'function') {
            return (result as Promise<void>).finally(cleanup);
        }
        cleanup();
    } catch (error) {
        cleanup();
        throw error;
    }
}

describe('publicAssetHashPlugin utilities', () => {
    it('computes deterministic 8-char content hashes and builds hashed paths', () => {
        const h1 = computeContentHash(Buffer.from('hello world'));
        const h2 = computeContentHash(Buffer.from('hello world'));
        const h3 = computeContentHash(Buffer.from('hello world!'));

        expect(h1).toMatch(/^[0-9a-f]{8}$/);
        expect(h1).toBe(h2);
        expect(h1).not.toBe(h3);

        expect(buildHashedPath('favicon.ico', h1)).toBe(`favicon-${h1}.ico`);
        expect(buildHashedPath('towers/imgs/towers.png', h1)).toBe(`towers/imgs/towers-${h1}.png`);
        expect(buildHashedPath('imgs/background (3).jpg', h1)).toBe(`imgs/background (3)-${h1}.jpg`);
        expect(buildHashedPath('fonts/庞门正道标题体.ttf', h1)).toBe(`fonts/庞门正道标题体-${h1}.ttf`);
        expect(buildHashedPath('noext', h1)).toBe(`noext-${h1}`);
    });

    it('collects runtime public assets in sorted order and skips design source files', () => {
        withTempDir((dir) => {
            mkdirSync(join(dir, 'imgs'), { recursive: true });
            mkdirSync(join(dir, 'sound'), { recursive: true });
            writeFileSync(join(dir, 'favicon.ico'), 'ico');
            writeFileSync(join(dir, 'imgs', 'bg.jpg'), 'jpg-bytes');
            writeFileSync(join(dir, 'imgs', 'source.psd'), 'psd-bytes');
            writeFileSync(join(dir, 'imgs', 'tree.xmind'), 'xmind-bytes');
            writeFileSync(join(dir, 'sound', 'fx.xmp'), 'xmp-bytes');
            writeFileSync(join(dir, 'sound', '号角.mp3'), 'mp3-bytes');

            const { manifest, assets } = collectPublicAssets(dir);
            expect(Object.keys(manifest)).toEqual([
                'favicon.ico',
                'imgs/bg.jpg',
                'sound/号角.mp3',
            ]);
            expect(assets).toHaveLength(3);
            expect(manifest['imgs/bg.jpg']).toMatch(/^imgs\/bg-[0-9a-f]{8}\.jpg$/);
        });
    });

    it('rewrites CSS url() references for root and relative bases including spaces, parentheses, and Chinese names', () => {
        const manifest = {
            'fonts/庞门正道标题体.ttf': 'fonts/庞门正道标题体-11111111.ttf',
            'imgs/background (3).jpg': 'imgs/background (3)-22222222.jpg',
            'icon/down.png': 'icon/down-33333333.png',
        };
        const css = [
            '@font-face{src:url(/fonts/%E5%BA%9E%E9%97%A8%E6%AD%A3%E9%81%93%E6%A0%87%E9%A2%98%E4%BD%93.ttf)}',
            '.a{background-image:url("/imgs/background%20(3).jpg")}',
            '.b{background-image:url(/icon/down.png)}',
            '.c{cursor:url("data:image/svg+xml,%3Csvg%3E%3C/svg%3E"),pointer}',
        ].join('');

        const rootCss = rewriteCssAssetUrls(css, 'assets/index-aaaa1111.css', manifest, '/');
        expect(rootCss).toContain('url(/fonts/%E5%BA%9E%E9%97%A8%E6%AD%A3%E9%81%93%E6%A0%87%E9%A2%98%E4%BD%93-11111111.ttf)');
        expect(rootCss).toContain('url("/imgs/background%20(3)-22222222.jpg")');
        expect(rootCss).toContain('url(/icon/down-33333333.png)');
        expect(rootCss).toContain('url("data:image/svg+xml,%3Csvg%3E%3C/svg%3E")');

        const offlineCss = rewriteCssAssetUrls(css, 'assets/index-aaaa1111.css', manifest, './');
        expect(offlineCss).toContain('url(../fonts/%E5%BA%9E%E9%97%A8%E6%AD%A3%E9%81%93%E6%A0%87%E9%A2%98%E4%BD%93-11111111.ttf)');
        expect(offlineCss).toContain('url("../imgs/background%20(3)-22222222.jpg")');
        expect(offlineCss).toContain('url(../icon/down-33333333.png)');

        // Also handle Vite's already-relativized "../..." URLs emitted when base is "./"
        const viteRelCss = [
            '@font-face{src:url(../fonts/%E5%BA%9E%E9%97%A8%E6%AD%A3%E9%81%93%E6%A0%87%E9%A2%98%E4%BD%93.ttf)}',
            '.a{background-image:url("../imgs/background%20(3).jpg")}',
            '.b{background-image:url(../icon/down.png)}',
        ].join('');
        const rewrittenRelCss = rewriteCssAssetUrls(viteRelCss, 'assets/index-aaaa1111.css', manifest, './');
        expect(rewrittenRelCss).toContain('url(../fonts/%E5%BA%9E%E9%97%A8%E6%AD%A3%E9%81%93%E6%A0%87%E9%A2%98%E4%BD%93-11111111.ttf)');
        expect(rewrittenRelCss).toContain('url("../imgs/background%20(3)-22222222.jpg")');
        expect(rewrittenRelCss).toContain('url(../icon/down-33333333.png)');
    });

    it('rewrites HTML src and href attributes while preserving external links', () => {
        const manifest = {
            'favicon.ico': 'favicon-aaaaaaaa.ico',
            'sound/高三碎片.mp3': 'sound/高三碎片-bbbbbbbb.mp3',
        };
        const html = [
            '<link rel="icon" href="/favicon.ico">',
            '<audio src="/sound/高三碎片.mp3" id="warBgm"></audio>',
            '<a href="https://game.hitmux.com">site</a>',
            '<script type="module" src="/assets/index-12345678.js"></script>',
        ].join('\n');

        const rootHtml = rewriteHtmlAssetUrls(html, manifest, '/');
        expect(rootHtml).toContain('href="/favicon-aaaaaaaa.ico"');
        expect(rootHtml).toContain('src="/sound/高三碎片-bbbbbbbb.mp3"');
        expect(rootHtml).toContain('href="https://game.hitmux.com"');
        expect(rootHtml).toContain('src="/assets/index-12345678.js"');

        const offlineHtml = rewriteHtmlAssetUrls(html, manifest, './');
        expect(offlineHtml).toContain('href="./favicon-aaaaaaaa.ico"');
        expect(offlineHtml).toContain('src="./sound/高三碎片-bbbbbbbb.mp3"');
    });

    it('replaces existing hash segment in emitted asset filenames', () => {
        expect(replaceHashInAssetFileName('assets/index-CUMpBkvI.css', '1234abcd'))
            .toBe('assets/index-1234abcd.css');
        expect(replaceHashInAssetFileName('assets/style.css', '1234abcd'))
            .toBe('assets/style-1234abcd.css');
    });

    it('removes both unhashed and hashed variants via removePublicAsset', async () => {
        await withTempDir(async (dir) => {
            mkdirSync(join(dir, 'fonts'), { recursive: true });
            writeFileSync(join(dir, 'fonts', 'unused-1234abcd.ttf'), 'font');
            writeFileSync(join(dir, 'fonts', 'keep-1234abcd.ttf'), 'font');

            await removePublicAsset(dir, 'fonts/unused.ttf');

            expect(existsSync(join(dir, 'fonts', 'unused-1234abcd.ttf'))).toBe(false);
            expect(existsSync(join(dir, 'fonts', 'keep-1234abcd.ttf'))).toBe(true);
        });
    });
});

describe('publicAssetHashPlugin Vite build integration', () => {
    it('hashes public assets and cascades hash changes to CSS, JS, and index.html', async () => {
        await withTempDir(async (rootDir) => {
            const publicDir = join(rootDir, 'public');
            const outDir1 = join(rootDir, 'dist-1');
            const outDir2 = join(rootDir, 'dist-2');

            mkdirSync(join(publicDir, 'imgs'), { recursive: true });
            mkdirSync(join(publicDir, 'NOTE'), { recursive: true });
            mkdirSync(join(rootDir, 'src'), { recursive: true });

            writeFileSync(join(publicDir, 'favicon.ico'), 'ico-v1');
            writeFileSync(join(publicDir, 'imgs', 'background (3).jpg'), 'bg-v1');
            writeFileSync(join(publicDir, 'NOTE', 'notes.json'), '{"notes":[{"id":"0001"}]}');

            writeFileSync(
                join(rootDir, 'index.html'),
                [
                    '<!doctype html>',
                    '<html><head><link rel="icon" href="/favicon.ico"></head>',
                    '<body><script type="module" src="/src/main.js"></script></body></html>',
                ].join(''),
            );
            writeFileSync(
                join(rootDir, 'src', 'style.css'),
                '.hero { background-image: url("/imgs/background (3).jpg"); }\n',
            );
            writeFileSync(
                join(rootDir, 'src', 'main.js'),
                "import './style.css';\nconsole.log(__PUBLIC_ASSET_MANIFEST__['NOTE/notes.json']);\n",
            );

            await build({
                root: rootDir,
                logLevel: 'silent',
                plugins: [publicAssetHashPlugin()],
                build: {
                    outDir: outDir1,
                    emptyOutDir: true,
                    rollupOptions: {
                        output: {
                            entryFileNames: 'assets/[name]-[hash].js',
                            chunkFileNames: 'assets/[name]-[hash].js',
                            assetFileNames: 'assets/[name]-[hash][extname]',
                        },
                    },
                },
            });

            const html1 = readFileSync(join(outDir1, 'index.html'), 'utf8');
            const css1Name = readdirSync(join(outDir1, 'assets')).find((f) => f.endsWith('.css'))!;
            const js1Name = readdirSync(join(outDir1, 'assets')).find((f) => f.endsWith('.js'))!;
            const css1 = readFileSync(join(outDir1, 'assets', css1Name), 'utf8');

            const bgHash1 = computeContentHash(Buffer.from('bg-v1'));
            const icoHash1 = computeContentHash(Buffer.from('ico-v1'));
            const notesHash1 = computeContentHash(Buffer.from('{"notes":[{"id":"0001"}]}'));

            expect(existsSync(join(outDir1, `favicon-${icoHash1}.ico`))).toBe(true);
            expect(existsSync(join(outDir1, 'favicon.ico'))).toBe(false);
            expect(existsSync(join(outDir1, 'imgs', `background (3)-${bgHash1}.jpg`))).toBe(true);
            expect(existsSync(join(outDir1, 'NOTE', `notes-${notesHash1}.json`))).toBe(true);

            expect(html1).toContain(`href="/favicon-${icoHash1}.ico"`);
            expect(html1).toContain(`href="/assets/${css1Name}"`);
            expect(html1).toContain(`src="/assets/${js1Name}"`);
            expect(css1).toContain(`background%20(3)-${bgHash1}.jpg`);

            // Modify both CSS-referenced image and JS-referenced JSON without touching src/
            writeFileSync(join(publicDir, 'imgs', 'background (3).jpg'), 'bg-v2-updated');
            writeFileSync(join(publicDir, 'NOTE', 'notes.json'), '{"notes":[{"id":"0002"}]}');

            await build({
                root: rootDir,
                logLevel: 'silent',
                plugins: [publicAssetHashPlugin()],
                build: {
                    outDir: outDir2,
                    emptyOutDir: true,
                    rollupOptions: {
                        output: {
                            entryFileNames: 'assets/[name]-[hash].js',
                            chunkFileNames: 'assets/[name]-[hash].js',
                            assetFileNames: 'assets/[name]-[hash][extname]',
                        },
                    },
                },
            });

            const html2 = readFileSync(join(outDir2, 'index.html'), 'utf8');
            const css2Name = readdirSync(join(outDir2, 'assets')).find((f) => f.endsWith('.css'))!;
            const js2Name = readdirSync(join(outDir2, 'assets')).find((f) => f.endsWith('.js'))!;

            expect(css2Name).not.toBe(css1Name);
            expect(js2Name).not.toBe(js1Name);
            expect(html2).toContain(`href="/assets/${css2Name}"`);
            expect(html2).toContain(`src="/assets/${js2Name}"`);
        });
    });
});
