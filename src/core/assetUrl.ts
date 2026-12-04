/**
 * Unified static asset URL resolver with build-time content hash support.
 *
 * In production builds, Vite injects `__PUBLIC_ASSET_MANIFEST__` mapping each
 * public asset's normalized path (e.g. "towers/imgs/towers.png") to its
 * content-hashed filename (e.g. "towers/imgs/towers-a1b2c3d4.png").
 * In development and tests, the manifest is empty and original paths are used.
 */

const EXTERNAL_URL_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

function getPublicAssetManifest(): Readonly<Record<string, string>> {
    return typeof __PUBLIC_ASSET_MANIFEST__ !== 'undefined'
        ? __PUBLIC_ASSET_MANIFEST__
        : {};
}

function getBaseUrl(overrideBase?: string): string {
    const raw = overrideBase ?? import.meta.env?.BASE_URL ?? '/';
    if (!raw) return '/';
    return raw.endsWith('/') ? raw : `${raw}/`;
}

/**
 * Normalize a local asset path into a manifest lookup key (no leading "/" or "./").
 */
export function normalizeAssetPath(path: string): string {
    let normalized = path.replace(/\\/g, '/');
    while (normalized.startsWith('./')) {
        normalized = normalized.slice(2);
    }
    normalized = normalized.replace(/^\/+/, '');
    return normalized;
}

export interface ResolveAssetUrlOptions {
    base?: string;
    manifest?: Readonly<Record<string, string>>;
}

/**
 * Resolve a public static asset path to its final runtime URL, applying Vite's
 * base path and any build-time content-hashed filename from the manifest.
 */
export function resolveAssetUrl(path: string, options?: ResolveAssetUrlOptions): string {
    if (!path || EXTERNAL_URL_RE.test(path)) {
        return path;
    }

    const suffixMatch = path.match(/^([^?#]+)([?#].*)?$/);
    const rawPathname = suffixMatch ? suffixMatch[1] : path;
    const suffix = suffixMatch?.[2] ?? '';

    const normalized = normalizeAssetPath(rawPathname);
    let decodedNormalized = normalized;
    try {
        decodedNormalized = decodeURIComponent(normalized);
    } catch {
        // Keep raw normalized path when percent-encoding is malformed
    }

    const manifest = options?.manifest ?? getPublicAssetManifest();
    const mapped = manifest[normalized] ?? manifest[decodedNormalized] ?? normalized;
    const base = getBaseUrl(options?.base);
    return `${base}${mapped}${suffix}`;
}
