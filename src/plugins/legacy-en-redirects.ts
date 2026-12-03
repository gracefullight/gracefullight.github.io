import type { PluginOptions } from "@docusaurus/plugin-client-redirects";
import type { LoadContext, Plugin } from "@docusaurus/types";

import clientRedirectsPlugin from "@docusaurus/plugin-client-redirects";

export { validateOptions } from "@docusaurus/plugin-client-redirects";

// English used to live under /en/ until it became the default locale and moved
// to the site root. Point every old /en/<path> URL at its new /<path> page.
export function legacyEnPath(path: string) {
  // Skip files such as /404.html: they are not pages that moved.
  if (path.endsWith(".html")) return undefined;
  return `/en${path}`;
}

// Only the default (English) locale build gets the redirects. Other locales
// build into their own folder (e.g. /ko/), where /en/ paths make no sense.
export default function legacyEnRedirectsPlugin(
  context: LoadContext,
  options: PluginOptions,
): Plugin<void> | null {
  const { currentLocale, defaultLocale } = context.i18n;
  if (currentLocale !== defaultLocale) return null;
  return clientRedirectsPlugin(context, {
    ...options,
    createRedirects: legacyEnPath,
  });
}
