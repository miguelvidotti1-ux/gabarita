import path from "path";
import { simulateLegacyMigration } from "../migrationSimulator";

function main() {
  const args = process.argv.slice(2);
  const executeRequested = args.includes("--execute");
  const createBackupSnapshot = args.includes("--backup");

  if (executeRequested) {
    console.error(
      "[MIGRAÇÃO BLOQUEADA] A execução automática em produção exige conta de serviço Firebase Admin SDK autorizada e aprovação explícita. Use --dry-run (padrão)."
    );
    process.exitCode = 1;
    return;
  }

  const report = simulateLegacyMigration({
    dataDir: path.join(process.cwd(), "data"),
    createBackupSnapshot,
  });

  console.log(JSON.stringify(report, null, 2));
}

main();
