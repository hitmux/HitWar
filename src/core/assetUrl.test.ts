import { describe, expect, it } from 'vitest';
import { normalizeAssetPath, resolveAssetUrl } from './assetUrl';

describe('assetUrl', () => {
    describe('normalizeAssetPath', () => {
        it('strips leading slashes and dot-slash prefixes', () => {
            expect(normalizeAssetPath('/towers/imgs/towers.png')).toBe('towers/imgs/towers.png');
            expect(normalizeAssetPath('./towers/imgs/towers.png')).toBe('towers/imgs/towers.png');
            expect(normalizeAssetPath('././sound/号角.mp3')).toBe('sound/号角.mp3');
            expect(normalizeAssetPath('NOTE/0001.md')).toBe('NOTE/0001.md');
            expect(normalizeAssetPath('\\icon\\down.png')).toBe('icon/down.png');
        });
    });

    describe('resolveAssetUrl', () => {
        const manifest = {
            'towers/imgs/towers.png': 'towers/imgs/towers-1234abcd.png',
            'NOTE/notes.json': 'NOTE/notes-5678ef01.json',
            'NOTE/0001.md': 'NOTE/0001-9abcdef0.md',
            'sound/号角.mp3': 'sound/号角-deadbeef.mp3',
        };

        it('maps known public assets to their hashed filenames under root base', () => {
            expect(resolveAssetUrl('/towers/imgs/towers.png', { base: '/', manifest }))
                .toBe('/towers/imgs/towers-1234abcd.png');
            expect(resolveAssetUrl('NOTE/notes.json', { base: '/', manifest }))
                .toBe('/NOTE/notes-5678ef01.json');
            expect(resolveAssetUrl('/NOTE/0001.md', { base: '/', manifest }))
                .toBe('/NOTE/0001-9abcdef0.md');
        });

        it('supports relative base for offline builds and custom sub-path bases', () => {
            expect(resolveAssetUrl('./sound/号角.mp3', { base: './', manifest }))
                .toBe('./sound/号角-deadbeef.mp3');
            expect(resolveAssetUrl('/sound/号角.mp3', { base: './', manifest }))
                .toBe('./sound/号角-deadbeef.mp3');
            expect(resolveAssetUrl('/towers/imgs/towers.png', { base: '/hitwar/', manifest }))
                .toBe('/hitwar/towers/imgs/towers-1234abcd.png');
            expect(resolveAssetUrl('/towers/imgs/towers.png', { base: '/hitwar', manifest }))
                .toBe('/hitwar/towers/imgs/towers-1234abcd.png');
        });

        it('resolves percent-encoded paths and preserves query strings and fragments', () => {
            expect(resolveAssetUrl('/sound/%E5%8F%B7%E8%A7%92.mp3?t=1#frag', { base: '/', manifest }))
                .toBe('/sound/号角-deadbeef.mp3?t=1#frag');
        });

        it('falls back to original path when not present in manifest', () => {
            expect(resolveAssetUrl('/unknown/file.png', { base: '/', manifest }))
                .toBe('/unknown/file.png');
            expect(resolveAssetUrl('/towers/imgs/towers.png', { base: '/', manifest: {} }))
                .toBe('/towers/imgs/towers.png');
        });

        it('leaves external, data, blob, protocol-relative, and fragment URLs untouched', () => {
            expect(resolveAssetUrl('https://example.com/a.png', { base: '/', manifest }))
                .toBe('https://example.com/a.png');
            expect(resolveAssetUrl('http://localhost:3000/a.png', { base: '/', manifest }))
                .toBe('http://localhost:3000/a.png');
            expect(resolveAssetUrl('data:image/png;base64,abc', { base: '/', manifest }))
                .toBe('data:image/png;base64,abc');
            expect(resolveAssetUrl('blob:https://example.com/123', { base: '/', manifest }))
                .toBe('blob:https://example.com/123');
            expect(resolveAssetUrl('//cdn.example.com/a.png', { base: '/', manifest }))
                .toBe('//cdn.example.com/a.png');
            expect(resolveAssetUrl('#section', { base: '/', manifest }))
                .toBe('#section');
            expect(resolveAssetUrl('', { base: '/', manifest })).toBe('');
        });
    });
});
