/**
 * Shared Mermaid theme variable palettes (single source of truth for app UI,
 * standalone HTML exporter, and CLI/server tooling).
 */

export type DiagramTheme = 'dark' | 'light';

export const MERMAID_DARK_VARS = {
  background: '#090c14',
  primaryColor: '#181f31',
  primaryTextColor: '#f0f5ff',
  primaryBorderColor: '#2dd4bf',
  lineColor: '#7888a8',
  secondaryColor: '#121725',
  tertiaryColor: '#0d111b',
  clusterBkg: '#121725',
  clusterBorder: '#33415c',
  edgeLabelBackground: '#121725',
  labelBackground: '#121725',
  actorBkg: '#181f31',
  actorBorder: '#2dd4bf',
  actorTextColor: '#f0f5ff',
  signalColor: '#9fb0cf',
  signalTextColor: '#e4ecfc',
  noteBkgColor: '#181f31',
  noteTextColor: '#e4ecfc',
  noteBorderColor: '#818cf8',
};

export const MERMAID_LIGHT_VARS = {
  background: '#f5f8fc',
  primaryColor: '#ffffff',
  primaryTextColor: '#0c1324',
  primaryBorderColor: '#0d9488',
  lineColor: '#4e5e7a',
  secondaryColor: '#eef3f9',
  tertiaryColor: '#e1e9f4',
  clusterBkg: '#eef3f9',
  clusterBorder: '#c8d4e6',
  edgeLabelBackground: '#f5f8fc',
  labelBackground: '#f0f5fb',
  actorBkg: '#ffffff',
  actorBorder: '#0d9488',
  actorTextColor: '#0c1324',
  signalColor: '#334155',
  signalTextColor: '#0c1324',
  noteBkgColor: '#eef2ff',
  noteTextColor: '#0c1324',
  noteBorderColor: '#4f46e5',
};

export type MermaidThemeVariables = typeof MERMAID_DARK_VARS;

export function getMermaidThemeVariables(theme: DiagramTheme): MermaidThemeVariables {
  return theme === 'light' ? MERMAID_LIGHT_VARS : MERMAID_DARK_VARS;
}
