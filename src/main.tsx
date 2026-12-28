import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import "./styles.css";

const CanopyApp = lazy(() => import("@/components/canopy/CanopyApp").then((m) => ({ default: m.CanopyApp })));
const DesktopBoard = lazy(() => import("@/components/canopy/DesktopBoard").then((m) => ({ default: m.DesktopBoard })));

const params = new URLSearchParams(window.location.search);
const boardId = params.get("board");
if (boardId) {
  document.documentElement.classList.add("board-mode");
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <Suspense fallback={null}>
          {boardId ? <DesktopBoard displayId={boardId} /> : <CanopyApp />}
        </Suspense>
      </ErrorBoundary>
    </StrictMode>,
  );
}
