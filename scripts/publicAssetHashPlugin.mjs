import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';

export const HASH_LENGTH = 8;
export const SKIPPED_PUBLIC_EXTENSIONS = new Set(['.psd', '.xmind', '.xmp']);

const EXTERNAL_OR_SPECIAL_URL_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const CSS_URL_RE = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)/g;
const HTML_ATTR_URL_RE = /(\b(?:src|href)\s*=\s*)(["'])([^"']+)\2/gi;

/**
 * Compute a deterministic short SHA-256 content hash.
 * @param {Buffer | string} content
 * @param {number} [length]
 * @returns {string}
 */
export function computeContentHash(content, length = HASH_LENGTH) {
  return createHash('sha256').update(content).digest('hex').slice(0, length);
}

/**
 * Insert content hash before the file extension in a POSIX relative path.
 * Example: "towers/imgs/towers.png" -> "towers/imgs/towers-a1b2c3d4.png"
 * @param {string} relativePosixPath
 * @param {string} hash
 * @returns {string}
 */
export function buildHashedPath(relativePosixPath, hash) {
  const dir = posix.dirname(relativePosixPath);
  const ext = posix.extname(relativePosixPath);
  const base = posix.basename(relativePosixPath, ext);
  const hashedName = `${base}-${hash}${ext}`;
  return dir === '.' ? hashedName : `${dir}/${hashedName}`;
}

/**
 * Normalize a relative or root-absolute URL path into a manifest lookup key.
 * @param {string} rawPath
 * @param {string} [base]
 * @returns {string}
 */
export function normalizeManifestKey(rawPath, base = '/') {
  let normalized = rawPath.replace(/\\/g, '/');

  if (base && base !== '/' && base !== './') {
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    if (normalized.startsWith(normalizedBase)) {
      normalized = normalized.slice(normalizedBase.length);
    }
  }

  while (normalized.startsWith('./')) {
    normalized = normalized.slice(2);
  }
  normalized = normalized.replace(/^\/+/, '');
  return normalized;
}

/**
 * Percent-encode each segment of a POSIX path while preserving slashes.
 * @param {string} posixPath
 * @returns {string}
 */
export function encodePosixPath(posixPath) {
  return posixPath
    .split('/')
    .map((segment) => {
      if (segment === '.' || segment === '..' || segment === '') {
        return segment;
      }
      return encodeURIComponent(segment);
    })
    .join('/');
}

/**
 * Normalize Vite base option for URL prefixing.
 * @param {string} base
 * @returns {string}
 */
function normalizeBasePrefix(base) {
  if (!base || base === '/') return '/';
  return base.endsWith('/') ? base : `${base}/`;
}

/**
 * Lookup a raw URL pathname in the public asset manifest.
 * @param {string} rawUrl
 * @param {Record<string, string>} manifest
 * @param {string} base
 * @param {string} [fromDir] Directory of the referencing file (POSIX relative to dist root)
 * @returns {{ hashedPath: string; suffix: string } | null}
 */
function resolveManifestMatch(rawUrl, manifest, base, fromDir = '') {
  if (!rawUrl || EXTERNAL_OR_SPECIAL_URL_RE.test(rawUrl)) {
    return null;
  }

  const suffixMatch = rawUrl.match(/^([^?#]+)([?#].*)?$/);
  const rawPathname = suffixMatch ? suffixMatch[1] : rawUrl;
  const suffix = suffixMatch?.[2] ?? '';

  let normalized;
  if (fromDir && (rawPathname.startsWith('./') || rawPathname.startsWith('../'))) {
    normalized = posix.normalize(posix.join(fromDir, rawPathname)).replace(/^\/+/, '');
  } else {
    normalized = normalizeManifestKey(rawPathname, base);
  }

  let decoded = normalized;
  try {
    decoded = decodeURIComponent(normalized);
  } catch {
    // Keep raw normalized key when percent-encoding is malformed
  }

  const hashedPath = manifest[normalized] ?? manifest[decoded];
  if (!hashedPath) {
    return null;
  }
  return { hashedPath, suffix };
}

/**
 * Scan a public directory synchronously and compute content hashes for all
 * runtime static files in deterministic path order.
 * @param {string} publicDir
 * @returns {{ manifest: Record<string, string>; assets: Array<{ originalPath: string; hashedPath: string; hash: string; buffer: Buffer }> }}
 */
export function collectPublicAssets(publicDir) {
  /** @type {string[]} */
  const relativePaths = [];

  /**
   * @param {string} currentDir
   * @param {string} relDir
   */
  function walk(currentDir, relDir) {
    let entries;
    try {
      entries = readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = join(currentDir, entry.name);
      const nextRel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, nextRel);
      } else if (entry.isFile()) {
        const ext = posix.extname(entry.name).toLowerCase();
        if (SKIPPED_PUBLIC_EXTENSIONS.has(ext)) {
          continue;
        }
        relativePaths.push(nextRel);
      }
    }
  }

  try {
    if (statSync(publicDir).isDirectory()) {
      walk(publicDir, '');
    }
  } catch {
    return { manifest: {}, assets: [] };
  }

  // Sort deterministically so injected __PUBLIC_ASSET_MANIFEST__ is reproducible
  relativePaths.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  /** @type {Record<string, string>} */
  const manifest = {};
  /** @type {Array<{ originalPath: string; hashedPath: string; hash: string; buffer: Buffer }>} */
  const assets = [];

  for (const originalPath of relativePaths) {
    const buffer = readFileSync(join(publicDir, originalPath));
    const hash = computeContentHash(buffer);
    const hashedPath = buildHashedPath(originalPath, hash);
    manifest[originalPath] = hashedPath;
    assets.push({ originalPath, hashedPath, hash, buffer });
  }

  return { manifest, assets };
}

/**
 * Rewrite url(...) references to hashed public assets inside a built CSS file.
 * When base is relative ("./"), emits paths relative to the CSS asset directory.
 * @param {string} cssContent
 * @param {string} cssFileName
 * @param {Record<string, string>} manifest
 * @param {string} [base]
 * @returns {string}
 */
export function rewriteCssAssetUrls(cssContent, cssFileName, manifest, base = '/') {
  const isRelativeBase = base === './' || base === '';
  const basePrefix = normalizeBasePrefix(base);
  const cssDir = posix.dirname(cssFileName);
  const fromDir = cssDir === '.' ? '' : cssDir;

  return cssContent.replace(CSS_URL_RE, (fullMatch, doubleQuoted, singleQuoted, unquoted) => {
    const rawUrl = doubleQuoted ?? singleQuoted ?? unquoted ?? '';
    const match = resolveManifestMatch(rawUrl, manifest, base, fromDir);
    if (!match) {
      return fullMatch;
    }

    let targetPath;
    if (isRelativeBase) {
      const rel = posix.relative(fromDir, match.hashedPath);
      targetPath = rel.startsWith('.') ? rel : `./${rel}`;
    } else {
      targetPath = `${basePrefix}${match.hashedPath}`;
    }

    const encodedUrl = `${encodePosixPath(targetPath)}${match.suffix}`;
    const needsQuotes =
      doubleQuoted !== undefined ||
      singleQuoted !== undefined ||
      /[\s()"']/.test(encodedUrl);

    if (singleQuoted !== undefined) {
      return `url('${encodedUrl}')`;
    }
    if (needsQuotes) {
      return `url("${encodedUrl}")`;
    }
    return `url(${encodedUrl})`;
  });
}

/**
 * Rewrite src/href references to hashed public assets inside built HTML.
 * @param {string} htmlContent
 * @param {Record<string, string>} manifest
 * @param {string} [base]
 * @returns {string}
 */
export function rewriteHtmlAssetUrls(htmlContent, manifest, base = '/') {
  const basePrefix = normalizeBasePrefix(base);

  return htmlContent.replace(HTML_ATTR_URL_RE, (fullMatch, prefix, quote, rawUrl) => {
    const match = resolveManifestMatch(rawUrl, manifest, base);
    if (!match) {
      return fullMatch;
    }

    const rewrittenUrl = `${basePrefix}${match.hashedPath}${match.suffix}`;
    return `${prefix}${quote}${rewrittenUrl}${quote}`;
  });
}

/**
 * Replace the content hash segment in a Vite emitted asset filename.
 * Example: "assets/index-CUMpBkvI.css" + "1234abcd" -> "assets/index-1234abcd.css"
 * @param {string} fileName
 * @param {string} newHash
 * @returns {string}
 */
export function replaceHashInAssetFileName(fileName, newHash) {
  const dir = posix.dirname(fileName);
  const ext = posix.extname(fileName);
  const base = posix.basename(fileName, ext);
  const lastDash = base.lastIndexOf('-');
  const nextBase =
    lastDash > 0 ? `${base.slice(0, lastDash)}-${newHash}` : `${base}-${newHash}`;
  const nextName = `${nextBase}${ext}`;
  return dir === '.' ? nextName : `${dir}/${nextName}`;
}

/**
 * Escape special regex characters in a literal string.
 * @param {string} value
 * @returns {string}
 */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Remove a public asset from a dist directory, matching both its original
 * filename and any content-hashed filename ("<stem>-<8hex><ext>").
 * @param {string} rootDir
 * @param {string} relativePosixPath
 * @returns {Promise<number>} Number of files removed
 */
export async function removePublicAsset(rootDir, relativePosixPath) {
  let removed = 0;
  const exactPath = join(rootDir, relativePosixPath);
  try {
    await rm(exactPath, { force: true });
    removed++;
  } catch {
    // ignore
  }

  const targetDir = dirname(exactPath);
  const ext = posix.extname(relativePosixPath);
  const stem = posix.basename(relativePosixPath, ext);
  const hashedRe = new RegExp(`^${escapeRegExp(stem)}-[0-9a-f]{${HASH_LENGTH}}${escapeRegExp(ext)}$`);

  let entries;
  try {
    entries = await readdir(targetDir, { withFileTypes: true });
  } catch {
    return removed;
  }

  for (const entry of entries) {
    if (entry.isFile() && hashedRe.test(entry.name)) {
      await rm(join(targetDir, entry.name), { force: true });
      removed++;
    }
  }

  return removed;
}

/**
 * Vite plugin that content-hashes all runtime static files in `public/`,
 * injects `__PUBLIC_ASSET_MANIFEST__`, rewrites HTML and CSS references,
 * and updates CSS bundle hashes when referenced public assets change.
 * @returns {import('vite').Plugin}
 */
export function publicAssetHashPlugin() {
  /** @type {Record<string, string>} */
  let manifest = {};
  /** @type {Array<{ originalPath: string; hashedPath: string; hash: string; buffer: Buffer }>} */
  let publicAssets = [];
  let resolvedBase = '/';
  let isBuild = false;

  return {
    name: 'public-asset-hash',
    enforce: 'post',

    config(userConfig, env) {
      isBuild = env.command === 'build';
      if (!isBuild) {
        manifest = {};
        publicAssets = [];
        return {
          define: {
            __PUBLIC_ASSET_MANIFEST__: JSON.stringify({}),
          },
        };
      }

      const rootDir = userConfig.root ? resolve(userConfig.root) : process.cwd();
      const publicDirConfig = userConfig.publicDir;
      if (publicDirConfig === false) {
        manifest = {};
        publicAssets = [];
      } else {
        const publicDir = resolve(rootDir, publicDirConfig || 'public');
        const collected = collectPublicAssets(publicDir);
        manifest = collected.manifest;
        publicAssets = collected.assets;
      }

      return {
        define: {
          __PUBLIC_ASSET_MANIFEST__: JSON.stringify(manifest),
        },
        build: {
          copyPublicDir: false,
        },
      };
    },

    configResolved(resolvedConfig) {
      resolvedBase = resolvedConfig.base;
      isBuild = resolvedConfig.command === 'build';
    },

    generateBundle(_options, bundle) {
      if (!isBuild) {
        return;
      }

      // 1. Emit all hashed public static assets into the output bundle
      for (const asset of publicAssets) {
        this.emitFile({
          type: 'asset',
          fileName: asset.hashedPath,
          source: asset.buffer,
        });
      }

      // 2. Rewrite CSS url(...) references and re-hash CSS files whose content changed
      /** @type {Map<string, string>} */
      const renamedFiles = new Map();

      for (const fileName of Object.keys(bundle)) {
        if (!fileName.endsWith('.css')) continue;
        const item = bundle[fileName];
        if (!item || item.type !== 'asset') continue;

        const originalCss =
          typeof item.source === 'string'
            ? item.source
            : Buffer.from(item.source).toString('utf8');
        let rewrittenCss = rewriteCssAssetUrls(originalCss, fileName, manifest, resolvedBase);
        if (rewrittenCss === originalCss) continue;

        // Recompute CSS filename hash so CF/browsers invalidate CSS when referenced assets change
        const cssBodyWithoutMap = rewrittenCss.replace(
          /\n?\/\*# sourceMappingURL=.*?\*\/\s*$/,
          '',
        );
        const newHash = computeContentHash(cssBodyWithoutMap);
        const newFileName = replaceHashInAssetFileName(fileName, newHash);

        const oldMapName = `${fileName}.map`;
        const newMapName = `${newFileName}.map`;
        if (newFileName !== fileName && bundle[oldMapName]) {
          const mapAsset = bundle[oldMapName];
          const oldMapBase = posix.basename(oldMapName);
          const newMapBase = posix.basename(newMapName);
          rewrittenCss = rewrittenCss.replace(
            `sourceMappingURL=${oldMapBase}`,
            `sourceMappingURL=${newMapBase}`,
          );
          if (mapAsset.type === 'asset') {
            mapAsset.fileName = newMapName;
          }
          bundle[newMapName] = mapAsset;
          delete bundle[oldMapName];
        }

        item.source = rewrittenCss;

        if (newFileName !== fileName) {
          item.fileName = newFileName;
          bundle[newFileName] = item;
          delete bundle[fileName];
          renamedFiles.set(fileName, newFileName);
        }
      }

      // 3. Rewrite HTML public asset URLs and update renamed CSS references
      for (const fileName of Object.keys(bundle)) {
        if (!fileName.endsWith('.html')) continue;
        const item = bundle[fileName];
        if (!item || item.type !== 'asset') continue;

        let html =
          typeof item.source === 'string'
            ? item.source
            : Buffer.from(item.source).toString('utf8');
        html = rewriteHtmlAssetUrls(html, manifest, resolvedBase);

        for (const [oldFile, newFile] of renamedFiles) {
          html = html.split(oldFile).join(newFile);
        }

        item.source = html;
      }

      // 4. Update any JS chunk references to renamed CSS files (e.g. Vite preload maps)
      if (renamedFiles.size > 0) {
        for (const item of Object.values(bundle)) {
          if (item.type !== 'chunk') continue;
          let code = item.code;
          for (const [oldFile, newFile] of renamedFiles) {
            if (code.includes(oldFile)) {
              code = code.split(oldFile).join(newFile);
            }
          }
          item.code = code;
        }
      }
    },
  };
}
