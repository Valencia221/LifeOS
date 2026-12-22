import { Component, type ReactNode } from 'react';

/** Un fallo en una vista no deja la app en blanco. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div role="alert" className="flex-1 grid place-content-center justify-items-center gap-3 p-6 text-center">
        <p className="font-semibold">Esta vista tuvo un problema</p>
        <p className="selectable text-sm text-label2 max-w-md break-words">{this.state.error}</p>
        <button className="btn btn-primary" onClick={() => this.setState({ error: null })}>Reintentar</button>
      </div>
    );
  }
}
