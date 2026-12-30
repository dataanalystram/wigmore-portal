'use client'
export default function Error({ reset }: { reset: () => void }) {
  return <div className="container state-page" data-testid="error-state"><p className="code">Something went wrong</p><h1>We could not load this view</h1>
    <p>Nothing you saved has been lost: answers are stored as you go. Try again, or return to your workspace.</p>
    <div className="row"><button className="btn btn-primary" onClick={reset} data-testid="error-retry">Try again</button><a className="btn btn-secondary" href="/workspace">Workspace</a></div></div>
}
