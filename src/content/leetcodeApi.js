/** @typedef {import('../lib/types.js').SubmissionPayload} SubmissionPayload */

/**
 * @fileoverview LeetCode data access for the content script.
 *
 * LeetCode is a React SPA with a GraphQL API at /graphql. Querying it
 * directly (with same-origin `credentials: 'include'`, reusing the user's
 * own logged-in session cookies) is far more reliable than scraping
 * rendered DOM text, which breaks every time LeetCode ships a frontend
 * redesign. We use the DOM only as a fallback / trigger signal (detecting
 * the green "Accepted" result), and GraphQL for the actual structured data.
 */

const GRAPHQL_ENDPOINT = 'https://leetcode.com/graphql/';

/**
 * Executes a GraphQL query against LeetCode's own API using the page's
 * existing session (no extra auth needed — we're running as a content
 * script in the context of an already-logged-in leetcode.com tab).
 * @param {string} query
 * @param {Object<string,*>} variables
 * @returns {Promise<Object>}
 */
async function graphqlRequest(query, variables) {
  const res = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) {
    throw new Error(`LeetCode GraphQL request failed (${res.status})`);
  }
  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(json.errors[0]?.message ?? 'LeetCode GraphQL returned an error');
  }
  return json.data;
}

/**
 * Fetches problem metadata (id, difficulty, topic tags) by its URL slug.
 * @param {string} titleSlug
 * @returns {Promise<{questionId: string, title: string, difficulty: string, topicTags: {name: string}[]}>}
 */
export async function fetchQuestionMeta(titleSlug) {
  const query = `
    query questionMeta($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        questionFrontendId
        title
        difficulty
        topicTags { name }
      }
    }
  `;
  const data = await graphqlRequest(query, { titleSlug });
  const q = data.question;
  return {
    questionId: q.questionFrontendId,
    title: q.title,
    difficulty: q.difficulty,
    topicTags: q.topicTags ?? []
  };
}

/**
 * Fetches full submission details (code, language, status, runtime/memory)
 * for a given submission id, scraped from the page's __NEXT_DATA__-style
 * submission-details endpoint.
 * @param {string} submissionId
 * @returns {Promise<{code: string, lang: string, statusDisplay: string, runtime: string, memory: string}>}
 */
export async function fetchSubmissionDetails(submissionId) {
  const query = `
    query submissionDetails($submissionId: Int!) {
      submissionDetails(submissionId: $submissionId) {
        code
        lang { name verboseName }
        statusDisplay
        runtimeDisplay
        memoryDisplay
        question { questionId titleSlug title }
      }
    }
  `;
  const data = await graphqlRequest(query, { submissionId: Number(submissionId) });
  const d = data.submissionDetails;
  if (!d) {
    throw new Error('Submission details not found.');
  }
  return {
    code: d.code,
    lang: d.lang?.verboseName ?? d.lang?.name ?? 'Unknown',
    statusDisplay: d.statusDisplay,
    runtime: d.runtimeDisplay,
    memory: d.memoryDisplay,
    questionId: d.question?.questionId,
    titleSlug: d.question?.titleSlug,
    title: d.question?.title
  };
}

/**
 * Fetches the most recent Accepted submission (if any) for a given problem
 * slug, regardless of whether the current page URL contains a submission
 * id. Used both as a fallback when LeetCode's "Accepted" result doesn't
 * navigate to a /submissions/<id>/ URL, and by the page badge to determine
 * whether a problem has ever been solved at all.
 * @param {string} titleSlug
 * @returns {Promise<{id: string, statusDisplay: string, timestamp: string}|null>}
 */
export async function fetchLatestAcceptedSubmission(titleSlug) {
  const query = `
    query submissionList($titleSlug: String!) {
      questionSubmissionList(questionSlug: $titleSlug, offset: 0, limit: 20) {
        submissions { id statusDisplay timestamp }
      }
    }
  `;
  const data = await graphqlRequest(query, { titleSlug });
  const submissions = data?.questionSubmissionList?.submissions ?? [];
  return submissions.find((s) => /accepted/i.test(s.statusDisplay)) ?? null;
}

/**
 * Extracts the numeric submission id from the current page URL, e.g.
 * "https://leetcode.com/problems/daily-temperatures/submissions/123456789/"
 * @param {string} url
 * @returns {string|null}
 */
export function extractSubmissionIdFromUrl(url) {
  const match = url.match(/\/submissions\/(\d+)/);
  return match ? match[1] : null;
}

/**
 * Extracts the problem slug from a LeetCode problem URL.
 * @param {string} url
 * @returns {string|null}
 */
export function extractTitleSlugFromUrl(url) {
  const match = url.match(/\/problems\/([a-z0-9-]+)/);
  return match ? match[1] : null;
}
