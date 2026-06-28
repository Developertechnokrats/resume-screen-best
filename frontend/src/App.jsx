import { useState, useEffect, useCallback } from 'react';
import { Briefcase, Users, TrendingUp, RefreshCw, Calendar, ChevronRight, ArrowLeft, Check, X, FileText, Mail, Phone, Star, AlertCircle } from 'lucide-react';

const API_BASE = 'http://127.0.0.1:5001/api';

// ==========================================
// HELPER UTILITIES
// ==========================================

function formatDate(dateStr) {
  if (!dateStr) return 'N/A';
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric'
  });
}

function getScoreClass(score) {
  if (score >= 85) return 'score-best';
  if (score >= 50) return 'score-potential';
  return 'score-not';
}

function getFitBadgeClass(fitStatus) {
  if (fitStatus === 'Best Fit') return 'fit-badge fit-best';
  if (fitStatus === 'Potential Fit') return 'fit-badge fit-potential';
  return 'fit-badge fit-not';
}

function getInitials(firstName, lastName) {
  return `${(firstName || '?')[0]}${(lastName || '?')[0]}`.toUpperCase();
}

function getJobMetaRows(job) {
  return [
    ['TrackTik Post ID', job.trackTikPostId],
    ['TrackTik Site ID', job.trackTikSiteId],
    ['Location', job.location],
    ['Job ID', job.jobId],
    ['Employment', job.employmentStatus],
    ['Salary', job.salaryRange],
    ['Site / Shift', job.siteShift],
  ].filter(([, value]) => value);
}

// ==========================================
// CANDIDATE EVALUATION MODAL
// ==========================================

function CandidateModal({ candidate, onClose }) {
  const result = candidate.screeningResult;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-header-info">
            <div className="candidate-avatar" style={{ width: 52, height: 52, fontSize: '1.2rem' }}>
              {getInitials(candidate.first_name, candidate.last_name)}
            </div>
            <div>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', fontWeight: 700 }}>
                {candidate.first_name} {candidate.last_name}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', gap: '1rem', marginTop: '0.2rem' }}>
                {candidate.email && <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}><Mail size={12} />{candidate.email}</span>}
                {candidate.phone && <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}><Phone size={12} />{candidate.phone}</span>}
              </div>
            </div>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Close candidate details"><X size={20} /></button>
        </div>

        <div className="modal-body">
          {result ? (
            <>
              {/* Score Card */}
              <div className="eval-score-card">
                <div className="eval-score-left">
                  <div className={`score-circle ${getScoreClass(result.score)}`} style={{ width: 64, height: 64, fontSize: '1.3rem' }}>
                    {result.score}
                  </div>
                  <div className="eval-score-label">
                    Match Score
                    <span>out of 100 points</span>
                  </div>
                </div>
                <div>
                  <span className={getFitBadgeClass(result.fit_status)} style={{ fontSize: '0.85rem', padding: '0.45rem 1rem' }}>
                    {result.fit_status}
                  </span>
                </div>
                <div style={{ flex: 1 }}>
                  {/* Score bar */}
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.35rem', fontWeight: 600 }}>Match Progress</div>
                  <div style={{ background: '#e2e8f0', borderRadius: 9999, height: 10, width: '100%' }}>
                    <div style={{
                      background: result.score >= 85 ? 'var(--best-fit)' : result.score >= 50 ? 'var(--potential-fit)' : 'var(--not-fit)',
                      borderRadius: 9999,
                      height: '100%',
                      width: `${result.score}%`,
                      transition: 'width 1s ease',
                    }} />
                  </div>
                </div>
              </div>

              {/* Executive Summary */}
              <div className="eval-summary-section">
                <div className="section-label">AI Executive Summary</div>
                <div className="eval-summary-text">{result.summary}</div>
              </div>

              {/* Match vs Missing */}
              <div className="comparison-grid">
                <div className="comparison-column">
                  <div className="comparison-col-title" style={{ color: 'var(--best-fit)' }}>
                    <Check size={16} /> What Matches
                  </div>
                  <ul className="match-list">
                    {(result.matching_points || []).map((pt, i) => (
                      <li key={i} className="match-item">
                        <Check size={14} color="var(--best-fit)" />
                        <span className="match-text">{pt}</span>
                      </li>
                    ))}
                    {(!result.matching_points || result.matching_points.length === 0) && (
                      <li className="match-item"><span className="match-text" style={{ color: 'var(--text-light)' }}>No matching points found.</span></li>
                    )}
                  </ul>
                </div>
                <div className="comparison-column">
                  <div className="comparison-col-title" style={{ color: 'var(--not-fit)' }}>
                    <X size={16} /> What's Missing
                  </div>
                  <ul className="match-list">
                    {(result.missing_points || []).map((pt, i) => (
                      <li key={i} className="match-item">
                        <X size={14} color="var(--not-fit)" />
                        <span className="match-text">{pt}</span>
                      </li>
                    ))}
                    {(!result.missing_points || result.missing_points.length === 0) && (
                      <li className="match-item"><span className="match-text" style={{ color: 'var(--text-light)' }}>No gaps detected.</span></li>
                    )}
                  </ul>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state" style={{ padding: '2rem' }}>
              <AlertCircle size={36} color="var(--text-light)" />
              <div className="empty-title">Not Yet Screened</div>
              <div className="empty-desc">This candidate's resume has not been screened yet. Please run a sync to evaluate this candidate.</div>
            </div>
          )}

          {/* Resume Text */}
          {candidate.resume_text && (
            <div className="resume-viewer-section">
              <div className="resume-header-row">
                <div className="section-label">Parsed Resume Text</div>
                {candidate.resume_filename && (
                  <div className="resume-filename">
                    <FileText size={13} /> {candidate.resume_filename}
                  </div>
                )}
              </div>
              <div className="resume-content-box">
                {candidate.resume_text}
              </div>
            </div>
          )}

          <div style={{ fontSize: '0.8rem', color: 'var(--text-light)', textAlign: 'right' }}>
            Applied: {formatDate(candidate.date_applied)}
            {result && ` · Screened: ${formatDate(result.screened_at)}`}
          </div>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// JOB CANDIDATES VIEW
// ==========================================

function JobCandidatesView({ jobSerial, onBack }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedCandidate, setSelectedCandidate] = useState(null);

  useEffect(() => {
    setLoading(true);
    setError('');
    fetch(`${API_BASE}/jobs/${jobSerial}/candidates`)
      .then(r => {
        if (!r.ok) throw new Error('Candidate list could not be loaded.');
        return r.json();
      })
      .then(setData)
      .catch(err => {
        console.error('Failed to fetch candidates:', err);
        setError(err.message);
      })
      .finally(() => setLoading(false));
  }, [jobSerial]);

  if (loading) return (
    <div className="empty-state">
      <RefreshCw size={40} color="var(--primary)" className="animate-spin" />
      <div className="empty-title">Loading Candidates...</div>
    </div>
  );

  if (error || !data) return (
    <div className="empty-state">
      <AlertCircle size={40} color="var(--not-fit)" />
      <div className="empty-title">Failed to load candidates.</div>
      <div className="empty-desc">{error || 'Please try again after the backend finishes starting.'}</div>
      <button className="btn btn-secondary" onClick={onBack}>
        <ArrowLeft size={14} /> Back to Jobs
      </button>
    </div>
  );

  const { job, candidates } = data;
  const jobMetaRows = getJobMetaRows(job);

  return (
    <>
      <div className="back-link" onClick={onBack}>
        <ArrowLeft size={16} /> Back to Jobs
      </div>
      <div className="details-grid">
        {/* Left sidebar - Job info */}
        <div className="sidebar-card">
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
            {job.department && <span className="job-dept">{job.department}</span>}
          </div>
          <div className="sidebar-title">{job.title}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-light)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Calendar size={12} /> Posted {formatDate(job.date_posted)}
          </div>
          {jobMetaRows.length > 0 && (
            <div className="job-meta-grid">
              {jobMetaRows.map(([label, value]) => (
                <div key={label} className={label === 'TrackTik Post ID' ? 'job-meta-row job-meta-primary' : 'job-meta-row'}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          )}
          {job.description && (
            <div className="job-desc-wrapper">{job.description}</div>
          )}
        </div>

        {/* Right - Candidates List */}
        <div className="candidates-section">
          <div className="section-header">
            <div className="section-title">
              Candidates <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>({candidates.length})</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Sorted by match score</div>
          </div>

          {candidates.length === 0 ? (
            <div className="empty-state">
              <Users size={36} color="var(--text-light)" />
              <div className="empty-title">No candidates yet</div>
              <div className="empty-desc">No applications have been received for this job yet.</div>
            </div>
          ) : (
            <div className="candidates-list">
              {candidates.map(c => {
                const result = c.screeningResult;
                return (
                  <div key={c.serial} className="candidate-row" onClick={() => setSelectedCandidate(c)}>
                    <div className="candidate-info">
                      <div className="candidate-avatar">{getInitials(c.first_name, c.last_name)}</div>
                      <div className="candidate-meta">
                        <div className="candidate-name">{c.first_name} {c.last_name}</div>
                        <div className="candidate-sub">
                          {c.email && <span>{c.email}</span>}
                          <span>Applied {formatDate(c.date_applied)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="matching-badge-container">
                      {result ? (
                        <>
                          <span className={getFitBadgeClass(result.fit_status)}>{result.fit_status}</span>
                          <div className={`score-circle ${getScoreClass(result.score)}`} title={`Match Score: ${result.score}/100`}>
                            {result.score}
                          </div>
                        </>
                      ) : (
                        <div className="score-circle score-none" title="Not yet screened">—</div>
                      )}
                      <ChevronRight size={16} color="var(--text-light)" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {selectedCandidate && (
        <CandidateModal candidate={selectedCandidate} onClose={() => setSelectedCandidate(null)} />
      )}
    </>
  );
}

// ==========================================
// DASHBOARD VIEW
// ==========================================

function Dashboard({ onSelectJob }) {
  const [jobs, setJobs] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncLogs, setSyncLogs] = useState([]);
  const [showLogs, setShowLogs] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadJobs = useCallback(() => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams();
    if (fromDate) params.append('fromDate', fromDate);
    if (toDate) params.append('toDate', toDate);
    Promise.all([
      fetch(`${API_BASE}/jobs?${params}`).then(r => {
        if (!r.ok) throw new Error('Jobs could not be loaded.');
        return r.json();
      }),
      fetch(`${API_BASE}/stats`).then(r => {
        if (!r.ok) throw new Error('Stats could not be loaded.');
        return r.json();
      }),
    ])
      .then(([jobsData, statsData]) => {
        setJobs(jobsData);
        setStats(statsData);
      })
      .catch(err => {
        console.error('Failed to fetch dashboard:', err);
        setError(err.message);
      })
      .finally(() => setLoading(false));
  }, [fromDate, toDate]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  // Poll sync status every 5 seconds when visible
  useEffect(() => {
    const interval = setInterval(() => {
      fetch(`${API_BASE}/sync/status`)
        .then(r => r.json())
        .then(data => {
          setSyncing(data.isSyncing);
          setSyncLogs(data.lastLogs || []);
          // Auto-reload jobs after sync finishes
          if (!data.isSyncing && jobs.length === 0) {
            loadJobs();
          }
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(interval);
  }, [jobs.length, loadJobs]);

  const handleSync = () => {
    setSyncing(true);
    fetch(`${API_BASE}/sync`, { method: 'POST' })
      .then(() => {
        setTimeout(loadJobs, 4000);
      })
      .catch(err => console.error('Sync failed:', err));
  };

  const totalCandidates = stats?.totalCandidates ?? jobs.reduce((sum, j) => sum + (j.candidateCount || 0), 0);
  const avgScore = stats?.averageScore;

  return (
    <>
      {/* Stats Row */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(99,102,241,0.1)' }}>
            <Briefcase size={22} color="var(--primary)" />
          </div>
          <div className="stat-info">
            <div className="stat-value">{jobs.length}</div>
            <div className="stat-label">Active Jobs</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(6,182,212,0.1)' }}>
            <Users size={22} color="var(--secondary)" />
          </div>
          <div className="stat-info">
            <div className="stat-value">{totalCandidates}</div>
            <div className="stat-label">Total Applicants</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(16,185,129,0.1)' }}>
            <Star size={22} color="var(--best-fit)" />
          </div>
          <div className="stat-info">
            <div className="stat-value">{avgScore === null || avgScore === undefined ? '—' : `${avgScore}%`}</div>
            <div className="stat-label">Avg Match Score</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(245,158,11,0.1)' }}>
            <TrendingUp size={22} color="var(--potential-fit)" />
          </div>
          <div className="stat-info">
            <div className="stat-value">{jobs.filter(j => j.candidateCount > 0).length}</div>
            <div className="stat-label">Jobs with Applicants</div>
          </div>
        </div>
      </div>

      {/* Sync Log Panel */}
      {(syncing || showLogs) && syncLogs.length > 0 && (
        <div className="sync-panel">
          <div className="sync-panel-header">
            <div className="sync-panel-title">
              <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'Sync In Progress...' : 'Sync Complete'}
            </div>
            <button onClick={() => setShowLogs(false)} className="icon-button" aria-label="Hide sync logs">
              <X size={16} />
            </button>
          </div>
          <div className="sync-logs-console">
            {syncLogs.map((log, i) => (
              <div key={i} className="sync-log-line">{log}</div>
            ))}
          </div>
        </div>
      )}

      {/* Controls Bar */}
      <div className="controls-bar">
        <div className="filters-group">
          <div className="filter-item">
            <Calendar size={14} />
            <label>From:</label>
            <input type="date" className="filter-input" value={fromDate} onChange={e => setFromDate(e.target.value)} />
          </div>
          <div className="filter-item">
            <label>To:</label>
            <input type="date" className="filter-input" value={toDate} onChange={e => setToDate(e.target.value)} />
          </div>
          {(fromDate || toDate) && (
            <button className="btn btn-secondary" onClick={() => { setFromDate(''); setToDate(''); }}>
              <X size={14} /> Clear
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
          {syncLogs.length > 0 && !syncing && (
            <button className="btn btn-secondary" onClick={() => setShowLogs(v => !v)}>
              {showLogs ? 'Hide' : 'Show'} Logs
            </button>
          )}
          <button className="btn btn-primary" onClick={handleSync} disabled={syncing}>
            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'Syncing...' : 'Sync Now'}
          </button>
        </div>
      </div>

      {/* Jobs Grid */}
      {error ? (
        <div className="empty-state">
          <AlertCircle size={48} color="var(--not-fit)" />
          <div className="empty-title">Backend Not Ready</div>
          <div className="empty-desc">{error} Make sure the API server is running on port 5001.</div>
          <button className="btn btn-primary" onClick={loadJobs}>
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      ) : loading ? (
        <div className="empty-state">
          <RefreshCw size={40} color="var(--primary)" className="animate-spin" />
          <div className="empty-title">Loading Jobs...</div>
        </div>
      ) : jobs.length === 0 ? (
        <div className="empty-state">
          <Briefcase size={48} color="var(--text-light)" />
          <div className="empty-title">No Jobs Found</div>
          <div className="empty-desc">No jobs matched your filter criteria, or the sync hasn't completed yet. Click "Sync Now" to fetch data.</div>
          <button className="btn btn-primary" onClick={handleSync}>
            <RefreshCw size={15} /> Run Initial Sync
          </button>
        </div>
      ) : (
        <div className="jobs-grid">
          {jobs.map(job => (
            <div key={job.serial} className="job-card" onClick={() => onSelectJob(job.serial)}>
              <div>
                <div className="job-card-header">
                  {job.department && <span className="job-dept">{job.department}</span>}
                  <span className="job-date">{formatDate(job.date_posted)}</span>
                </div>
                <div className="job-title">{job.title}</div>
                {(job.trackTikPostId || job.location) && (
                  <div className="job-card-meta">
                    {job.trackTikPostId && <span>TrackTik: {job.trackTikPostId}</span>}
                    {job.location && <span>{job.location}</span>}
                  </div>
                )}
              </div>
              <div className="job-card-footer">
                <div className="applicant-pill">
                  <Users size={14} />
                  {job.candidateCount} Applicant{job.candidateCount !== 1 ? 's' : ''}
                </div>
                <div className="view-link">
                  View All <ChevronRight size={14} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ==========================================
// APP ROOT COMPONENT
// ==========================================

export default function App() {
  const [selectedJobSerial, setSelectedJobSerial] = useState(null);

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-section">
          <div className="logo-icon">RS</div>
          <div>
            <div className="logo-text">ResumeScreener</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '-2px', fontWeight: 500 }}>Powered by ApplicantStack + OpenAI</div>
          </div>
        </div>
        {selectedJobSerial && (
          <button className="btn btn-secondary" onClick={() => setSelectedJobSerial(null)}>
            <ArrowLeft size={14} /> All Jobs
          </button>
        )}
      </header>

      <main className="main-content">
        {selectedJobSerial ? (
          <JobCandidatesView
            jobSerial={selectedJobSerial}
            onBack={() => setSelectedJobSerial(null)}
          />
        ) : (
          <Dashboard onSelectJob={setSelectedJobSerial} />
        )}
      </main>
    </div>
  );
}
