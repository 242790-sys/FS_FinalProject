import { createContext } from 'react';

/** The DOM node pages portal their right-rail content into. */
export const RightRailTargetContext = createContext<HTMLElement | null>(null);
