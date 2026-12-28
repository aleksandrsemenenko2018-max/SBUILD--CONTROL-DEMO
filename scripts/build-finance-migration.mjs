// Print a reviewable SQL artifact. No connection or migration runner.
import {financeMigration} from './finance-candidate.mjs';
process.stdout.write(financeMigration());
