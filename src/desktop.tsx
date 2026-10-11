import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CanopyApp } from "@/components/canopy/CanopyApp";
import "./styles.css";

const root = document.getElementById("app");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <CanopyApp />
    </StrictMode>,
  );
}
