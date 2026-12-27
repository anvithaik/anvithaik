// Reads public GitHub numbers and saves them to profile/data/github.json
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const here = new URL('./', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', here)));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN found, so nothing was fetched. The cards will use sample data.');
  process.exit(0);
}
async function gql(query, variables) {
  const r = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (!r.ok || j.errors) throw new Error(`GitHub API: ${r.status} ${JSON.stringify(j.errors ?? j)}`);
  if (!j.data.user) throw new Error(`GitHub user "${cfg.username}" was not found`);
  return j.data.user;
}
const login = cfg.username;
const u = await gql(`query($login:String!){user(login:$login){
  followers{totalCount} pullRequests{totalCount} issues{totalCount}
  contributionsCollection{contributionYears contributionCalendar{totalContributions weeks{contributionDays{date contributionCount weekday}}}}
}}`, { login });

let commits = 0;
for (const y of u.contributionsCollection.contributionYears) {
  const r = await gql(`query($login:String!,$a:DateTime!,$b:DateTime!){user(login:$login){contributionsCollection(from:$a,to:$b){totalCommitContributions}}}`,
    { login, a: `${y}-01-01T00:00:00Z`, b: `${y}-12-31T23:59:59Z` });
  commits += r.contributionsCollection.totalCommitContributions;
}

let after = null, repos = 0, stars = 0;
const langs = {};
do {
  const r = (await gql(`query($login:String!,$after:String){user(login:$login){repositories(first:100,after:$after,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){
    totalCount pageInfo{hasNextPage endCursor}
    nodes{stargazerCount languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name color}}}}}}}`, { login, after })).repositories;
  repos = r.totalCount;
  for (const n of r.nodes) {
    stars += n.stargazerCount;
    for (const e of n.languages.edges) (langs[e.node.name] ??= { name: e.node.name, color: e.node.color, size: 0 }).size += e.size;
  }
  after = r.pageInfo.hasNextPage ? r.pageInfo.endCursor : null;
} while (after);

const cal = u.contributionsCollection.contributionCalendar;
await mkdir(new URL('data/', here), { recursive: true });
await writeFile(new URL('data/github.json', here), JSON.stringify({
  commits, prs: u.pullRequests.totalCount, issues: u.issues.totalCount, stars, repos,
  followers: u.followers.totalCount, total: cal.totalContributions,
  languages: Object.values(langs).sort((a, b) => b.size - a.size),
  days: cal.weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, weekday: d.weekday }))),
}, null, 1));
console.log(`Fetched @${login}: ${commits} commits, ${repos} repos, ${cal.totalContributions} contributions this year.`);
