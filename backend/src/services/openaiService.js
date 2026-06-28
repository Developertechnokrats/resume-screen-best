import dotenv from 'dotenv';

dotenv.config();

const apiKey = process.env.OPENAI_API_KEY;
const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
const maxResumeChars = Number(process.env.OPENAI_MAX_RESUME_CHARS || 18000);
const maxJobDescriptionChars = Number(process.env.OPENAI_MAX_JOB_DESCRIPTION_CHARS || 8000);
const isMockMode = !apiKey || apiKey === 'your_openai_api_key';

if (isMockMode) {
  console.warn('⚠️ OpenAI API key not configured. Running screening service in Mock/Demo mode.');
} else {
  console.log(`OpenAI screening service initialized with model: ${model}`);
}

const screeningSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['score', 'fit_status', 'matching_points', 'missing_points', 'summary'],
  properties: {
    score: {
      type: 'integer',
      minimum: 0,
      maximum: 100,
      description: 'Overall candidate fit score from 0 to 100.',
    },
    fit_status: {
      type: 'string',
      enum: ['Best Fit', 'Potential Fit', 'Not a Fit'],
    },
    matching_points: {
      type: 'array',
      maxItems: 5,
      items: { type: 'string' },
    },
    missing_points: {
      type: 'array',
      maxItems: 5,
      items: { type: 'string' },
    },
    summary: {
      type: 'string',
      description: 'Brief professional executive summary, 2-3 sentences.',
    },
  },
};

function normalizeScreeningResult(data) {
  const score = Number.isInteger(data.score) ? data.score : 50;
  const boundedScore = Math.max(0, Math.min(100, score));
  const allowedStatuses = ['Best Fit', 'Potential Fit', 'Not a Fit'];

  return {
    score: boundedScore,
    fit_status: allowedStatuses.includes(data.fit_status) ? data.fit_status : 'Potential Fit',
    matching_points: Array.isArray(data.matching_points) ? data.matching_points.slice(0, 5) : [],
    missing_points: Array.isArray(data.missing_points) ? data.missing_points.slice(0, 5) : [],
    summary: data.summary || 'Summary not generated.',
  };
}

function extractResponseText(responseData) {
  if (typeof responseData.output_text === 'string') {
    return responseData.output_text;
  }

  const output = responseData.output || [];
  for (const item of output) {
    const content = item.content || [];
    for (const part of content) {
      if (typeof part.text === 'string') return part.text;
      if (typeof part.output_text === 'string') return part.output_text;
    }
  }

  return '';
}

function truncateText(text, maxChars, label) {
  if (!text || text.length <= maxChars) return text || '';
  return `${text.slice(0, maxChars)}\n\n[${label} truncated from ${text.length} characters to ${maxChars} characters for API safety.]`;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getRetryDelayMs(errorText) {
  const match = errorText.match(/try again in ([\d.]+)s/i);
  return match ? Math.ceil(Number(match[1]) * 1000) + 1000 : 6000;
}

async function createScreeningResponse(requestBody) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (response.ok) {
      return await response.json();
    }

    const errorBody = await response.text();
    if (response.status === 429 && attempt === 1) {
      await sleep(getRetryDelayMs(errorBody));
      continue;
    }

    throw new Error(`OpenAI API error ${response.status}: ${errorBody}`);
  }

  throw new Error('OpenAI API error: retry attempts exhausted');
}

/**
 * Screens a candidate's resume text against a job description.
 * @param {string} resumeText
 * @param {string} jobDescription
 * @param {string} candidateSerial optional, for mock matching
 * @param {string} jobSerial optional, for mock matching
 */
export async function screenResume(resumeText, jobDescription, candidateSerial = '', jobSerial = '') {
  if (isMockMode) {
    return getMockScreeningResult(candidateSerial, jobSerial);
  }

  try {
    const safeJobDescription = truncateText(jobDescription, maxJobDescriptionChars, 'job description');
    const safeResumeText = truncateText(resumeText, maxResumeChars, 'resume');
    const responseData = await createScreeningResponse({
      model,
      max_output_tokens: 800,
      input: [
        {
          role: 'system',
          content: [
            {
              type: 'input_text',
              text: 'You are an expert HR recruitment assistant. Score candidates fairly and strictly against the supplied job description. Return only the requested structured JSON.',
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: `Evaluate this candidate for the job.\n\nJOB DESCRIPTION:\n${safeJobDescription}\n\nCANDIDATE RESUME:\n${safeResumeText}`,
            },
          ],
        },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'resume_screening_result',
          schema: screeningSchema,
          strict: true,
        },
      },
    });
    const responseText = extractResponseText(responseData);
    const parsedData = JSON.parse(responseText);
    return normalizeScreeningResult(parsedData);
  } catch (error) {
    console.error('Error calling OpenAI API:', error);
    throw error;
  }
}

function getMockScreeningResult(candidateSerial, jobSerial) {
  if (candidateSerial === 'cand-alice-01' && jobSerial === 'job-se-01') {
    return {
      score: 95,
      fit_status: 'Best Fit',
      matching_points: [
        '6 years of experience matching the 5+ years requirement.',
        'Strong expertise in React and Node.js/Express matching the core stack.',
        'Proficient in SQL databases and cloud infrastructure.',
        'Proven history of improving load times and leading code reviews.',
      ],
      missing_points: [
        'TypeScript is mentioned as a plus but not explicitly highlighted.',
        'No direct mention of CI/CD tools like Jenkins, though Git and Docker are listed.',
      ],
      summary: 'Alice Smith is a highly qualified candidate who fits the stack requirements. She has extensive React and Node.js experience in enterprise setups, making her a direct fit for the Senior Full Stack Engineer role.',
    };
  }

  if (candidateSerial === 'cand-bob-02' && jobSerial === 'job-se-01') {
    return {
      score: 45,
      fit_status: 'Not a Fit',
      matching_points: ['Familiar with React and basic JavaScript.', 'Has a certificate in web development.'],
      missing_points: [
        'Only 1 year of internship experience.',
        'Lacks backend Node.js production experience.',
        'No database design or SQL capabilities shown.',
        'No cloud deployment or system design experience.',
      ],
      summary: 'Bob Jones is a junior frontend developer. While he is familiar with React, he lacks the senior-level backend and database experience required for this role.',
    };
  }

  if (candidateSerial === 'cand-charlie-03' && jobSerial === 'job-se-01') {
    return {
      score: 65,
      fit_status: 'Potential Fit',
      matching_points: [
        'Strong backend scripting experience using Python.',
        'Hands-on experience with Docker, Kubernetes, and CI/CD pipelines.',
        'Knowledge of databases including PostgreSQL and MySQL.',
      ],
      missing_points: [
        'Lacks production Node.js/Express backend experience.',
        'No experience with React or frontend JavaScript libraries.',
        'Mainly focused on systems administration.',
      ],
      summary: 'Charlie Brown has strong cloud infrastructure, Linux, and Python backend skills. He could be a potential fit with cross-training, but currently lacks the required full-stack frontend capabilities.',
    };
  }

  if (candidateSerial === 'cand-diana-04' && jobSerial === 'job-mm-02') {
    return {
      score: 92,
      fit_status: 'Best Fit',
      matching_points: [
        '4+ years of SaaS marketing experience.',
        'Expert in messaging, positioning, and product launches.',
        'Experienced in copywriting, content creation, SEO, and analytics.',
        'Demonstrated success in product campaigns and collateral.',
      ],
      missing_points: ['No specific mention of B2B SaaS billing models.'],
      summary: 'Diana Prince is an outstanding candidate for the Product Marketing Manager role. She has a strong track record of launching SaaS features and collaborating across product and sales teams.',
    };
  }

  if (candidateSerial === 'cand-ethan-05' && jobSerial === 'job-da-03') {
    return {
      score: 88,
      fit_status: 'Best Fit',
      matching_points: [
        '3 years of experience as a Data Analyst.',
        'Strong SQL querying skills on PostgreSQL and MySQL.',
        'Expertise in Tableau and PowerBI dashboard creation.',
        'Experience with Python data tools and statistical analysis.',
      ],
      missing_points: ['No direct mention of R language.', 'Less predictive modeling experience than visual reporting.'],
      summary: 'Ethan Hunt is a great fit for the Data Analyst role. He has solid experience querying databases, building visualizations, and translating data into business insight.',
    };
  }

  return {
    score: 72,
    fit_status: 'Potential Fit',
    matching_points: ['Candidate has relevant professional experience.', 'Core skills align with the basic department requirements.'],
    missing_points: ['Some specialized requirements are missing.', 'Some tools from the job description are not present in the resume.'],
    summary: 'The candidate has a good baseline level of experience, but some gaps remain when compared with the job requirements. Recommended for further review.',
  };
}
