import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { buildConfig, defaultLoggerOptions } from 'payload'
import { ContentVariants, EngagementTemplates, JourneyTemplates, Objectives, Packages, Pathways, PersonalizationRules, QuestionSets, Users } from './collections/config'
import { redactLogArgs } from './lib/logRedact'
import { previewOnlyEmail } from './lib/emailPreview'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const secret = process.env.PAYLOAD_SECRET
if (!secret && process.env.NODE_ENV === 'production') throw new Error('PAYLOAD_SECRET is required')

// Security pass F11: Payload accepts its auth cookie from ANY Origin while `csrf` is empty, and its cookie defaults to
// non-Secure. Only the portal origin may use the cookie, and the cookie is Secure on https and SameSite=Strict.
const portalOrigin = (process.env.PORTAL_ORIGIN ?? 'http://localhost:3000').replace(/\/$/, '')

export default buildConfig({
  csrf: [portalOrigin],
  admin: { user: 'users', meta: { titleSuffix: ' · Wigmore Portal configuration' }, importMap: { baseDir: path.resolve(dirname) },
    // Self-hosted Monaco for the JSON fields, so the admin CSP stays script-src 'self' (scripts/vendor-monaco.mjs).
    components: { providers: ['/components/admin/MonacoLocal#MonacoLocal'] },
    // Payload's default avatar is a gravatar.com image, which the admin CSP (img-src 'self') blocks: use the built-in one.
    avatar: 'default' },
  collections: [Objectives, QuestionSets, JourneyTemplates, Pathways, PersonalizationRules, ContentVariants, EngagementTemplates, Packages, Users],
  secret: secret ?? 'dev-only-not-a-secret-change-me-0000000000',
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
  db: postgresAdapter({ pool: { connectionString: process.env.DATABASE_URI }, push: false }),
  graphQL: { disable: true },
  telemetry: false,
  email: previewOnlyEmail,
  logger: { options: { hooks: { logMethod: redactLogArgs } }, destination: defaultLoggerOptions },
})
