import React from 'react';
import { ShieldAlert, Download, RotateCcw } from 'lucide-react';

/**
 * Global React Error Boundary ensuring no runtime error ever causes a blank white screen.
 * Provides safe recovery actions: Export Backup and Reset View.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error occurred.',
    };
  }

  componentDidCatch() {
    // Error details remain local in memory — never logged externally.
  }

  handleResetView = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof this.props.onResetView === 'function') {
      this.props.onResetView();
    }
  };

  handleExportBackup = () => {
    if (typeof this.props.onExportBackup === 'function') {
      this.props.onExportBackup();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900">
          <div className="w-full max-w-lg rounded-2xl border border-rose-200 bg-white p-6 shadow-md">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-bold text-slate-900">
                  GlassClause Safe Recovery
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  A display error occurred, so we paused this view to protect your local workspace. Your saved projects remain intact in your encrypted local vault.
                </p>
                {this.state.errorMessage && (
                  <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-xs text-slate-700">
                    {this.state.errorMessage}
                  </pre>
                )}
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={this.handleExportBackup}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Backup
                  </button>
                  <button
                    type="button"
                    onClick={this.handleResetView}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset View
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
