import { createFileRoute } from "@tanstack/react-router";
import { CanopyApp } from "@/components/canopy/CanopyApp";

export const Route = createFileRoute("/")({ component: CanopyApp });
