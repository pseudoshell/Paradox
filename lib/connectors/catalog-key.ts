/**
 * Catalog branding (logos, template names, descriptions) is keyed by the
 * catalog slug an installation was created from, not by the installation's own
 * UUID. User-defined servers carry a `custom_<id>` slug, which is deliberately
 * absent from the catalog maps so they fall back to the generic icon.
 */
export function resolveCatalogKey(integration: { catalogId?: string; id: string }): string {
  return integration.catalogId ?? integration.id;
}
