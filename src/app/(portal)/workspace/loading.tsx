/** Skeleton with the same geometry as the overview: header, list rows, aside card. */
export default function Loading() {
  return <div className="container page" role="status" aria-busy="true" aria-label="Loading workspace" data-testid="skeleton">
    <div className="page-head"><div className="skel skel-line" style={{ width: 160 }} /><div className="skel skel-title" /></div>
    <div className="split"><div className="stack">{[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 64, borderRadius: 10 }} />)}</div><div className="skel skel-block" style={{ height: 160 }} /></div>
  </div>
}
