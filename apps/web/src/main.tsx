import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { LocaleBoundary } from "@/i18n/boundary";
import { MotionProvider } from "@/components/ui/motion-provider";
import { Toaster } from "@/components/ui/sonner";
import { takeInviteToken } from "@/lib/invite-link";
import { queryClient } from "@/lib/query-client";
import { ThemeProvider } from "@/lib/theme-provider";
import "./index.css";

const inviteToken = takeInviteToken();
const root = document.getElementById("root");
// index.html always has the element; without it there is nothing to draw into.
if (!root) throw new Error("index.html has no #root element");

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <LocaleBoundary>
            <App inviteToken={inviteToken} />
          </LocaleBoundary>
          <Toaster />
        </MotionProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
