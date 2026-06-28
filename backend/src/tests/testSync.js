import sequelize from '../config/database.js';
import { Candidate, Job, ScreeningResult } from '../models/index.js';
import { runSync } from '../services/syncWorker.js';

async function main() {
  console.log('Preparing database...');
  await sequelize.authenticate();
  await sequelize.sync();

  console.log('Running mock ApplicantStack/OpenAI sync...');
  const result = await runSync();

  const [jobCount, candidateCount, screeningCount] = await Promise.all([
    Job.count(),
    Candidate.count(),
    ScreeningResult.count(),
  ]);

  console.log('Sync result:', result);
  console.log('Database counts:', {
    jobs: jobCount,
    candidates: candidateCount,
    screeningResults: screeningCount,
  });

  if (!result.success || result.screenedCandidates === 0 || jobCount === 0 || candidateCount === 0 || screeningCount === 0) {
    throw new Error('Mock sync did not populate the expected records.');
  }

  console.log('Mock sync verification passed.');
}

main()
  .catch((error) => {
    console.error('Mock sync verification failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
