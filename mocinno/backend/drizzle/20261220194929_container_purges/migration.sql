CREATE TABLE "container_purges" (
	"id" serial PRIMARY KEY,
	"container_id" integer NOT NULL,
	"vmid" integer NOT NULL,
	"node" text NOT NULL,
	"username" text NOT NULL,
	"reason" text NOT NULL,
	"purged_by" text NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp,
	"error" text
);
