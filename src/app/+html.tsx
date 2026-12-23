import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

import { colors } from '@/constants/tokens';

const appStyles = `
  html, body { background: ${colors.ink}; color-scheme: dark; overscroll-behavior: none; }
  html { -webkit-text-size-adjust: 100%; }
  button, a, [role="button"], [role="tab"] { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  button, [role="button"], [role="tab"] { user-select: none; }
  :is(button, a, [role="button"], [role="tab"], [role="switch"], [role="checkbox"]):focus-visible {
    outline: 2px solid ${colors.gold};
    outline-offset: -2px;
  }
`;

export default function RootHtml({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();

  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <meta name="theme-color" content={colors.ink} />
        <ScrollViewStyleReset />
        <style>{appStyles}</style>
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
