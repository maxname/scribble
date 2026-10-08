import { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { COLLAB_URL } from "./config";
import { groupPresence, type Presence, type PresenceUser } from "./presence";
import { useCollabDoc } from "./useCollabDoc";

const NOBODY: Presence = { here: [], elsewhere: [] };

// The signed-in user as others see them in presence and cursors.
export function useMe(): PresenceUser | null {
  const profile = useAuth().user?.profile;
  return useMemo(
    () =>
      profile
        ? {
            id: profile.sub,
            name: profile.name ?? profile.preferred_username ?? profile.email ?? "Без имени",
            ...(profile.email ? { email: profile.email } : {}),
          }
        : null,
    [profile],
  );
}

// Joins the project's presence document, publishing who I am and which page
// I look at, and returns everybody else grouped by page.
export function useProjectPresence(projectId: string, pageId: string | undefined): Presence {
  const { awareness } = useCollabDoc(`project:${projectId}`, COLLAB_URL);
  const me = useMe();
  const [presence, setPresence] = useState<Presence>(NOBODY);

  useEffect(() => {
    if (awareness && me) {
      awareness.setLocalState({ user: me, pageId: pageId ?? null });
    }
  }, [awareness, me, pageId]);

  useEffect(() => {
    if (!awareness || !me) {
      setPresence(NOBODY);
      return;
    }
    const update = () => setPresence(groupPresence(awareness.getStates(), me.id, pageId ?? null));
    update();
    awareness.on("change", update);
    return () => awareness.off("change", update);
  }, [awareness, me, pageId]);

  return presence;
}
