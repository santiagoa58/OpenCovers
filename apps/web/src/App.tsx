import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ServerUnreachable } from "@/components/auth/server-unreachable";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthScreen } from "@/components/auth/auth-screen";
import { InviteGate } from "@/components/auth/invite-screen";
import { Dashboard } from "@/components/dashboard";
import { authClient } from "@/lib/auth-client";
import { forgetPerson } from "@/lib/forget";
import { takeInviteToken } from "@/lib/invite-link";
import { claimChats } from "@/stores/assistant-chats-store";
import { claimPlans } from "@/stores/seating-store";

export default function App({ inviteToken = null }: { inviteToken?: string | null }) {
  const { data: session, isPending, error, refetch } = authClient.useSession();
  const queryClient = useQueryClient();
  const [token, setToken] = useState(inviteToken);

  // What one person read and did stays in this browser's memory, and the device is often shared. When they sign
  // out, or someone else is signed in, all of it is forgotten before the next person sees a screen. A session that
  // could not be read is not a sign-out, so everything waits.
  const userId = session?.user?.id ?? null;
  const unread = isPending || (!userId && Boolean(error));
  const [holder, setHolder] = useState<string | null>(null);
  useEffect(() => {
    if (unread || holder === userId) return;
    if (holder) forgetPerson(queryClient);
    if (userId) {
      claimPlans(userId);
      claimChats(userId);
    }
    setHolder(userId);
  }, [unread, holder, userId, queryClient]);
  // Someone else was signed in without a sign-out in between (from another tab, say): no screen until that is done.
  const forgetting = !unread && holder !== null && holder !== userId;

  useEffect(() => {
    const onHashChange = () => {
      const next = takeInviteToken();
      if (next) setToken(next);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (isPending || (session && forgetting)) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Skeleton className="h-10 w-64" />
      </div>
    );
  }

  // Not signed in and the session could not be read: the server did not answer, which is not the same as signed out.
  if (!session && error) return <ServerUnreachable onRetry={() => void refetch()} />;

  if (token) {
    return <InviteGate token={token} account={session ? session.user.email : null} onDone={() => setToken(null)} />;
  }

  return session ? <Dashboard /> : <AuthScreen />;
}
