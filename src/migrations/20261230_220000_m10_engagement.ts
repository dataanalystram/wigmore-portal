import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * M10 (hand-written, hand-reviewed; same naming as the generated init migration): in-app engagement and rule placement.
 * - personalization-rules: trigger `help_requested`, channel `in_app`, new optional `placement` select.
 * - engagement-templates: channel `in_app`; new fields kind, anchor, ctaLabel, ctaHref, dismissible, steps.
 * Every column exists twice: on the collection table and as version_<field> on its _v versions table (drafts).
 * ALTER TYPE … ADD VALUE is safe in a transaction on PostgreSQL 17 (the value is used only after commit, by the seed).
 * Snapshot: 20261230_220000_m10_engagement.json is the schema snapshot Payload generated after this migration (CI job
 * `migration-snapshot`, run 52853576986). The SQL Payload generated with it was these same 24 statements (order and
 * IF NOT EXISTS aside), so the next `migrate:create` diffs from M10 instead of repeating it; that job now fails on drift.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TYPE "public"."enum_personalization_rules_trigger" ADD VALUE IF NOT EXISTS 'help_requested';
  ALTER TYPE "public"."enum__personalization_rules_v_version_trigger" ADD VALUE IF NOT EXISTS 'help_requested';
  ALTER TYPE "public"."enum_personalization_rules_channel" ADD VALUE IF NOT EXISTS 'in_app' BEFORE 'internal';
  ALTER TYPE "public"."enum__personalization_rules_v_version_channel" ADD VALUE IF NOT EXISTS 'in_app' BEFORE 'internal';
  ALTER TYPE "public"."enum_engagement_templates_channel" ADD VALUE IF NOT EXISTS 'in_app' BEFORE 'internal';
  ALTER TYPE "public"."enum__engagement_templates_v_version_channel" ADD VALUE IF NOT EXISTS 'in_app' BEFORE 'internal';
  CREATE TYPE "public"."enum_personalization_rules_placement" AS ENUM('next_action', 'content', 'banner', 'tooltip', 'checklist', 'card', 'notification');
  CREATE TYPE "public"."enum__personalization_rules_v_version_placement" AS ENUM('next_action', 'content', 'banner', 'tooltip', 'checklist', 'card', 'notification');
  CREATE TYPE "public"."enum_engagement_templates_kind" AS ENUM('message', 'banner', 'tooltip', 'checklist', 'notification', 'card', 'next_best_action');
  CREATE TYPE "public"."enum__engagement_templates_v_version_kind" AS ENUM('message', 'banner', 'tooltip', 'checklist', 'notification', 'card', 'next_best_action');
  ALTER TABLE "personalization_rules" ADD COLUMN "placement" "enum_personalization_rules_placement";
  ALTER TABLE "_personalization_rules_v" ADD COLUMN "version_placement" "enum__personalization_rules_v_version_placement";
  ALTER TABLE "engagement_templates" ADD COLUMN "kind" "enum_engagement_templates_kind" DEFAULT 'message';
  ALTER TABLE "engagement_templates" ADD COLUMN "anchor" varchar;
  ALTER TABLE "engagement_templates" ADD COLUMN "cta_label" varchar;
  ALTER TABLE "engagement_templates" ADD COLUMN "cta_href" varchar;
  ALTER TABLE "engagement_templates" ADD COLUMN "dismissible" boolean DEFAULT true;
  ALTER TABLE "engagement_templates" ADD COLUMN "steps" jsonb;
  ALTER TABLE "_engagement_templates_v" ADD COLUMN "version_kind" "enum__engagement_templates_v_version_kind" DEFAULT 'message';
  ALTER TABLE "_engagement_templates_v" ADD COLUMN "version_anchor" varchar;
  ALTER TABLE "_engagement_templates_v" ADD COLUMN "version_cta_label" varchar;
  ALTER TABLE "_engagement_templates_v" ADD COLUMN "version_cta_href" varchar;
  ALTER TABLE "_engagement_templates_v" ADD COLUMN "version_dismissible" boolean DEFAULT true;
  ALTER TABLE "_engagement_templates_v" ADD COLUMN "version_steps" jsonb;`)
}

/** Enum values cannot be removed in PostgreSQL; down drops the new columns and types and leaves the added values. */
export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "personalization_rules" DROP COLUMN "placement";
  ALTER TABLE "_personalization_rules_v" DROP COLUMN "version_placement";
  ALTER TABLE "engagement_templates" DROP COLUMN "kind", DROP COLUMN "anchor", DROP COLUMN "cta_label", DROP COLUMN "cta_href", DROP COLUMN "dismissible", DROP COLUMN "steps";
  ALTER TABLE "_engagement_templates_v" DROP COLUMN "version_kind", DROP COLUMN "version_anchor", DROP COLUMN "version_cta_label", DROP COLUMN "version_cta_href", DROP COLUMN "version_dismissible", DROP COLUMN "version_steps";
  DROP TYPE "public"."enum_personalization_rules_placement";
  DROP TYPE "public"."enum__personalization_rules_v_version_placement";
  DROP TYPE "public"."enum_engagement_templates_kind";
  DROP TYPE "public"."enum__engagement_templates_v_version_kind";`)
}
