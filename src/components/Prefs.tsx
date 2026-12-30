'use client'
import { useState } from 'react'
import { postJSON, toast } from './client'
export function Prefs({ serviceEmail }: { serviceEmail: boolean }) {
  const [on, setOn] = useState(serviceEmail)
  const [busy, setBusy] = useState(false)
  return (
    <label className="choice" style={{ borderRadius: 10, border: '1px solid var(--line)', maxWidth: 620 }}>
      <input type="checkbox" checked={on} disabled={busy} data-testid="pref-service-email" onChange={async (e) => {
        const next = e.target.checked; setBusy(true); const r = await postJSON('/portal-api/preferences', { serviceEmail: next }); setBusy(false)
        if (!r.ok) { toast(r.data.error ?? 'Not saved', 'err'); return }
        setOn(next); toast(next ? 'Service reminders on' : 'Service reminders off')
      }} />
      <span><strong style={{ fontWeight: 500 }}>Service reminders by email</strong><span className="xs muted" style={{ display: 'block' }}>For example, a reminder that an assessment is unfinished. Never marketing. You can switch this off at any time.</span></span>
    </label>
  )
}
