/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Google OAuth web client id for Drive sync; sync is unavailable when unset. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
