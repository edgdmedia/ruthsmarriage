/**
 * Image URLs on the media bucket's own domain, resized at Cloudflare's edge
 * (same approach as checkclimate.africa; deploying-emdash-cloudflare/vps.md,
 * "Media on its own domain").
 *
 * With MEDIA_PUBLIC_URL set (https://media.ruthsmarriage.com), an image stored
 * at `<key>` in the ruthsmarriage-media bucket is linked as
 *
 *   <base>/<key>                              the original (og:image, JSON-LD)
 *   <base>/cdn-cgi/image/<options>/<key>      a resized WebP (on the page)
 *
 * so the bytes never pass through the Node process. Unset (laptop, CI, or the
 * server before the switch), images keep EmDash's /_emdash/api/media/file route.
 *
 * Transformations are counted per unique URL a month (5,000 free per account,
 * shared by every site on it), so every image asks for one fixed size: at most
 * 1200px wide (the widest column is ~560px, so this covers 2x screens), never
 * enlarged. `onerror=redirect` serves the original if a transformation fails
 * or the allowance runs out.
 */

const MEDIA_ROUTE = "/_emdash/api/media/file/";

/** Read at request time: systemd passes it from /etc/ruthsmarriage.env. */
const base = (): string => (process.env.MEDIA_PUBLIC_URL ?? "").replace(/\/+$/, "");

const encodeKey = (key: string): string => key.split("/").map(encodeURIComponent).join("/");

// AVIF input fails to transform (err 9520), and SVG/GIF gain nothing: link the original.
const NOT_RESIZABLE = /\.(avif|svg|gif)$/i;

/** The original file: media domain when configured, else EmDash's route. */
export function originalUrl(key: string): string {
	const b = base();
	return b ? `${b}/${encodeKey(key)}` : `${MEDIA_ROUTE}${key}`;
}

/** The image to show on a page: edge-resized WebP when configured, else the original. */
export function displayUrl(key: string): string {
	const b = base();
	if (!b || NOT_RESIZABLE.test(key)) return originalUrl(key);
	return `${b}/cdn-cgi/image/width=1200,fit=scale-down,format=webp,quality=75,onerror=redirect/${encodeKey(key)}`;
}

/** Make a site-relative URL absolute; full URLs (the media domain) pass through. */
export function absoluteUrl(src: string, siteUrl: string): string {
	return /^https?:\/\//i.test(src) ? src : `${siteUrl}${src}`;
}
