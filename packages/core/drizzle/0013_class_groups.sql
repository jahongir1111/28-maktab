CREATE TABLE "class_group_members" (
	"group_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"added_by" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_group_members_group_id_student_id_pk" PRIMARY KEY("group_id","student_id")
);
--> statement-breakpoint
CREATE TABLE "class_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"class_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" smallint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "schedule_slot_uq";--> statement-breakpoint
DROP INDEX "ta_uq";--> statement-breakpoint
ALTER TABLE "schedule_entries" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "teaching_assignments" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "class_group_members" ADD CONSTRAINT "class_group_members_group_id_class_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."class_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_group_members" ADD CONSTRAINT "class_group_members_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_group_members" ADD CONSTRAINT "class_group_members_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_group_members" ADD CONSTRAINT "class_group_members_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_groups" ADD CONSTRAINT "class_groups_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "class_group_members_one_uq" ON "class_group_members" USING btree ("class_id","student_id");--> statement-breakpoint
CREATE INDEX "class_group_members_student_idx" ON "class_group_members" USING btree ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "class_groups_name_uq" ON "class_groups" USING btree ("class_id",lower("name"));--> statement-breakpoint
CREATE INDEX "class_groups_class_idx" ON "class_groups" USING btree ("class_id");--> statement-breakpoint
ALTER TABLE "schedule_entries" ADD CONSTRAINT "schedule_entries_group_id_class_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."class_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_group_id_class_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."class_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "schedule_group_slot_uq" ON "schedule_entries" USING btree ("class_id","weekday","lesson_number","group_id") WHERE "schedule_entries"."group_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "ta_group_uq" ON "teaching_assignments" USING btree ("teacher_id","class_id","subject_id","group_id") WHERE "teaching_assignments"."group_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "schedule_slot_uq" ON "schedule_entries" USING btree ("class_id","weekday","lesson_number") WHERE "schedule_entries"."group_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "ta_uq" ON "teaching_assignments" USING btree ("teacher_id","class_id","subject_id") WHERE "teaching_assignments"."group_id" is null;