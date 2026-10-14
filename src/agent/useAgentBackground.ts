import { useLayoutEffect, useMemo } from "react";
import { useAuth } from "react-oidc-context";
import { loadDefaultStyle } from "@/canvas/style-defaults";
import type { Background } from "./agent-store";

// The latest access token seen: an answer may go on writing into its page
// after the components that asked are gone.
let latestToken = "";

// How my agent answers reach their page when it is not on the canvas: its
// document opened with my token, new blocks in my default style (as the
// canvas would draw them).
export function useAgentBackground(): Background {
  const auth = useAuth();
  const token = auth.user?.access_token;
  const userId = auth.user?.profile.sub;
  useLayoutEffect(() => {
    if (token) latestToken = token;
  }, [token]);
  return useMemo(
    () => ({ token: () => latestToken, style: () => loadDefaultStyle(userId) }),
    [userId],
  );
}
