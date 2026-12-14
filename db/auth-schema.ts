import { sql } from "drizzle-orm";
import {
  check,
  pgEnum,
  pgSchema,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";

// Supabase owns this table. The local declaration is only for foreign keys.
const authUsers = pgSchema("auth").table("users", {
  id: uuid("id").primaryKey(),
});

export const profileRole = pgEnum("profile_role", [
  "admin",
  "sales",
  "product",
  "supply",
  "cx",
  "management",
]);

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id")
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    role: profileRole("role").notNull(),
    displayName: text("display_name").notNull(),
  },
  (table) => [
    check(
      "profiles_display_name_check",
      sql`${table.displayName} <> '' and ${table.displayName} = btrim(${table.displayName})`,
    ),
  ],
).enableRLS();
