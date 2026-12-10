/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" in the static (Netlify) build. */
  readonly VITE_STANDALONE?: string;
  /** Ready-made list offered on the empty start screen. */
  readonly VITE_DEFAULT_LIST_URL?: string;
}
