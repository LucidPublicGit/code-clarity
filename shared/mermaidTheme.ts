/**
 * Shared Mermaid theme variable palettes (single source of truth for app UI,
 * standalone HTML exporter, and CLI/server tooling).
 */

export type DiagramTheme = 'dark' | 'light';

export const MERMAID_DARK_VARS = {
  background: '#0b0b0e',
  primaryColor: '#18181e',
  primaryTextColor: '#f4f4f5',
  primaryBorderColor: '#60a5fa',
  lineColor: '#71717f',
  secondaryColor: '#121216',
  tertiaryColor: '#0d0d10',
  clusterBkg: '#121216',
  clusterBorder: '#3f3f4a',
  edgeLabelBackground: '#121216',
  labelBackground: '#121216',
  actorBkg: '#18181e',
  actorBorder: '#60a5fa',
  actorTextColor: '#f4f4f5',
  signalColor: '#a1a1b2',
  signalTextColor: '#e4e4ec',
  noteBkgColor: '#18181e',
  noteTextColor: '#e4e4ec',
  noteBorderColor: '#3f3f4a',
};

export const MERMAID_LIGHT_VARS = {
  background: '#f8fafc',
  primaryColor: '#ffffff',
  primaryTextColor: '#0f172a',
  primaryBorderColor: '#2563eb',
  lineColor: '#475569',
  secondaryColor: '#f1f5f9',
  tertiaryColor: '#e2e8f0',
  clusterBkg: '#f1f5f9',
  clusterBorder: '#cbd5e1',
  edgeLabelBackground: '#f8fafc',
  labelBackground: '#f4f6fa',
  actorBkg: '#ffffff',
  actorBorder: '#2563eb',
  actorTextColor: '#0f172a',
  signalColor: '#334155',
  signalTextColor: '#0f172a',
  noteBkgColor: '#fefce8',
  noteTextColor: '#0f172a',
  noteBorderColor: '#ca8a04',
};

export type MermaidThemeVariables = typeof MERMAID_DARK_VARS;

export function getMermaidThemeVariables(theme: DiagramTheme): MermaidThemeVariables {
  return theme === 'light' ? MERMAID_LIGHT_VARS : MERMAID_DARK_VARS;
}
