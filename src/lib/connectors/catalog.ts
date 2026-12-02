/**
 * Apps people can ask for that aren't connectable yet (most apps connect through Nango; see
 * connectors/nango-apps.ts). They show in the app
 * directory (onboarding and Settings) with a "Request" button; requests show up in activity so
 * whoever runs the hub knows what to add next (natively or through an integration platform).
 */
export interface CatalogApp {
  id: string;
  name: string;
  category: string;
  description: string;
  brand: { color: string; monogram: string };
}

export const CATALOG: CatalogApp[] = [
  { id: "granola", name: "Granola", category: "Meetings", description: "AI meeting notes.", brand: { color: "#3F6212", monogram: "Gr" } },
  { id: "figma", name: "Figma", category: "Design", description: "Design files and comments.", brand: { color: "#A259FF", monogram: "Fi" } },
  { id: "airtable", name: "Airtable", category: "Docs & knowledge", description: "Bases and records.", brand: { color: "#18BFFF", monogram: "At" } },
];
