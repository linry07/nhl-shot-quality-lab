export type FrontendAppMode = 'full' | 'demo'

/**
 * Build-time frontend mode selector.
 * - Defaults to 'full' so local WSL development retains the Historical Shots Explorer.
 * - Vercel demo builds explicitly invoke `npm run build:demo` (VITE_APP_MODE=demo).
 * Security never relies on this flag: demo_api enforces HTTP 403 on all /historical* routes.
 */
export const APP_MODE: FrontendAppMode =
  import.meta.env.VITE_APP_MODE === 'demo' ? 'demo' : 'full'

export const IS_DEMO_MODE = APP_MODE === 'demo'
