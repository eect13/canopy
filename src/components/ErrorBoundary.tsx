import { Component, type ErrorInfo, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Canopy crashed:", error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-bg px-6 text-center text-fg">
        <span className="text-danger" aria-hidden="true">
          <TriangleAlert className="size-10" strokeWidth={2} />
        </span>
        <h1 className="font-display text-2xl tracking-tight">Something went wrong</h1>
        <p className="max-w-md text-sm break-words text-muted">
          {this.state.error.message || "An unexpected error occurred. Try reloading Canopy."}
        </p>
        <button
          type="button"
          className="mt-2 h-11 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </main>
    );
  }
}
