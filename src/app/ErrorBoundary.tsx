import { Component, useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { Button, Callout } from '../components/ui';

interface ErrorBoundaryState {
  readonly failed: boolean;
  readonly chunkLoadFailed: boolean;
}

/** Browsers use different messages for an unavailable dynamic import. */
function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'ChunkLoadError'
    || /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading chunk [\w-]+ failed|unable to preload css for/i.test(error.message);
}

function ErrorFallback({ chunkLoadFailed }: { readonly chunkLoadFailed: boolean }): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  return (
    <div className="meridian-store-state">
      <Callout tone="negative" role="alert">
        <h1 ref={heading} tabIndex={-1} data-error-heading={true} className="meridian-store-state__title">
          This page couldn't be displayed
        </h1>
        <p>Something went wrong while displaying Meridian. Reload to try again.</p>
        {chunkLoadFailed && <p>A new version may be available. Reload to get the latest version.</p>}
      </Callout>
      <div className="meridian-store-state__actions">
        <Button variant="primary" onClick={() => window.location.reload()}>Reload</Button>
      </div>
    </div>
  );
}

/** Contains render and lazy-import failures without recording or sending error details. */
export class ErrorBoundary extends Component<{ readonly children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false, chunkLoadFailed: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { failed: true, chunkLoadFailed: isChunkLoadError(error) };
  }

  override render(): ReactNode {
    return this.state.failed
      ? <ErrorFallback chunkLoadFailed={this.state.chunkLoadFailed} />
      : this.props.children;
  }
}
