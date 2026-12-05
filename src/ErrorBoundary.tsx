import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Golf app failed', error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="app content"><h1>Unable to open this view</h1><p className="notice error" role="alert">{this.state.error.message}</p><p>Nothing has been silently reset. Check browser storage availability and tournament setup, then reload. Do not clear site data if scores are pending.</p><button className="primary wide" onClick={() => window.location.reload()}>Reload app</button></main>;
  }
}
