import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const configuredDomain = process.env.APPLICANTSTACK_DOMAIN || 'your_subdomain';
const token = process.env.APPLICANTSTACK_TOKEN || 'your_ats_token';
const publisher = process.env.APPLICANTSTACK_PUBLISHER || 'ResumeScreenerApp';
const maxCandidatePages = Number(process.env.APPLICANTSTACK_MAX_CANDIDATE_PAGES || 3);

function normalizeApplicantStackHost(value) {
  const cleaned = value
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');

  if (!cleaned || cleaned === 'your_subdomain') return cleaned;
  return cleaned.endsWith('.applicantstack.com') ? cleaned : `${cleaned}.applicantstack.com`;
}

const applicantStackHost = normalizeApplicantStackHost(configuredDomain);
const isMockMode = !token || token === 'your_ats_token' || !applicantStackHost || applicantStackHost === 'your_subdomain';

if (isMockMode) {
  console.warn('⚠️ ApplicantStack API credentials not fully configured. Running in DEMO/MOCK mode.');
} else {
  console.log(`ApplicantStack service initialized for host: ${applicantStackHost}`);
}

const getHeaders = () => ({
  'Token': token,
  'Publisher': publisher,
  'Accept': 'application/json',
});

function parseApplicantStackDate(value, timestamp) {
  if (timestamp) {
    const date = new Date(Number(timestamp) * 1000);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }

  if (value) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }

  return null;
}

function decodeHtmlEntities(text) {
  if (!text) return '';
  return String(text)
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function normalizeJob(job) {
  return {
    serial: job.serial || job['Job Serial'] || job['Job ID'],
    title: job.title || job['Job Name'] || 'Untitled Job',
    description: decodeHtmlEntities(job.description || job['Job Listing'] || job['Description'] || job['Site Name - Position Type - Shift'] || ''),
    department: job.department || job['Region'] || job['Officer Type'] || job['Stage'] || '',
    date_posted: job.date_posted || parseApplicantStackDate(job['Create Date'], job['Create Date Timestamp']),
    trackTikPostId: job.trackTikPostId || job['TrackTik Post ID'] || '',
    trackTikSiteId: job.trackTikSiteId || job['TrackTik Site ID'] || '',
    raw_data: job,
  };
}

function normalizeCandidate(candidate) {
  return {
    serial: candidate.serial || candidate['Candidate Serial'],
    first_name: candidate.first_name || candidate['First Name'] || '',
    last_name: candidate.last_name || candidate['Last Name'] || '',
    email: candidate.email || candidate['Email Address'] || '',
    phone: candidate.phone || candidate['Phone Number'] || '',
    date_applied: candidate.date_applied || parseApplicantStackDate(candidate['Create Date'], candidate['Create Date Timestamp']),
    job_serial: candidate.job_serial || candidate['Job Serial'],
    updatedAt: candidate.updatedAt || parseApplicantStackDate(candidate['Last Modified Date'], candidate['Last Modified Date Timestamp']) || parseApplicantStackDate(candidate['Create Date'], candidate['Create Date Timestamp']),
    raw_data: candidate,
  };
}

function getArrayPayload(data, key) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.data)) return data.data;
  if (data && Array.isArray(data[key])) return data[key];
  return [];
}

/**
 * Fetch all jobs from ApplicantStack API (paginated).
 */
export async function fetchJobs() {
  if (isMockMode) {
    return getMockJobs();
  }

  const baseUrl = `https://${applicantStackHost}/api/jobs`;
  let allJobs = [];
  let page = 1;
  let hasMore = true;

  try {
    while (hasMore) {
      console.log(`Fetching jobs page ${page}...`);
      const response = await axios.get(baseUrl, {
        headers: getHeaders(),
        params: { getpage: page },
      });

      const data = response.data;

      const jobsPage = getArrayPayload(data, 'Jobs').map(normalizeJob);

      if (jobsPage.length === 0) {
        hasMore = false;
      } else {
        allJobs = allJobs.concat(jobsPage);
        const totalPages = Number(data?.NumPages || data?.numPages || 0);
        if (totalPages && page >= totalPages) {
          hasMore = false;
        } else if (jobsPage.length < 100) {
          hasMore = false;
        } else {
          page++;
        }
      }
    }
    return allJobs;
  } catch (error) {
    console.error('Error fetching jobs from ApplicantStack:', error.message);
    throw new Error(`ApplicantStack API Error (Jobs): ${error.message}`);
  }
}

/**
 * Fetch all candidates from ApplicantStack API (paginated).
 */
export async function fetchCandidates() {
  if (isMockMode) {
    return getMockCandidates();
  }

  const baseUrl = `https://${applicantStackHost}/api/candidates`;
  let allCandidates = [];
  let page = 1;
  let hasMore = true;

  try {
    while (hasMore) {
      console.log(`Fetching candidates page ${page}...`);
      const response = await axios.get(baseUrl, {
        headers: getHeaders(),
        params: { getpage: page },
      });

      const data = response.data;
      const candidatesPage = getArrayPayload(data, 'Candidates').map(normalizeCandidate);

      if (candidatesPage.length === 0) {
        hasMore = false;
      } else {
        allCandidates = allCandidates.concat(candidatesPage);
        const totalPages = Number(data?.NumPages || data?.numPages || 0);
        if (maxCandidatePages && page >= maxCandidatePages) {
          hasMore = false;
        } else if (totalPages && page >= totalPages) {
          hasMore = false;
        } else if (candidatesPage.length < 100) {
          hasMore = false;
        } else {
          page++;
        }
      }
    }
    return allCandidates;
  } catch (error) {
    console.error('Error fetching candidates from ApplicantStack:', error.message);
    throw new Error(`ApplicantStack API Error (Candidates): ${error.message}`);
  }
}

/**
 * Fetch detailed record for a specific candidate.
 * This includes the files list/links.
 * @param {string} serial 
 */
export async function fetchCandidateDetails(serial) {
  if (isMockMode) {
    const candidates = getMockCandidates();
    const candidate = candidates.find(c => c.serial === serial);
    return candidate ? { ...candidate, Files: getMockFilesForCandidate(serial) } : null;
  }

  const url = `https://${applicantStackHost}/api/candidate/${serial}`;

  try {
    const response = await axios.get(url, { headers: getHeaders() });
    return response.data;
  } catch (error) {
    console.error(`Error fetching candidate details for ${serial}:`, error.message);
    throw new Error(`ApplicantStack API Error (Candidate detail ${serial}): ${error.message}`);
  }
}

/**
 * Fetch detailed record for a specific job.
 * This includes full job listing text and TrackTik identifiers.
 * @param {string} serial
 */
export async function fetchJobDetails(serial) {
  if (isMockMode) {
    const jobs = getMockJobs();
    return jobs.find(job => job.serial === serial) || null;
  }

  const url = `https://${applicantStackHost}/api/job/${serial}`;

  try {
    const response = await axios.get(url, { headers: getHeaders() });
    return normalizeJob(response.data);
  } catch (error) {
    console.error(`Error fetching job details for ${serial}:`, error.message);
    throw new Error(`ApplicantStack API Error (Job detail ${serial}): ${error.message}`);
  }
}

/**
 * Downloads a file buffer from a URL.
 * @param {string} fileUrl 
 * @returns {Promise<Buffer>}
 */
export async function downloadFile(fileUrl) {
  if (isMockMode) {
    // Return a dummy buffer representing a text resume
    const mockResumes = getMockResumeTexts();
    const text = mockResumes[fileUrl] || "This is a mock resume content for screening.";
    return Buffer.from(text);
  }

  try {
    console.log(`Downloading file from: ${fileUrl}`);
    const response = await axios.get(fileUrl, {
      headers: getHeaders(),
      responseType: 'arraybuffer',
    });
    return Buffer.from(response.data);
  } catch (error) {
    console.error(`Error downloading file from ${fileUrl}:`, error.message);
    throw new Error(`File Download Error: ${error.message}`);
  }
}

// ==========================================
// MOCK DATA SYSTEM FOR DEMO MODE
// ==========================================

function getMockJobs() {
  return [
    {
      serial: "job-se-01",
      title: "Senior Full Stack Engineer (React & Node)",
      department: "Engineering",
      description: "We are looking for a Senior Full Stack Software Engineer to build and scale our web applications. The ideal candidate has 5+ years of experience with React, Node.js, Express, and SQL databases. You should have experience with RESTful APIs, modern software design patterns, and Cloud deployments (AWS/GCP). Familiarity with TypeScript and CI/CD pipelines is a big plus.",
      date_posted: "2026-06-25T10:00:00Z",
    },
    {
      serial: "job-mm-02",
      title: "Product Marketing Manager",
      department: "Marketing",
      description: "Join our team as a Product Marketing Manager to drive the messaging, positioning, and adoption of our B2B SaaS platform. Responsibilities include conducting market research, creating collateral, planning product launches, and collaborating with sales and product teams. Required: 3+ years of SaaS marketing experience, excellent communication, and strategic thinking.",
      date_posted: "2026-06-26T14:30:00Z",
    },
    {
      serial: "job-da-03",
      title: "Data Analyst",
      department: "Analytics",
      description: "We are looking for a Data Analyst to join our Business Intelligence team. You will write complex SQL queries, build dashboards in Tableau or PowerBI, and analyze customer behavior data. Requirements: 2+ years of experience in data analytics, strong SQL skills, experience with Python (pandas) or R, and the ability to explain technical insights to non-technical stakeholders.",
      date_posted: "2026-06-27T09:15:00Z",
    }
  ];
}

function getMockCandidates() {
  return [
    {
      serial: "cand-alice-01",
      first_name: "Alice",
      last_name: "Smith",
      email: "alice.smith@example.com",
      phone: "555-0192",
      date_applied: "2026-06-28T02:30:00Z",
      job_serial: "job-se-01",
    },
    {
      serial: "cand-bob-02",
      first_name: "Bob",
      last_name: "Jones",
      email: "bob.jones@example.com",
      phone: "555-0143",
      date_applied: "2026-06-28T04:15:00Z",
      job_serial: "job-se-01",
    },
    {
      serial: "cand-charlie-03",
      first_name: "Charlie",
      last_name: "Brown",
      email: "charlie.brown@example.com",
      phone: "555-0177",
      date_applied: "2026-06-28T05:00:00Z",
      job_serial: "job-se-01",
    },
    {
      serial: "cand-diana-04",
      first_name: "Diana",
      last_name: "Prince",
      email: "diana.prince@example.com",
      phone: "555-0111",
      date_applied: "2026-06-28T03:00:00Z",
      job_serial: "job-mm-02",
    },
    {
      serial: "cand-ethan-05",
      first_name: "Ethan",
      last_name: "Hunt",
      email: "ethan.hunt@example.com",
      phone: "555-0155",
      date_applied: "2026-06-28T06:10:00Z",
      job_serial: "job-da-03",
    }
  ];
}

function getMockFilesForCandidate(serial) {
  return [
    {
      name: `${serial}_resume.pdf`,
      url: `mock-resume-url-${serial}`,
      is_resume: 1
    }
  ];
}

function getMockResumeTexts() {
  return {
    "mock-resume-url-cand-alice-01": `
ALICE SMITH
Full Stack Software Developer
Email: alice.smith@example.com | Phone: 555-0192 | Github: github.com/alicesmith

SUMMARY:
Highly skilled Full Stack Software Engineer with 6 years of experience building scalable web applications. Strong focus on React frontend frameworks and Node.js/Express backends. Expert in SQL databases and REST API designs.

SKILLS:
- Frontend: React, Redux, JavaScript (ES6+), HTML5, CSS3, Tailwind CSS
- Backend: Node.js, Express, RESTful APIs, GraphQL
- Databases: PostgreSQL, SQLite, MongoDB
- Cloud/DevOps: AWS (S3, EC2), Git, CI/CD, Docker
- Methods: Agile, Scrum, Unit Testing (Jest)

EXPERIENCE:
Senior Developer at DevTech Solutions (2023 - Present)
- Architected and built the main enterprise React portal, improving load time by 40%.
- Designed and maintained Node.js REST APIs serving over 50,000 daily active users.
- Mentored junior engineers and led code reviews to ensure top-notch code quality.

Software Engineer at WebApps Corp (2020 - 2023)
- Built responsive UI components using React and Tailwind CSS.
- Developed backend routes using Node.js, Express, and PostgreSQL.
- Implemented automated Jest unit testing, increasing test coverage from 50% to 85%.

EDUCATION:
B.S. in Computer Science - State University (2016 - 2020)
    `,
    "mock-resume-url-cand-bob-02": `
BOB JONES
Junior Developer
Email: bob.jones@example.com | Phone: 555-0143

SUMMARY:
Motivated Junior Frontend Developer with 1 year of internship experience. Eager to learn Node.js backend development. Highly proficient in React, CSS, and basic HTML layouts.

SKILLS:
- Frontend: React, JavaScript, HTML, CSS, Bootstrap
- Tools: Git, VS Code, npm
- Databases: MongoDB basics

EXPERIENCE:
Frontend Intern at AppStart Inc (2025 - Present)
- Assisted in building a React application for client-side onboarding.
- Styled pages using Bootstrap and custom CSS rules.
- Fixed UI bugs and optimized responsive CSS layouts.

EDUCATION:
Web Development Boot Camp Certificate (2024)
B.A. in Communications - City College (2020 - 2024)
    `,
    "mock-resume-url-cand-charlie-03": `
CHARLIE BROWN
Systems Administrator / Python Developer
Email: charlie.brown@example.com | Phone: 555-0177

SUMMARY:
Linux Systems Administrator with 4 years of experience managing servers, bash scripting, and building internal tooling in Python. Interested in transitioning to a Full Stack Software Engineer role.

SKILLS:
- Programming: Python, Bash Scripting, Basic JavaScript
- Systems: Linux (Ubuntu, CentOS), Docker, Kubernetes, Nginx
- Cloud: AWS, Terraform
- Databases: MySQL, PostgreSQL

EXPERIENCE:
Systems Administrator at CloudOps LLC (2022 - Present)
- Automated cloud backups using Python scripts and cron jobs.
- Monitored system logs, performance, and Docker containers.
- Configured CI/CD deployment pipelines using Github Actions.

EDUCATION:
B.S. in Information Technology - Tech Institute (2018 - 2022)
    `,
    "mock-resume-url-cand-diana-04": `
DIANA PRINCE
Product Marketing Expert
Email: diana.prince@example.com | Phone: 555-0111

SUMMARY:
Dynamic Product Marketing Manager with 4+ years of experience launching and scaling SaaS products. Proven record of crafting messaging, leading market campaigns, and conducting competitive analysis.

SKILLS:
- SaaS Marketing, Product Launch Planning, Positioning & Messaging
- Content Creation, SEO, Copywriting
- Hubspot, Google Analytics, Salesforce
- Public speaking, cross-functional collaboration

EXPERIENCE:
Product Marketer at SaaSify Inc (2022 - Present)
- Directed product positioning and launched 4 major feature updates.
- Wrote marketing collateral, emails, and landing page content, increasing conversion by 25%.
- Partnered with product and sales teams to build customer enablement materials.

EDUCATION:
B.B.A. in Marketing - Business School (2018 - 2022)
    `,
    "mock-resume-url-cand-ethan-05": `
ETHAN HUNT
Data Analyst
Email: ethan.hunt@example.com | Phone: 555-0155

SUMMARY:
Data Analyst with 3 years of experience writing SQL and building Tableau visualization dashboards. Passionate about transforming raw data into business intelligence insights.

SKILLS:
- Databases & Languages: SQL (PostgreSQL, MySQL), Python (Pandas, NumPy)
- BI Tools: Tableau, PowerBI, Excel
- Analytics: A/B Testing, Cohort Analysis, Predictive Modeling

EXPERIENCE:
Data Analyst at AnalyticsLab (2023 - Present)
- Wrote optimized SQL queries on warehouse databases to extract weekly active user metrics.
- Created Tableau dashboards used by executive leadership to track sales growth.
- Ran A/B tests on homepage layouts to identify optimal design options.

EDUCATION:
B.S. in Statistics - Math Academy (2019 - 2023)
    `
  };
}
