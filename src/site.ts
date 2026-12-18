/**
 * Where this copy of TESSSERA lives: its source repository and its site.
 */
export const SOURCE_REPO = 'github.com/thoschaefer/tesssera';
export const SOURCE_URL = `https://${SOURCE_REPO}`;

/**
 * The site's own address, wherever it is served from (Vite's base path).
 * Opened as a local file, there is no site: the source repository instead.
 */
export function siteUrl(): string {
  const { protocol, origin } = window.location;
  if (protocol !== 'http:' && protocol !== 'https:') return SOURCE_URL;
  return new URL(import.meta.env.BASE_URL, origin).href;
}
