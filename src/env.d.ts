/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OIDC_AUTHORITY?: string;
  readonly VITE_OIDC_CLIENT_ID?: string;
  readonly VITE_COLLAB_URL?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_ICONIFY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
