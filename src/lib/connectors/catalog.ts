/**
 * Apps people can ask for that don't have a native connector yet. They show in the app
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
  { id: "gmail", name: "Gmail", category: "Communication", description: "Email threads with customers and partners.", brand: { color: "#EA4335", monogram: "Gm" } },
  { id: "outlook", name: "Outlook", category: "Communication", description: "Microsoft 365 mail and calendar.", brand: { color: "#0078D4", monogram: "Ol" } },
  { id: "teams", name: "Microsoft Teams", category: "Communication", description: "Channels and chats in Teams.", brand: { color: "#5059C9", monogram: "Te" } },
  { id: "zoom", name: "Zoom", category: "Meetings", description: "Meeting recordings and transcripts.", brand: { color: "#0B5CFF", monogram: "Zm" } },
  { id: "granola", name: "Granola", category: "Meetings", description: "AI meeting notes.", brand: { color: "#3F6212", monogram: "Gr" } },
  { id: "hubspot", name: "HubSpot", category: "Sales & CRM", description: "Companies, contacts and deals.", brand: { color: "#FF7A59", monogram: "Hs" } },
  { id: "salesforce", name: "Salesforce", category: "Sales & CRM", description: "Accounts, opportunities and activity.", brand: { color: "#00A1E0", monogram: "Sf" } },
  { id: "zendesk", name: "Zendesk", category: "Support", description: "Support tickets and customer conversations.", brand: { color: "#03363D", monogram: "Zd" } },
  { id: "intercom", name: "Intercom", category: "Support", description: "Conversations and help center articles.", brand: { color: "#1F8DED", monogram: "Ic" } },
  { id: "figma", name: "Figma", category: "Design", description: "Design files and comments.", brand: { color: "#A259FF", monogram: "Fi" } },
  { id: "confluence", name: "Confluence", category: "Docs & knowledge", description: "Spaces and pages.", brand: { color: "#1868DB", monogram: "Cf" } },
  { id: "dropbox", name: "Dropbox", category: "Storage", description: "Files and folders.", brand: { color: "#0061FF", monogram: "Db" } },
  { id: "asana", name: "Asana", category: "Planning", description: "Projects and tasks.", brand: { color: "#F06A6A", monogram: "As" } },
  { id: "airtable", name: "Airtable", category: "Docs & knowledge", description: "Bases and records.", brand: { color: "#18BFFF", monogram: "At" } },
  { id: "stripe", name: "Stripe", category: "Finance", description: "Customers, subscriptions and revenue.", brand: { color: "#635BFF", monogram: "St" } },
];
