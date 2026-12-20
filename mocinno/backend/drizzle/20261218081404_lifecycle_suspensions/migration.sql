CREATE TABLE "lifecycle_exemptions" (
	"email" text PRIMARY KEY,
	"note" text,
	"added_by" text NOT NULL,
	"added_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lifecycle_suspensions" (
	"container_id" integer PRIMARY KEY,
	"vmid" integer NOT NULL,
	"node" text NOT NULL,
	"email" text NOT NULL,
	"username" text NOT NULL,
	"reason" text NOT NULL,
	"suspended_by" text NOT NULL,
	"suspended_at" timestamp DEFAULT now() NOT NULL,
	"restored_at" timestamp,
	"restored_by" text,
	"restore_reason" text
);
--> statement-breakpoint
ALTER TABLE "lifecycle_suspensions" ADD CONSTRAINT "lifecycle_suspensions_container_id_containers_id_fkey" FOREIGN KEY ("container_id") REFERENCES "containers"("id") ON DELETE CASCADE;