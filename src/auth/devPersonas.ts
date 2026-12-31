/**
 * DEVELOPMENT-ONLY persona switcher (prompt §19). Compiled in only when PORTAL_DEV_PERSONAS=enabled at BUILD time:
 * next.config.mjs inlines the value and refuses to build with it when PORTAL_ENV/VERCEL_ENV is production.
 * All personas are fictional (example.test).
 */
export const devPersonasEnabled = (): boolean => process.env.PORTAL_DEV_PERSONAS === 'enabled' && process.env.PORTAL_ENV !== 'production'

export type Persona = { key: string; name: string; role: string; org: string; scenario: string }
export const PERSONAS: Persona[] = [
  { key: 'priya', name: 'Priya Nair', role: 'Prospect', org: 'Northwind Learning', scenario: 'No learning platform yet: new implementation discovery' },
  { key: 'sam', name: 'Sam Okafor', role: 'Customer', org: 'Contoso Analytics', scenario: 'Existing Skilljar customer with an unfinished assessment' },
  { key: 'mara', name: 'Mara Lindqvist', role: 'Customer', org: 'Fabrikam Health', scenario: 'Migrating from another CS platform' },
  { key: 'theo', name: 'Theo Brandt', role: 'Customer', org: 'Tailspin Software', scenario: 'Retention programme in delivery, with outcome tracking' },
  { key: 'alex', name: 'Alex Romero', role: 'Gainsight AE', org: 'Gainsight AE desk', scenario: 'Explores Wigmore services in AE language' },
  { key: 'cora', name: 'Cora Diaz', role: 'Wigmore consultant', org: 'Delegated: Contoso Analytics', scenario: 'Works on behalf of an authorised customer' },
  { key: 'pat', name: 'Pat Mensah', role: 'Partner', org: 'One granted Fabrikam journey', scenario: 'Collaborates on an explicitly assigned journey' },
  { key: 'avery', name: 'Avery Chen', role: 'Commercial approver', org: 'Assigned: Contoso, Northwind, Tailspin', scenario: 'Reviews draft scope and pricing' },
  { key: 'ezra', name: 'Ezra Quinn', role: 'Experience admin', org: 'No customer access', scenario: 'Configures and simulates personalisation rules' },
]
