import postgres from "postgres";
import { env } from "../config/env";

// Postgres only creates its first database itself. WoW Forever keeps its own on the same server.
const url = new URL(env.DATABASE_URL);
const name = decodeURIComponent(url.pathname.slice(1));
url.pathname = "/postgres";
const sql = postgres(url.toString(), { max: 1 });
try {
  const [existing] = await sql`SELECT 1 FROM pg_database WHERE datname = ${name}`;
  if (!existing) {
    await sql`CREATE DATABASE ${sql(name)}`;
    console.log(`Created database ${name}`);
  }
} finally {
  await sql.end();
}
