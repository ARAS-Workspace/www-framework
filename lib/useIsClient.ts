import { useState, useEffect } from 'react';

/**
 * useIsClient Hook
 *
 * False in the server render and in the browser's first render, true once the
 * component has mounted. Wraps what only a browser can draw (Mermaid, DinoGame,
 * CodeHighlight), so the two renders write the same markup.
 */
export function useIsClient(): boolean {
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    setIsClient(true);
  }, []);

  return isClient;
}
