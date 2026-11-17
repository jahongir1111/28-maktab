-- Divisions of a class («Asosiy», «Texnologiya»…): one group per student per division.
-- Additive: existing groups and memberships go to the «Asosiy» division; nothing is deleted.
ALTER TABLE "class_groups" ADD COLUMN "division" text DEFAULT 'Asosiy' NOT NULL;--> statement-breakpoint
ALTER TABLE "class_group_members" ADD COLUMN "division" text DEFAULT 'Asosiy' NOT NULL;--> statement-breakpoint
ALTER TABLE "class_groups" ADD CONSTRAINT "class_groups_scope_uq" UNIQUE("id","class_id","division");--> statement-breakpoint
ALTER TABLE "class_group_members" ADD CONSTRAINT "class_group_members_scope_fk" FOREIGN KEY ("group_id","class_id","division") REFERENCES "public"."class_groups"("id","class_id","division") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
DROP INDEX "class_group_members_one_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "class_group_members_one_uq" ON "class_group_members" USING btree ("class_id","division","student_id");
