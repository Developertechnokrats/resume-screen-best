import cron from 'node-cron';
import { Op } from 'sequelize';
import { Job, Candidate, ScreeningResult } from '../models/index.js';
import { fetchJobs, fetchCandidates, fetchCandidateDetails, fetchJobDetails, downloadFile } from './applicantStackService.js';
import { parseResume } from './documentParser.js';
import { screenResume } from './openaiService.js';

let isSyncing = false;
let syncLogs = [];

const logSync = (message) => {
  const timestamp = new Date().toISOString();
  const logStr = `[${timestamp}] ${message}`;
  console.log(logStr);
  syncLogs.push(logStr);
  // Cap logs to last 500 lines
  if (syncLogs.length > 500) {
    syncLogs.shift();
  }
};

const maxJobsPerSync = Number(process.env.SYNC_JOB_LIMIT || 5);
const maxCandidatesPerJob = Number(process.env.SYNC_CANDIDATES_PER_JOB_LIMIT || 5);

function pickDemoJobsWithCandidates(jobs, candidates) {
  if (maxJobsPerSync <= 0) return jobs;

  const serialsWithCandidates = [];
  const seen = new Set();

  for (const candidate of candidates) {
    if (candidate.job_serial && !seen.has(candidate.job_serial)) {
      seen.add(candidate.job_serial);
      serialsWithCandidates.push(candidate.job_serial);
    }
    if (serialsWithCandidates.length >= maxJobsPerSync) break;
  }

  const selectedJobs = serialsWithCandidates
    .map(serial => jobs.find(job => job.serial === serial))
    .filter(Boolean);

  if (selectedJobs.length >= maxJobsPerSync) {
    return selectedJobs;
  }

  for (const job of jobs) {
    if (!selectedJobs.some(selected => selected.serial === job.serial)) {
      selectedJobs.push(job);
    }
    if (selectedJobs.length >= maxJobsPerSync) break;
  }

  return selectedJobs;
}

function pickCandidatesForJobs(candidates, selectedJobSerials) {
  if (maxCandidatesPerJob <= 0) {
    return candidates.filter(candidate => selectedJobSerials.has(candidate.job_serial));
  }

  const perJobCounts = new Map();
  const selectedCandidates = [];

  for (const candidate of candidates) {
    if (!selectedJobSerials.has(candidate.job_serial)) continue;

    const currentCount = perJobCounts.get(candidate.job_serial) || 0;
    if (currentCount >= maxCandidatesPerJob) continue;

    selectedCandidates.push(candidate);
    perJobCounts.set(candidate.job_serial, currentCount + 1);
  }

  return selectedCandidates;
}

function mergeNonEmpty(base = {}, override = {}) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value !== undefined && value !== null && value !== '') {
      merged[key] = value;
    }
  }
  return merged;
}

function isUsableResumeText(text) {
  if (!text || text.trim().length < 80) return false;
  const sample = text.slice(0, 2000);
  const replacementChars = (sample.match(/\uFFFD/g) || []).length;
  const controlChars = (sample.match(/[\x00-\x08\x0E-\x1F]/g) || []).length;
  const alphaChars = (sample.match(/[a-z]/gi) || []).length;

  if (sample.includes('%PDF-')) return false;
  if (replacementChars > 10 || controlChars > 10) return false;
  return alphaChars / sample.length > 0.25;
}

export function getSyncLogs() {
  return syncLogs;
}

export function getSyncStatus() {
  return {
    isSyncing,
    lastLogs: syncLogs.slice(-15),
  };
}

/**
 * Main Sync Function
 * Fetches jobs & candidates from ApplicantStack, downloads resumes, and processes with OpenAI.
 */
export async function runSync() {
  if (isSyncing) {
    logSync('Sync already in progress. Skipping.');
    return { success: false, message: 'Sync already in progress' };
  }

  isSyncing = true;
  syncLogs = [];
  logSync('🔄 Starting ApplicantStack and Resume Screening Sync...');

  try {
    // 1. Sync Jobs
    logSync('Fetching jobs from ATS...');
    const fetchedJobs = await fetchJobs();

    // 2. Sync Candidates
    logSync('Fetching candidates from ATS...');
    const fetchedCandidates = await fetchCandidates();
    const jobs = pickDemoJobsWithCandidates(fetchedJobs, fetchedCandidates);
    const selectedJobSerials = new Set(jobs.map(job => job.serial));
    const candidates = pickCandidatesForJobs(fetchedCandidates, selectedJobSerials);
    const selectedCandidateSerials = new Set(candidates.map(candidate => candidate.serial));
    logSync(`Received ${fetchedJobs.length} jobs and ${fetchedCandidates.length} candidates. Demo sync selected ${jobs.length} jobs and ${candidates.length} candidates (${maxCandidatesPerJob} per job max).`);
    logSync('Fetching detailed listings for selected demo jobs...');
    const detailedJobs = [];
    for (const jobData of jobs) {
      try {
        const detail = await fetchJobDetails(jobData.serial);
        const rawData = mergeNonEmpty(jobData.raw_data || {}, detail.raw_data || {});
        detailedJobs.push({
          ...jobData,
          ...detail,
          trackTikPostId: detail.trackTikPostId || jobData.trackTikPostId,
          trackTikSiteId: detail.trackTikSiteId || jobData.trackTikSiteId,
          raw_data: rawData,
        });
      } catch (error) {
        logSync(`⚠️ Could not fetch detailed listing for ${jobData.title}: ${error.message}`);
        detailedJobs.push(jobData);
      }
    }

    logSync('Upserting selected demo jobs into database...');
    
    for (const jobData of detailedJobs) {
      await Job.upsert({
        serial: jobData.serial,
        title: jobData.title,
        description: jobData.description,
        department: jobData.department,
        date_posted: jobData.date_posted ? new Date(jobData.date_posted) : null,
        raw_data: JSON.stringify({
          ...(jobData.raw_data || jobData),
          trackTikPostId: jobData.trackTikPostId || jobData.raw_data?.['TrackTik Post ID'] || '',
          trackTikSiteId: jobData.trackTikSiteId || jobData.raw_data?.['TrackTik Site ID'] || '',
        }),
      });
    }
    if (selectedJobSerials.size > 0) {
      const staleCandidates = await Candidate.findAll({
        attributes: ['id'],
        where: {
          job_serial: {
            [Op.notIn]: Array.from(selectedJobSerials),
          },
        },
      });
      const staleCandidateIds = staleCandidates.map(candidate => candidate.id);

      if (staleCandidateIds.length > 0) {
        await ScreeningResult.destroy({
          where: {
            candidate_id: {
              [Op.in]: staleCandidateIds,
            },
          },
        });
      }
      await Candidate.destroy({
        where: {
          job_serial: {
            [Op.notIn]: Array.from(selectedJobSerials),
          },
        },
      });
      await Job.destroy({
        where: {
          serial: {
            [Op.notIn]: Array.from(selectedJobSerials),
          },
        },
      });
    }
    if (selectedCandidateSerials.size > 0) {
      const extraDemoCandidates = await Candidate.findAll({
        attributes: ['id'],
        where: {
          job_serial: {
            [Op.in]: Array.from(selectedJobSerials),
          },
          serial: {
            [Op.notIn]: Array.from(selectedCandidateSerials),
          },
        },
      });
      const extraDemoCandidateIds = extraDemoCandidates.map(candidate => candidate.id);

      if (extraDemoCandidateIds.length > 0) {
        await ScreeningResult.destroy({
          where: {
            candidate_id: {
              [Op.in]: extraDemoCandidateIds,
            },
          },
        });
      }
      await Candidate.destroy({
        where: {
          job_serial: {
            [Op.in]: Array.from(selectedJobSerials),
          },
          serial: {
            [Op.notIn]: Array.from(selectedCandidateSerials),
          },
        },
      });
    }
    logSync('Jobs sync completed.');

    let newOrUpdatedCount = 0;
    let resumesParsedCount = 0;
    let aiScreenedCount = 0;

    for (const candData of candidates) {
      // Find if candidate already exists in database
      const existingCandidate = await Candidate.findOne({ where: { serial: candData.serial } });
      const existingResumeIsUsable = isUsableResumeText(existingCandidate?.resume_text || '');
      
      const hasChanged = !existingCandidate || 
        !existingResumeIsUsable ||
        new Date(existingCandidate.updatedAt).getTime() < new Date(candData.updatedAt || Date.now()).getTime();

      if (hasChanged) {
        newOrUpdatedCount++;
        logSync(`Processing candidate: ${candData.first_name} ${candData.last_name} (${candData.serial})`);

        // Get detailed candidate record (to get files)
        const details = await fetchCandidateDetails(candData.serial);
        let resumeText = '';
        let resumeFilename = '';

        if (details && Array.isArray(details.Files)) {
          // Look for files where is_resume == 1 or check common resume extensions
          const resumeFile = details.Files.find(f => 
            f.is_resume === 1 || 
            f.is_resume === '1' || 
            (f.name && /\.(pdf|docx|txt)$/i.test(f.name))
          );

          if (resumeFile) {
            logSync(`Resume attachment found: ${resumeFile.name}. Downloading...`);
            try {
              const fileBuffer = await downloadFile(resumeFile.url);
              resumeText = await parseResume(fileBuffer, resumeFile.name);
              if (!isUsableResumeText(resumeText)) {
                throw new Error('Parsed resume text was empty or unreadable.');
              }
              resumeFilename = resumeFile.name;
              resumesParsedCount++;
              logSync(`Successfully parsed resume text (${resumeText.length} characters)`);
            } catch (err) {
              logSync(`❌ Error processing resume file for ${candData.serial}: ${err.message}`);
            }
          } else {
            logSync(`No resume file found in Files array for ${candData.serial}.`);
          }
        }

        // Upsert candidate record
        await Candidate.upsert({
          serial: candData.serial,
          first_name: candData.first_name,
          last_name: candData.last_name,
          email: candData.email,
          phone: candData.phone,
          date_applied: candData.date_applied ? new Date(candData.date_applied) : null,
          job_serial: candData.job_serial,
          resume_text: resumeText || (existingResumeIsUsable ? existingCandidate.resume_text : ''),
          resume_filename: resumeFilename || (existingCandidate ? existingCandidate.resume_filename : ''),
          raw_data: JSON.stringify(candData),
        });
        const dbCandidate = await Candidate.findOne({ where: { serial: candData.serial } });

        // 3. Screen Resume with OpenAI
        const associatedJob = await Job.findOne({ where: { serial: candData.job_serial } });
        const finalResumeText = resumeText || (existingResumeIsUsable ? existingCandidate.resume_text : '');

        if (associatedJob && finalResumeText) {
          logSync(`Screening candidate with OpenAI for job: ${associatedJob.title}...`);
          try {
            const screening = await screenResume(
              finalResumeText, 
              associatedJob.description || '', 
              candData.serial, 
              associatedJob.serial
            );
            
            const screeningPayload = {
              score: screening.score,
              fit_status: screening.fit_status,
              summary: screening.summary,
              matching_points: JSON.stringify(screening.matching_points),
              missing_points: JSON.stringify(screening.missing_points),
              screened_at: new Date(),
            };
            const existingScreening = await ScreeningResult.findOne({
              where: { candidate_id: dbCandidate.id },
            });

            if (existingScreening) {
              await existingScreening.update(screeningPayload);
            } else {
              await ScreeningResult.create({
                candidate_id: dbCandidate.id,
                ...screeningPayload,
              });
            }
            aiScreenedCount++;
            logSync(`Candidate screening score: ${screening.score} (${screening.fit_status})`);
          } catch (err) {
            logSync(`❌ Error screening candidate with OpenAI: ${err.message}`);
          }
        } else {
          if (!associatedJob) {
            logSync(`⚠️ Job ${candData.job_serial} not found in database for candidate ${candData.serial}`);
          }
          if (!finalResumeText) {
            logSync(`⚠️ No resume text available to screen candidate ${candData.serial}`);
          }
        }
      }
    }

    logSync(`✅ Sync finished successfully! Processed ${newOrUpdatedCount} new/updated candidates. Parsed ${resumesParsedCount} resumes. Screened ${aiScreenedCount} candidates.`);
    return {
      success: true,
      processed: newOrUpdatedCount,
      parsedResumes: resumesParsedCount,
      screenedCandidates: aiScreenedCount,
    };
  } catch (error) {
    logSync(`❌ Sync failed with critical error: ${error.message}`);
    return { success: false, error: error.message };
  } finally {
    isSyncing = false;
  }
}

/**
 * Initializes the background cron scheduler.
 */
export function startCronSync() {
  // Run every hour: '0 * * * *'
  // For demo/testing, we can run a sync on server startup and schedule it hourly.
  cron.schedule('0 * * * *', async () => {
    logSync('Triggering hourly scheduled sync...');
    await runSync();
  });
  logSync('Hourly scheduled sync cron job registered.');
}
