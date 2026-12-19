import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261219074011_session_permission",
  statements: [
    `
        CREATE TABLE \`session_permission\` (
          \`session_id\` text NOT NULL,
          \`action\` text NOT NULL,
          \`resource\` text NOT NULL,
          CONSTRAINT \`session_permission_pk\` PRIMARY KEY(\`session_id\`, \`action\`, \`resource\`),
          CONSTRAINT \`fk_session_permission_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `,
  ],
}

export default migration
