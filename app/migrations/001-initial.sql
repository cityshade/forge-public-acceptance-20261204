CREATE TABLE "records_supplies" ("id" TEXT PRIMARY KEY NOT NULL, "name" TEXT NOT NULL CHECK (length("name")<=2000), "quantity" REAL NOT NULL) STRICT;

