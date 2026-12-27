import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('RadAttend runtime boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      let readable = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; path?: string };
        if (parsed?.error) {
          readable = parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
        }
      } catch {
        // Keep plain message
      }

      return (
        <div className="min-h-screen bg-[#090C10] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-[#10151C] border border-slate-800 p-6 space-y-4">
            <h1 className="text-lg font-semibold text-slate-50">Something went wrong</h1>
            <p className="text-sm text-slate-400 break-words">{readable}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] w-full rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-semibold text-[#041614] hover:bg-teal-300 transition-colors cursor-pointer"
            >
              Reload RadAttend
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
