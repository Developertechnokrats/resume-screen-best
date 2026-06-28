import express from 'express';
import { Op } from 'sequelize';
import { Job, Candidate, ScreeningResult } from '../models/index.js';
import { runSync, getSyncStatus, getSyncLogs } from '../services/syncWorker.js';

const router = express.Router();

function parseRawData(rawData) {
  if (!rawData) return {};
  if (typeof rawData === 'object') return rawData;
  try {
    return JSON.parse(rawData);
  } catch {
    return {};
  }
}

function decorateJob(jobLike) {
  const job = typeof jobLike.toJSON === 'function' ? jobLike.toJSON() : jobLike;
  const raw = parseRawData(job.raw_data);

  return {
    ...job,
    trackTikPostId: raw['TrackTik Post ID'] || raw.trackTikPostId || job.trackTikPostId || '',
    trackTikSiteId: raw['TrackTik Site ID'] || raw.trackTikSiteId || job.trackTikSiteId || '',
    jobId: raw['Job ID'] || raw.jobId || '',
    jobSerial: raw['Job Serial'] || job.serial,
    city: raw.City || raw.city || '',
    state: raw.State || raw.state || '',
    location: [raw.City || raw.city, raw.State || raw.state].filter(Boolean).join(', '),
    salaryRange: raw['Salary Range'] || raw.salaryRange || '',
    employmentStatus: raw['Employment Status'] || raw.employmentStatus || '',
    officerType: raw['Officer Type'] || raw.officerType || '',
    siteShift: raw['Site Name - Position Type - Shift'] || raw.siteShift || '',
    stage: raw.Stage || raw.stage || '',
  };
}

/**
 * GET /api/jobs
 * List all jobs, optionally filtered by date range.
 */
router.get('/jobs', async (req, res) => {
  const { fromDate, toDate } = req.query;
  const where = {};

  try {
    if (fromDate || toDate) {
      where.date_posted = {};
      if (fromDate) {
        where.date_posted[Op.gte] = new Date(fromDate);
      }
      if (toDate) {
        // Set to end of day
        const endOfDay = new Date(toDate);
        endOfDay.setHours(23, 59, 59, 999);
        where.date_posted[Op.lte] = endOfDay;
      }
    }

    const jobs = await Job.findAll({
      where,
      order: [['date_posted', 'DESC']],
    });

    // For each job, count the number of candidates
    const jobsWithCounts = await Promise.all(
      jobs.map(async (job) => {
        const count = await Candidate.count({ where: { job_serial: job.serial } });
        return {
          ...decorateJob(job),
          candidateCount: count,
        };
      })
    );

    res.json(jobsWithCounts);
  } catch (error) {
    console.error('Error fetching jobs:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/stats
 * Dashboard-level metrics across jobs, candidates, and screening results.
 */
router.get('/stats', async (req, res) => {
  try {
    const [totalJobs, totalCandidates, scoredCandidates, avgScoreResult] = await Promise.all([
      Job.count(),
      Candidate.count(),
      ScreeningResult.count(),
      ScreeningResult.findOne({
        attributes: [
          [ScreeningResult.sequelize.fn('AVG', ScreeningResult.sequelize.col('score')), 'averageScore'],
        ],
        raw: true,
      }),
    ]);

    const averageScore = avgScoreResult?.averageScore
      ? Math.round(Number(avgScoreResult.averageScore))
      : null;

    res.json({
      totalJobs,
      totalCandidates,
      scoredCandidates,
      averageScore,
    });
  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/jobs/:serial/candidates
 * List candidates for a specific job, including screening scores.
 */
router.get('/jobs/:serial/candidates', async (req, res) => {
  const { serial } = req.params;

  try {
    const job = await Job.findOne({ where: { serial } });
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const candidates = await Candidate.findAll({
      where: { job_serial: serial },
      include: [
        {
          model: ScreeningResult,
          as: 'screeningResult',
        },
      ],
    });

    // Sort candidates: those with scores first, sorted by score descending, then candidates without scores
    const sortedCandidates = candidates.map(c => {
      const data = c.toJSON();
      if (data.screeningResult) {
        // Parse points arrays if they are strings
        try {
          data.screeningResult.matching_points = typeof data.screeningResult.matching_points === 'string'
            ? JSON.parse(data.screeningResult.matching_points)
            : data.screeningResult.matching_points;
        } catch {
          data.screeningResult.matching_points = [];
        }
        try {
          data.screeningResult.missing_points = typeof data.screeningResult.missing_points === 'string'
            ? JSON.parse(data.screeningResult.missing_points)
            : data.screeningResult.missing_points;
        } catch {
          data.screeningResult.missing_points = [];
        }
      }
      return data;
    }).sort((a, b) => {
      const scoreA = a.screeningResult ? a.screeningResult.score : -1;
      const scoreB = b.screeningResult ? b.screeningResult.score : -1;
      return scoreB - scoreA;
    });

    res.json({
      job: decorateJob(job),
      candidates: sortedCandidates,
    });
  } catch (error) {
    console.error('Error fetching job candidates:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/candidates/:serial
 * Detailed view of a single candidate and their screening results.
 */
router.get('/candidates/:serial', async (req, res) => {
  const { serial } = req.params;

  try {
    const candidate = await Candidate.findOne({
      where: { serial },
      include: [
        {
          model: ScreeningResult,
          as: 'screeningResult',
        },
        {
          model: Job,
        }
      ],
    });

    if (!candidate) {
      return res.status(404).json({ error: 'Candidate not found' });
    }

    const data = candidate.toJSON();
    if (data.screeningResult) {
      try {
        data.screeningResult.matching_points = typeof data.screeningResult.matching_points === 'string'
          ? JSON.parse(data.screeningResult.matching_points)
          : data.screeningResult.matching_points;
      } catch {
        data.screeningResult.matching_points = [];
      }
      try {
        data.screeningResult.missing_points = typeof data.screeningResult.missing_points === 'string'
          ? JSON.parse(data.screeningResult.missing_points)
          : data.screeningResult.missing_points;
      } catch {
        data.screeningResult.missing_points = [];
      }
    }

    res.json(data);
  } catch (error) {
    console.error('Error fetching candidate details:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/sync
 * Manually trigger the synchronization process.
 */
router.post('/sync', (req, res) => {
  // Run sync in the background so request completes immediately
  runSync().catch(err => {
    console.error('Background sync failed:', err);
  });
  
  res.json({ success: true, message: 'Sync process started in background' });
});

/**
 * GET /api/sync/status
 * Get the current synchronization worker status and recent logs.
 */
router.get('/sync/status', (req, res) => {
  res.json(getSyncStatus());
});

/**
 * GET /api/sync/logs
 * Get all sync logs for detailed viewing.
 */
router.get('/sync/logs', (req, res) => {
  res.json({ logs: getSyncLogs() });
});

export default router;
