import { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { COLLAB_URL } from "./config";
import { groupPresence, type Presence, type PresenceUser } from "./presence";
import { useCollabDoc } from "./useCollabDoc";

const NOBODY: Presence = { here: [], elsewhere: [], agents: [] };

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

// Joins the project's presence document, publishing who I am, which page I
// look at and what my agent is doing, and returns everybody else grouped by
// page, with the agents at work.
export function useProjectPresence(
  projectId: string,
  pageId: string | undefined,
  agent: { pageId: string; label: string } | null = null,
): Presence {
  const { awareness } = useCollabDoc(`project:${projectId}`, COLLAB_URL);
  const me = useMe();
  const [presence, setPresence] = useState<Presence>(NOBODY);

  const agentPage = agent?.pageId;
  const agentLabel = agent?.label;
  useEffect(() => {
    if (awareness && me) {
      awareness.setLocalState({
        user: me,
        pageId: pageId ?? null,
        ...(agentPage && agentLabel && { agent: { pageId: agentPage, label: agentLabel } }),
      });
    }
  }, [awareness, me, pageId, agentPage, agentLabel]);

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
