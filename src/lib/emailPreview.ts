import type { EmailAdapter } from 'payload'

/**
 * Payload email adapter for the prototype (ADR-009): nothing is sent and no message content is logged (PII
 * minimisation, prompt §19). Payload only emails for admin account flows (for example password reset), which stay
 * inert until a real, DPO-approved adapter is chosen (Requires Mark). Also stops Payload's "No email adapter
 * provided" start-up warning, which wrote whole messages to the console.
 */
export const previewOnlyEmail: EmailAdapter = () => ({
  name: 'wigmore-portal-preview-only',
  defaultFromAddress: 'no-reply@example.test',
  defaultFromName: 'Wigmore Portal (prototype)',
  sendEmail: async () => ({ previewed: true, sent: false }),
})
