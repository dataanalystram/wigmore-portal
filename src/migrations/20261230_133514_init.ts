import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_objectives_products" AS ENUM('skilljar', 'gainsight-cs', 'staircase');
  CREATE TYPE "public"."enum_objectives_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__objectives_v_version_products" AS ENUM('skilljar', 'gainsight-cs', 'staircase');
  CREATE TYPE "public"."enum__objectives_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_question_sets_questions_type" AS ENUM('single', 'multi', 'text', 'number', 'date');
  CREATE TYPE "public"."enum_question_sets_questions_sensitivity" AS ENUM('public', 'internal', 'confidential');
  CREATE TYPE "public"."enum_question_sets_questions_summary_group" AS ENUM('objective', 'requirements', 'systems', 'constraints', 'success', 'timeline', 'context');
  CREATE TYPE "public"."enum_question_sets_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__question_sets_v_version_questions_type" AS ENUM('single', 'multi', 'text', 'number', 'date');
  CREATE TYPE "public"."enum__question_sets_v_version_questions_sensitivity" AS ENUM('public', 'internal', 'confidential');
  CREATE TYPE "public"."enum__question_sets_v_version_questions_summary_group" AS ENUM('objective', 'requirements', 'systems', 'constraints', 'success', 'timeline', 'context');
  CREATE TYPE "public"."enum__question_sets_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_pathways_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__pathways_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_personalization_rules_lifecycle" AS ENUM('active', 'disabled');
  CREATE TYPE "public"."enum_personalization_rules_trigger" AS ENUM('portal_visit', 'objective_selected', 'answer_saved', 'assessment_incomplete', 'discovery_completed', 'proposal_submitted', 'proposal_approved', 'milestone_delayed', 'outcome_recorded');
  CREATE TYPE "public"."enum_personalization_rules_channel" AS ENUM('portal', 'internal', 'email');
  CREATE TYPE "public"."enum_personalization_rules_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__personalization_rules_v_version_lifecycle" AS ENUM('active', 'disabled');
  CREATE TYPE "public"."enum__personalization_rules_v_version_trigger" AS ENUM('portal_visit', 'objective_selected', 'answer_saved', 'assessment_incomplete', 'discovery_completed', 'proposal_submitted', 'proposal_approved', 'milestone_delayed', 'outcome_recorded');
  CREATE TYPE "public"."enum__personalization_rules_v_version_channel" AS ENUM('portal', 'internal', 'email');
  CREATE TYPE "public"."enum__personalization_rules_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_content_variants_kind" AS ENUM('guide', 'catalogue', 'resource', 'case-study', 'prompt');
  CREATE TYPE "public"."enum_content_variants_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__content_variants_v_version_kind" AS ENUM('guide', 'catalogue', 'resource', 'case-study', 'prompt');
  CREATE TYPE "public"."enum__content_variants_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_engagement_templates_channel" AS ENUM('portal', 'internal', 'email');
  CREATE TYPE "public"."enum_engagement_templates_purpose" AS ENUM('transactional', 'service', 'marketing');
  CREATE TYPE "public"."enum_engagement_templates_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__engagement_templates_v_version_channel" AS ENUM('portal', 'internal', 'email');
  CREATE TYPE "public"."enum__engagement_templates_v_version_purpose" AS ENUM('transactional', 'service', 'marketing');
  CREATE TYPE "public"."enum__engagement_templates_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_packages_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__packages_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_users_roles" AS ENUM('experience_admin', 'editor');
  CREATE TABLE "objectives_products" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_objectives_products",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "objectives" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"title" varchar,
  	"summary" varchar,
  	"question_set_key" varchar,
  	"journey_template_key" varchar,
  	"sort" numeric DEFAULT 0,
  	"ontology_ref" varchar,
  	"owner" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_objectives_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "objectives_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "_objectives_v_version_products" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum__objectives_v_version_products",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "_objectives_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_key" varchar,
  	"version_title" varchar,
  	"version_summary" varchar,
  	"version_question_set_key" varchar,
  	"version_journey_template_key" varchar,
  	"version_sort" numeric DEFAULT 0,
  	"version_ontology_ref" varchar,
  	"version_owner" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__objectives_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "_objectives_v_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "question_sets_questions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"qid" varchar,
  	"prompt" varchar,
  	"reason" varchar,
  	"type" "enum_question_sets_questions_type",
  	"options" jsonb,
  	"required" boolean DEFAULT true,
  	"allow_unknown" boolean DEFAULT true,
  	"allow_n_a" boolean DEFAULT false,
  	"visible_when" jsonb,
  	"validation" jsonb,
  	"sensitivity" "enum_question_sets_questions_sensitivity" DEFAULT 'internal',
  	"retention" varchar DEFAULT 'until-journey-closed',
  	"ontology_field" varchar,
  	"decision" varchar,
  	"summary_group" "enum_question_sets_questions_summary_group",
  	"assumption_if_unknown" varchar
  );
  
  CREATE TABLE "question_sets" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"version" numeric,
  	"title" varchar,
  	"owner" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_question_sets_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_question_sets_v_version_questions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"qid" varchar,
  	"prompt" varchar,
  	"reason" varchar,
  	"type" "enum__question_sets_v_version_questions_type",
  	"options" jsonb,
  	"required" boolean DEFAULT true,
  	"allow_unknown" boolean DEFAULT true,
  	"allow_n_a" boolean DEFAULT false,
  	"visible_when" jsonb,
  	"validation" jsonb,
  	"sensitivity" "enum__question_sets_v_version_questions_sensitivity" DEFAULT 'internal',
  	"retention" varchar DEFAULT 'until-journey-closed',
  	"ontology_field" varchar,
  	"decision" varchar,
  	"summary_group" "enum__question_sets_v_version_questions_summary_group",
  	"assumption_if_unknown" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_question_sets_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_key" varchar,
  	"version_version" numeric,
  	"version_title" varchar,
  	"version_owner" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__question_sets_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "pathways" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"title" varchar,
  	"why" varchar,
  	"conditions" jsonb,
  	"priority" numeric DEFAULT 0,
  	"prerequisites" jsonb,
  	"dependencies" jsonb,
  	"risks" jsonb,
  	"benefits" jsonb,
  	"next_steps" jsonb,
  	"roadmap" jsonb,
  	"package_key" varchar,
  	"ontology_ref" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_pathways_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "pathways_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "_pathways_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_key" varchar,
  	"version_title" varchar,
  	"version_why" varchar,
  	"version_conditions" jsonb,
  	"version_priority" numeric DEFAULT 0,
  	"version_prerequisites" jsonb,
  	"version_dependencies" jsonb,
  	"version_risks" jsonb,
  	"version_benefits" jsonb,
  	"version_next_steps" jsonb,
  	"version_roadmap" jsonb,
  	"version_package_key" varchar,
  	"version_ontology_ref" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__pathways_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "_pathways_v_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "personalization_rules" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"rule_id" varchar,
  	"name" varchar,
  	"description" varchar,
  	"rule_version" numeric DEFAULT 0,
  	"lifecycle" "enum_personalization_rules_lifecycle" DEFAULT 'active',
  	"trigger" "enum_personalization_rules_trigger",
  	"conditions" jsonb,
  	"priority" numeric DEFAULT 0,
  	"eligibility" jsonb,
  	"action" jsonb,
  	"channel" "enum_personalization_rules_channel" DEFAULT 'portal',
  	"fallback" jsonb,
  	"frequency" jsonb,
  	"effective_from" timestamp(3) with time zone,
  	"effective_to" timestamp(3) with time zone,
  	"rolled_back_from" numeric,
  	"owner" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_personalization_rules_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_personalization_rules_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_rule_id" varchar,
  	"version_name" varchar,
  	"version_description" varchar,
  	"version_rule_version" numeric DEFAULT 0,
  	"version_lifecycle" "enum__personalization_rules_v_version_lifecycle" DEFAULT 'active',
  	"version_trigger" "enum__personalization_rules_v_version_trigger",
  	"version_conditions" jsonb,
  	"version_priority" numeric DEFAULT 0,
  	"version_eligibility" jsonb,
  	"version_action" jsonb,
  	"version_channel" "enum__personalization_rules_v_version_channel" DEFAULT 'portal',
  	"version_fallback" jsonb,
  	"version_frequency" jsonb,
  	"version_effective_from" timestamp(3) with time zone,
  	"version_effective_to" timestamp(3) with time zone,
  	"version_rolled_back_from" numeric,
  	"version_owner" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__personalization_rules_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "content_variants" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"title" varchar,
  	"body" varchar,
  	"audience" varchar,
  	"kind" "enum_content_variants_kind" DEFAULT 'guide',
  	"href" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_content_variants_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_content_variants_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_key" varchar,
  	"version_title" varchar,
  	"version_body" varchar,
  	"version_audience" varchar,
  	"version_kind" "enum__content_variants_v_version_kind" DEFAULT 'guide',
  	"version_href" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__content_variants_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "engagement_templates" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"channel" "enum_engagement_templates_channel",
  	"purpose" "enum_engagement_templates_purpose",
  	"subject" varchar,
  	"body" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_engagement_templates_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_engagement_templates_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_key" varchar,
  	"version_channel" "enum__engagement_templates_v_version_channel",
  	"version_purpose" "enum__engagement_templates_v_version_purpose",
  	"version_subject" varchar,
  	"version_body" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__engagement_templates_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "packages_lines" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"activity" varchar,
  	"days" numeric,
  	"day_rate_eur" numeric
  );
  
  CREATE TABLE "packages" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"name" varchar,
  	"fictional" boolean DEFAULT true,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_packages_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_packages_v_version_lines" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"activity" varchar,
  	"days" numeric,
  	"day_rate_eur" numeric,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_packages_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_key" varchar,
  	"version_name" varchar,
  	"version_fictional" boolean DEFAULT true,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__packages_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "users_roles" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_users_roles",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "users_sessions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"created_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone NOT NULL
  );
  
  CREATE TABLE "users" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"email" varchar NOT NULL,
  	"reset_password_token" varchar,
  	"reset_password_expiration" timestamp(3) with time zone,
  	"salt" varchar,
  	"hash" varchar,
  	"reset_password_requested_at" timestamp(3) with time zone,
  	"login_attempts" numeric DEFAULT 0,
  	"lock_until" timestamp(3) with time zone
  );
  
  CREATE TABLE "payload_kv" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"data" jsonb NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"global_slug" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"objectives_id" integer,
  	"question_sets_id" integer,
  	"pathways_id" integer,
  	"personalization_rules_id" integer,
  	"content_variants_id" integer,
  	"engagement_templates_id" integer,
  	"packages_id" integer,
  	"users_id" integer
  );
  
  CREATE TABLE "payload_preferences" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"value" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_preferences_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "payload_migrations" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"batch" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "objectives_products" ADD CONSTRAINT "objectives_products_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."objectives"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "objectives_texts" ADD CONSTRAINT "objectives_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."objectives"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_objectives_v_version_products" ADD CONSTRAINT "_objectives_v_version_products_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_objectives_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_objectives_v" ADD CONSTRAINT "_objectives_v_parent_id_objectives_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."objectives"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_objectives_v_texts" ADD CONSTRAINT "_objectives_v_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_objectives_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "question_sets_questions" ADD CONSTRAINT "question_sets_questions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."question_sets"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_question_sets_v_version_questions" ADD CONSTRAINT "_question_sets_v_version_questions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_question_sets_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_question_sets_v" ADD CONSTRAINT "_question_sets_v_parent_id_question_sets_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."question_sets"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "pathways_texts" ADD CONSTRAINT "pathways_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."pathways"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pathways_v" ADD CONSTRAINT "_pathways_v_parent_id_pathways_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."pathways"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_pathways_v_texts" ADD CONSTRAINT "_pathways_v_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_pathways_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_personalization_rules_v" ADD CONSTRAINT "_personalization_rules_v_parent_id_personalization_rules_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."personalization_rules"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_content_variants_v" ADD CONSTRAINT "_content_variants_v_parent_id_content_variants_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."content_variants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_engagement_templates_v" ADD CONSTRAINT "_engagement_templates_v_parent_id_engagement_templates_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."engagement_templates"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "packages_lines" ADD CONSTRAINT "packages_lines_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."packages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_packages_v_version_lines" ADD CONSTRAINT "_packages_v_version_lines_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_packages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_packages_v" ADD CONSTRAINT "_packages_v_parent_id_packages_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."packages"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "users_roles" ADD CONSTRAINT "users_roles_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "users_sessions" ADD CONSTRAINT "users_sessions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_locked_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_objectives_fk" FOREIGN KEY ("objectives_id") REFERENCES "public"."objectives"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_question_sets_fk" FOREIGN KEY ("question_sets_id") REFERENCES "public"."question_sets"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_pathways_fk" FOREIGN KEY ("pathways_id") REFERENCES "public"."pathways"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_personalization_rules_fk" FOREIGN KEY ("personalization_rules_id") REFERENCES "public"."personalization_rules"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_content_variants_fk" FOREIGN KEY ("content_variants_id") REFERENCES "public"."content_variants"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_engagement_templates_fk" FOREIGN KEY ("engagement_templates_id") REFERENCES "public"."engagement_templates"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_packages_fk" FOREIGN KEY ("packages_id") REFERENCES "public"."packages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_preferences"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "objectives_products_order_idx" ON "objectives_products" USING btree ("order");
  CREATE INDEX "objectives_products_parent_idx" ON "objectives_products" USING btree ("parent_id");
  CREATE UNIQUE INDEX "objectives_key_idx" ON "objectives" USING btree ("key");
  CREATE INDEX "objectives_updated_at_idx" ON "objectives" USING btree ("updated_at");
  CREATE INDEX "objectives_created_at_idx" ON "objectives" USING btree ("created_at");
  CREATE INDEX "objectives__status_idx" ON "objectives" USING btree ("_status");
  CREATE INDEX "objectives_texts_order_parent" ON "objectives_texts" USING btree ("order","parent_id");
  CREATE INDEX "_objectives_v_version_products_order_idx" ON "_objectives_v_version_products" USING btree ("order");
  CREATE INDEX "_objectives_v_version_products_parent_idx" ON "_objectives_v_version_products" USING btree ("parent_id");
  CREATE INDEX "_objectives_v_parent_idx" ON "_objectives_v" USING btree ("parent_id");
  CREATE INDEX "_objectives_v_version_version_key_idx" ON "_objectives_v" USING btree ("version_key");
  CREATE INDEX "_objectives_v_version_version_updated_at_idx" ON "_objectives_v" USING btree ("version_updated_at");
  CREATE INDEX "_objectives_v_version_version_created_at_idx" ON "_objectives_v" USING btree ("version_created_at");
  CREATE INDEX "_objectives_v_version_version__status_idx" ON "_objectives_v" USING btree ("version__status");
  CREATE INDEX "_objectives_v_created_at_idx" ON "_objectives_v" USING btree ("created_at");
  CREATE INDEX "_objectives_v_updated_at_idx" ON "_objectives_v" USING btree ("updated_at");
  CREATE INDEX "_objectives_v_latest_idx" ON "_objectives_v" USING btree ("latest");
  CREATE INDEX "_objectives_v_texts_order_parent" ON "_objectives_v_texts" USING btree ("order","parent_id");
  CREATE INDEX "question_sets_questions_order_idx" ON "question_sets_questions" USING btree ("_order");
  CREATE INDEX "question_sets_questions_parent_id_idx" ON "question_sets_questions" USING btree ("_parent_id");
  CREATE INDEX "question_sets_key_idx" ON "question_sets" USING btree ("key");
  CREATE INDEX "question_sets_updated_at_idx" ON "question_sets" USING btree ("updated_at");
  CREATE INDEX "question_sets_created_at_idx" ON "question_sets" USING btree ("created_at");
  CREATE INDEX "question_sets__status_idx" ON "question_sets" USING btree ("_status");
  CREATE INDEX "_question_sets_v_version_questions_order_idx" ON "_question_sets_v_version_questions" USING btree ("_order");
  CREATE INDEX "_question_sets_v_version_questions_parent_id_idx" ON "_question_sets_v_version_questions" USING btree ("_parent_id");
  CREATE INDEX "_question_sets_v_parent_idx" ON "_question_sets_v" USING btree ("parent_id");
  CREATE INDEX "_question_sets_v_version_version_key_idx" ON "_question_sets_v" USING btree ("version_key");
  CREATE INDEX "_question_sets_v_version_version_updated_at_idx" ON "_question_sets_v" USING btree ("version_updated_at");
  CREATE INDEX "_question_sets_v_version_version_created_at_idx" ON "_question_sets_v" USING btree ("version_created_at");
  CREATE INDEX "_question_sets_v_version_version__status_idx" ON "_question_sets_v" USING btree ("version__status");
  CREATE INDEX "_question_sets_v_created_at_idx" ON "_question_sets_v" USING btree ("created_at");
  CREATE INDEX "_question_sets_v_updated_at_idx" ON "_question_sets_v" USING btree ("updated_at");
  CREATE INDEX "_question_sets_v_latest_idx" ON "_question_sets_v" USING btree ("latest");
  CREATE UNIQUE INDEX "pathways_key_idx" ON "pathways" USING btree ("key");
  CREATE INDEX "pathways_updated_at_idx" ON "pathways" USING btree ("updated_at");
  CREATE INDEX "pathways_created_at_idx" ON "pathways" USING btree ("created_at");
  CREATE INDEX "pathways__status_idx" ON "pathways" USING btree ("_status");
  CREATE INDEX "pathways_texts_order_parent" ON "pathways_texts" USING btree ("order","parent_id");
  CREATE INDEX "_pathways_v_parent_idx" ON "_pathways_v" USING btree ("parent_id");
  CREATE INDEX "_pathways_v_version_version_key_idx" ON "_pathways_v" USING btree ("version_key");
  CREATE INDEX "_pathways_v_version_version_updated_at_idx" ON "_pathways_v" USING btree ("version_updated_at");
  CREATE INDEX "_pathways_v_version_version_created_at_idx" ON "_pathways_v" USING btree ("version_created_at");
  CREATE INDEX "_pathways_v_version_version__status_idx" ON "_pathways_v" USING btree ("version__status");
  CREATE INDEX "_pathways_v_created_at_idx" ON "_pathways_v" USING btree ("created_at");
  CREATE INDEX "_pathways_v_updated_at_idx" ON "_pathways_v" USING btree ("updated_at");
  CREATE INDEX "_pathways_v_latest_idx" ON "_pathways_v" USING btree ("latest");
  CREATE INDEX "_pathways_v_texts_order_parent" ON "_pathways_v_texts" USING btree ("order","parent_id");
  CREATE UNIQUE INDEX "personalization_rules_rule_id_idx" ON "personalization_rules" USING btree ("rule_id");
  CREATE INDEX "personalization_rules_updated_at_idx" ON "personalization_rules" USING btree ("updated_at");
  CREATE INDEX "personalization_rules_created_at_idx" ON "personalization_rules" USING btree ("created_at");
  CREATE INDEX "personalization_rules__status_idx" ON "personalization_rules" USING btree ("_status");
  CREATE INDEX "_personalization_rules_v_parent_idx" ON "_personalization_rules_v" USING btree ("parent_id");
  CREATE INDEX "_personalization_rules_v_version_version_rule_id_idx" ON "_personalization_rules_v" USING btree ("version_rule_id");
  CREATE INDEX "_personalization_rules_v_version_version_updated_at_idx" ON "_personalization_rules_v" USING btree ("version_updated_at");
  CREATE INDEX "_personalization_rules_v_version_version_created_at_idx" ON "_personalization_rules_v" USING btree ("version_created_at");
  CREATE INDEX "_personalization_rules_v_version_version__status_idx" ON "_personalization_rules_v" USING btree ("version__status");
  CREATE INDEX "_personalization_rules_v_created_at_idx" ON "_personalization_rules_v" USING btree ("created_at");
  CREATE INDEX "_personalization_rules_v_updated_at_idx" ON "_personalization_rules_v" USING btree ("updated_at");
  CREATE INDEX "_personalization_rules_v_latest_idx" ON "_personalization_rules_v" USING btree ("latest");
  CREATE UNIQUE INDEX "content_variants_key_idx" ON "content_variants" USING btree ("key");
  CREATE INDEX "content_variants_updated_at_idx" ON "content_variants" USING btree ("updated_at");
  CREATE INDEX "content_variants_created_at_idx" ON "content_variants" USING btree ("created_at");
  CREATE INDEX "content_variants__status_idx" ON "content_variants" USING btree ("_status");
  CREATE INDEX "_content_variants_v_parent_idx" ON "_content_variants_v" USING btree ("parent_id");
  CREATE INDEX "_content_variants_v_version_version_key_idx" ON "_content_variants_v" USING btree ("version_key");
  CREATE INDEX "_content_variants_v_version_version_updated_at_idx" ON "_content_variants_v" USING btree ("version_updated_at");
  CREATE INDEX "_content_variants_v_version_version_created_at_idx" ON "_content_variants_v" USING btree ("version_created_at");
  CREATE INDEX "_content_variants_v_version_version__status_idx" ON "_content_variants_v" USING btree ("version__status");
  CREATE INDEX "_content_variants_v_created_at_idx" ON "_content_variants_v" USING btree ("created_at");
  CREATE INDEX "_content_variants_v_updated_at_idx" ON "_content_variants_v" USING btree ("updated_at");
  CREATE INDEX "_content_variants_v_latest_idx" ON "_content_variants_v" USING btree ("latest");
  CREATE UNIQUE INDEX "engagement_templates_key_idx" ON "engagement_templates" USING btree ("key");
  CREATE INDEX "engagement_templates_updated_at_idx" ON "engagement_templates" USING btree ("updated_at");
  CREATE INDEX "engagement_templates_created_at_idx" ON "engagement_templates" USING btree ("created_at");
  CREATE INDEX "engagement_templates__status_idx" ON "engagement_templates" USING btree ("_status");
  CREATE INDEX "_engagement_templates_v_parent_idx" ON "_engagement_templates_v" USING btree ("parent_id");
  CREATE INDEX "_engagement_templates_v_version_version_key_idx" ON "_engagement_templates_v" USING btree ("version_key");
  CREATE INDEX "_engagement_templates_v_version_version_updated_at_idx" ON "_engagement_templates_v" USING btree ("version_updated_at");
  CREATE INDEX "_engagement_templates_v_version_version_created_at_idx" ON "_engagement_templates_v" USING btree ("version_created_at");
  CREATE INDEX "_engagement_templates_v_version_version__status_idx" ON "_engagement_templates_v" USING btree ("version__status");
  CREATE INDEX "_engagement_templates_v_created_at_idx" ON "_engagement_templates_v" USING btree ("created_at");
  CREATE INDEX "_engagement_templates_v_updated_at_idx" ON "_engagement_templates_v" USING btree ("updated_at");
  CREATE INDEX "_engagement_templates_v_latest_idx" ON "_engagement_templates_v" USING btree ("latest");
  CREATE INDEX "packages_lines_order_idx" ON "packages_lines" USING btree ("_order");
  CREATE INDEX "packages_lines_parent_id_idx" ON "packages_lines" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "packages_key_idx" ON "packages" USING btree ("key");
  CREATE INDEX "packages_updated_at_idx" ON "packages" USING btree ("updated_at");
  CREATE INDEX "packages_created_at_idx" ON "packages" USING btree ("created_at");
  CREATE INDEX "packages__status_idx" ON "packages" USING btree ("_status");
  CREATE INDEX "_packages_v_version_lines_order_idx" ON "_packages_v_version_lines" USING btree ("_order");
  CREATE INDEX "_packages_v_version_lines_parent_id_idx" ON "_packages_v_version_lines" USING btree ("_parent_id");
  CREATE INDEX "_packages_v_parent_idx" ON "_packages_v" USING btree ("parent_id");
  CREATE INDEX "_packages_v_version_version_key_idx" ON "_packages_v" USING btree ("version_key");
  CREATE INDEX "_packages_v_version_version_updated_at_idx" ON "_packages_v" USING btree ("version_updated_at");
  CREATE INDEX "_packages_v_version_version_created_at_idx" ON "_packages_v" USING btree ("version_created_at");
  CREATE INDEX "_packages_v_version_version__status_idx" ON "_packages_v" USING btree ("version__status");
  CREATE INDEX "_packages_v_created_at_idx" ON "_packages_v" USING btree ("created_at");
  CREATE INDEX "_packages_v_updated_at_idx" ON "_packages_v" USING btree ("updated_at");
  CREATE INDEX "_packages_v_latest_idx" ON "_packages_v" USING btree ("latest");
  CREATE INDEX "users_roles_order_idx" ON "users_roles" USING btree ("order");
  CREATE INDEX "users_roles_parent_idx" ON "users_roles" USING btree ("parent_id");
  CREATE INDEX "users_sessions_order_idx" ON "users_sessions" USING btree ("_order");
  CREATE INDEX "users_sessions_parent_id_idx" ON "users_sessions" USING btree ("_parent_id");
  CREATE INDEX "users_updated_at_idx" ON "users" USING btree ("updated_at");
  CREATE INDEX "users_created_at_idx" ON "users" USING btree ("created_at");
  CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");
  CREATE UNIQUE INDEX "payload_kv_key_idx" ON "payload_kv" USING btree ("key");
  CREATE INDEX "payload_locked_documents_global_slug_idx" ON "payload_locked_documents" USING btree ("global_slug");
  CREATE INDEX "payload_locked_documents_updated_at_idx" ON "payload_locked_documents" USING btree ("updated_at");
  CREATE INDEX "payload_locked_documents_created_at_idx" ON "payload_locked_documents" USING btree ("created_at");
  CREATE INDEX "payload_locked_documents_rels_order_idx" ON "payload_locked_documents_rels" USING btree ("order");
  CREATE INDEX "payload_locked_documents_rels_parent_idx" ON "payload_locked_documents_rels" USING btree ("parent_id");
  CREATE INDEX "payload_locked_documents_rels_path_idx" ON "payload_locked_documents_rels" USING btree ("path");
  CREATE INDEX "payload_locked_documents_rels_objectives_id_idx" ON "payload_locked_documents_rels" USING btree ("objectives_id");
  CREATE INDEX "payload_locked_documents_rels_question_sets_id_idx" ON "payload_locked_documents_rels" USING btree ("question_sets_id");
  CREATE INDEX "payload_locked_documents_rels_pathways_id_idx" ON "payload_locked_documents_rels" USING btree ("pathways_id");
  CREATE INDEX "payload_locked_documents_rels_personalization_rules_id_idx" ON "payload_locked_documents_rels" USING btree ("personalization_rules_id");
  CREATE INDEX "payload_locked_documents_rels_content_variants_id_idx" ON "payload_locked_documents_rels" USING btree ("content_variants_id");
  CREATE INDEX "payload_locked_documents_rels_engagement_templates_id_idx" ON "payload_locked_documents_rels" USING btree ("engagement_templates_id");
  CREATE INDEX "payload_locked_documents_rels_packages_id_idx" ON "payload_locked_documents_rels" USING btree ("packages_id");
  CREATE INDEX "payload_locked_documents_rels_users_id_idx" ON "payload_locked_documents_rels" USING btree ("users_id");
  CREATE INDEX "payload_preferences_key_idx" ON "payload_preferences" USING btree ("key");
  CREATE INDEX "payload_preferences_updated_at_idx" ON "payload_preferences" USING btree ("updated_at");
  CREATE INDEX "payload_preferences_created_at_idx" ON "payload_preferences" USING btree ("created_at");
  CREATE INDEX "payload_preferences_rels_order_idx" ON "payload_preferences_rels" USING btree ("order");
  CREATE INDEX "payload_preferences_rels_parent_idx" ON "payload_preferences_rels" USING btree ("parent_id");
  CREATE INDEX "payload_preferences_rels_path_idx" ON "payload_preferences_rels" USING btree ("path");
  CREATE INDEX "payload_preferences_rels_users_id_idx" ON "payload_preferences_rels" USING btree ("users_id");
  CREATE INDEX "payload_migrations_updated_at_idx" ON "payload_migrations" USING btree ("updated_at");
  CREATE INDEX "payload_migrations_created_at_idx" ON "payload_migrations" USING btree ("created_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "objectives_products" CASCADE;
  DROP TABLE "objectives" CASCADE;
  DROP TABLE "objectives_texts" CASCADE;
  DROP TABLE "_objectives_v_version_products" CASCADE;
  DROP TABLE "_objectives_v" CASCADE;
  DROP TABLE "_objectives_v_texts" CASCADE;
  DROP TABLE "question_sets_questions" CASCADE;
  DROP TABLE "question_sets" CASCADE;
  DROP TABLE "_question_sets_v_version_questions" CASCADE;
  DROP TABLE "_question_sets_v" CASCADE;
  DROP TABLE "pathways" CASCADE;
  DROP TABLE "pathways_texts" CASCADE;
  DROP TABLE "_pathways_v" CASCADE;
  DROP TABLE "_pathways_v_texts" CASCADE;
  DROP TABLE "personalization_rules" CASCADE;
  DROP TABLE "_personalization_rules_v" CASCADE;
  DROP TABLE "content_variants" CASCADE;
  DROP TABLE "_content_variants_v" CASCADE;
  DROP TABLE "engagement_templates" CASCADE;
  DROP TABLE "_engagement_templates_v" CASCADE;
  DROP TABLE "packages_lines" CASCADE;
  DROP TABLE "packages" CASCADE;
  DROP TABLE "_packages_v_version_lines" CASCADE;
  DROP TABLE "_packages_v" CASCADE;
  DROP TABLE "users_roles" CASCADE;
  DROP TABLE "users_sessions" CASCADE;
  DROP TABLE "users" CASCADE;
  DROP TABLE "payload_kv" CASCADE;
  DROP TABLE "payload_locked_documents" CASCADE;
  DROP TABLE "payload_locked_documents_rels" CASCADE;
  DROP TABLE "payload_preferences" CASCADE;
  DROP TABLE "payload_preferences_rels" CASCADE;
  DROP TABLE "payload_migrations" CASCADE;
  DROP TYPE "public"."enum_objectives_products";
  DROP TYPE "public"."enum_objectives_status";
  DROP TYPE "public"."enum__objectives_v_version_products";
  DROP TYPE "public"."enum__objectives_v_version_status";
  DROP TYPE "public"."enum_question_sets_questions_type";
  DROP TYPE "public"."enum_question_sets_questions_sensitivity";
  DROP TYPE "public"."enum_question_sets_questions_summary_group";
  DROP TYPE "public"."enum_question_sets_status";
  DROP TYPE "public"."enum__question_sets_v_version_questions_type";
  DROP TYPE "public"."enum__question_sets_v_version_questions_sensitivity";
  DROP TYPE "public"."enum__question_sets_v_version_questions_summary_group";
  DROP TYPE "public"."enum__question_sets_v_version_status";
  DROP TYPE "public"."enum_pathways_status";
  DROP TYPE "public"."enum__pathways_v_version_status";
  DROP TYPE "public"."enum_personalization_rules_lifecycle";
  DROP TYPE "public"."enum_personalization_rules_trigger";
  DROP TYPE "public"."enum_personalization_rules_channel";
  DROP TYPE "public"."enum_personalization_rules_status";
  DROP TYPE "public"."enum__personalization_rules_v_version_lifecycle";
  DROP TYPE "public"."enum__personalization_rules_v_version_trigger";
  DROP TYPE "public"."enum__personalization_rules_v_version_channel";
  DROP TYPE "public"."enum__personalization_rules_v_version_status";
  DROP TYPE "public"."enum_content_variants_kind";
  DROP TYPE "public"."enum_content_variants_status";
  DROP TYPE "public"."enum__content_variants_v_version_kind";
  DROP TYPE "public"."enum__content_variants_v_version_status";
  DROP TYPE "public"."enum_engagement_templates_channel";
  DROP TYPE "public"."enum_engagement_templates_purpose";
  DROP TYPE "public"."enum_engagement_templates_status";
  DROP TYPE "public"."enum__engagement_templates_v_version_channel";
  DROP TYPE "public"."enum__engagement_templates_v_version_purpose";
  DROP TYPE "public"."enum__engagement_templates_v_version_status";
  DROP TYPE "public"."enum_packages_status";
  DROP TYPE "public"."enum__packages_v_version_status";
  DROP TYPE "public"."enum_users_roles";`)
}
