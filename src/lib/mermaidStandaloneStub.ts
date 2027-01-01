export const STANDALONE_MERMAID_FALLBACK_ERROR = 'STANDALONE_MERMAID_FALLBACK';

export interface PreRenderedMermaidWindow extends Window {
  __CLARITY_MERMAID_SVGS__?: Record<string, string>;
}

type MermaidTheme = 'dark' | 'light';

let activeTheme: MermaidTheme = 'dark';

function resolveTheme(id: string): MermaidTheme {
  if (id.startsWith('cc-mmd-light-')) return 'light';
  if (id.startsWith('cc-mmd-dark-')) return 'dark';
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'light') {
    return 'light';
  }
  return activeTheme;
}

export function initialize(config?: { theme?: string }): void {
  if (config?.theme === 'default' || config?.theme === 'light') {
    activeTheme = 'light';
  } else if (config?.theme) {
    activeTheme = 'dark';
  }
}

export async function render(id: string, chart: string): Promise<{ svg: string }> {
  const theme = resolveTheme(id);
  const preRendered =
    typeof window !== 'undefined'
      ? (window as PreRenderedMermaidWindow).__CLARITY_MERMAID_SVGS__
      : undefined;

  const svg = preRendered?.[`${theme}\0${chart}`] ?? preRendered?.[chart];
  if (typeof svg === 'string' && svg.length > 0) {
    return { svg };
  }

  throw new Error(STANDALONE_MERMAID_FALLBACK_ERROR);
}

const mermaidStandaloneStub = {
  initialize,
  render,
};

export default mermaidStandaloneStub;
