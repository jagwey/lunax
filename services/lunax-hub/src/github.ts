const GITHUB_API_BASE = "https://api.github.com";

export interface GitHubOAuthUser {
  readonly id: number;
  readonly login: string;
  readonly name: string | null;
  readonly email: string | null;
  readonly avatarUrl: string | null;
}

export interface GitHubRepoSummary {
  readonly fullName: string;
  readonly name: string;
  readonly owner: string;
  readonly cloneUrl: string;
  readonly htmlUrl: string;
  readonly defaultBranch: string;
  readonly isPrivate: boolean;
  readonly description: string | null;
  readonly updatedAt: string | null;
}

export interface GitHubTreeEntry {
  readonly name: string;
  readonly path: string;
  readonly type: "file" | "dir" | "symlink" | "submodule";
  readonly size: number;
  readonly sha: string;
}

export interface GitHubFileResponse {
  readonly name: string;
  readonly path: string;
  readonly sha: string;
  readonly size: number;
  readonly content: string;
  readonly htmlUrl: string | null;
  readonly ref: string;
}

export interface GitHubCommitResult {
  readonly commitSha: string | null;
  readonly branch: string;
  readonly htmlUrl: string | null;
}

const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return textDecoder.decode(bytes);
}

function encodeUtf8Base64(text: string): string {
  const bytes = textEncoder.encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin);
}

function githubHeaders(accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Lunax-Cloud-Hub/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

function encodeRepoPath(path: string): string {
  return path
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export async function exchangeGitHubCode(input: {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly code: string;
  readonly redirectUri: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<{ readonly accessToken: string; readonly scope: string }> {
  const fetchFn = input.fetchImpl ?? fetch;
  const response = await fetchFn("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "Lunax-Cloud-Hub/1.0",
    },
    body: JSON.stringify({
      client_id: input.clientId,
      client_secret: input.clientSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
    }),
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !payload || typeof payload.access_token !== "string") {
    const errDesc =
      typeof payload?.error_description === "string"
        ? payload.error_description
        : typeof payload?.error === "string"
          ? payload.error
          : `GitHub OAuth failed (${response.status})`;
    throw new Error(errDesc);
  }
  return {
    accessToken: payload.access_token,
    scope: typeof payload.scope === "string" ? payload.scope : "",
  };
}

export async function fetchGitHubUser(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GitHubOAuthUser> {
  const res = await fetchImpl(`${GITHUB_API_BASE}/user`, {
    headers: githubHeaders(accessToken),
  });
  if (!res.ok) {
    throw new Error(`GitHub /user failed (${res.status})`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  const id = typeof data.id === "number" ? data.id : 0;
  const login = typeof data.login === "string" ? data.login : "";
  if (!id || !login) {
    throw new Error("GitHub user response missing id or login.");
  }

  let email = typeof data.email === "string" ? data.email : null;
  if (!email) {
    const emailRes = await fetchImpl(`${GITHUB_API_BASE}/user/emails`, {
      headers: githubHeaders(accessToken),
    }).catch(() => null);
    if (emailRes?.ok) {
      const emails = (await emailRes.json().catch(() => [])) as Array<Record<string, unknown>>;
      const primary = emails.find((item) => item.primary === true && item.verified === true);
      const fallback = emails.find((item) => typeof item.email === "string");
      email =
        typeof primary?.email === "string"
          ? primary.email
          : typeof fallback?.email === "string"
            ? fallback.email
            : null;
    }
  }

  return {
    id,
    login,
    name: typeof data.name === "string" ? data.name : null,
    email,
    avatarUrl: typeof data.avatar_url === "string" ? data.avatar_url : null,
  };
}

export async function fetchGitHubRepos(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReadonlyArray<GitHubRepoSummary>> {
  const url = `${GITHUB_API_BASE}/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member`;
  const res = await fetchImpl(url, { headers: githubHeaders(accessToken) });
  if (!res.ok) {
    throw new Error(`GitHub repos fetch failed (${res.status})`);
  }
  const rawList = (await res.json()) as Array<Record<string, unknown>>;
  const repos: GitHubRepoSummary[] = [];
  for (const item of rawList) {
    const fullName = typeof item.full_name === "string" ? item.full_name : null;
    const name = typeof item.name === "string" ? item.name : null;
    if (!fullName || !name) continue;
    const ownerObj = item.owner as Record<string, unknown> | undefined;
    const owner = typeof ownerObj?.login === "string" ? ownerObj.login : fullName.split("/")[0]!;
    repos.push({
      fullName,
      name,
      owner,
      cloneUrl:
        typeof item.clone_url === "string" ? item.clone_url : `https://github.com/${fullName}.git`,
      htmlUrl: typeof item.html_url === "string" ? item.html_url : `https://github.com/${fullName}`,
      defaultBranch: typeof item.default_branch === "string" ? item.default_branch : "main",
      isPrivate: item.private === true,
      description: typeof item.description === "string" ? item.description : null,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at : null,
    });
  }
  return repos;
}

export async function fetchGitHubTree(input: {
  readonly accessToken: string;
  readonly owner: string;
  readonly repo: string;
  readonly path?: string;
  readonly ref?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<ReadonlyArray<GitHubTreeEntry>> {
  const fetchFn = input.fetchImpl ?? fetch;
  const encodedPath = encodeRepoPath(input.path ?? "");
  const query = input.ref ? `?ref=${encodeURIComponent(input.ref)}` : "";
  const url = encodedPath
    ? `${GITHUB_API_BASE}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/contents/${encodedPath}${query}`
    : `${GITHUB_API_BASE}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/contents${query}`;
  const res = await fetchFn(url, { headers: githubHeaders(input.accessToken) });
  if (!res.ok) {
    throw new Error(`GitHub tree fetch failed (${res.status})`);
  }
  const raw = await res.json();
  const list = Array.isArray(raw) ? raw : [raw];
  const entries: GitHubTreeEntry[] = [];
  for (const item of list) {
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name : null;
    const path = typeof rec.path === "string" ? rec.path : null;
    if (!name || !path) continue;
    const type =
      rec.type === "dir" || rec.type === "symlink" || rec.type === "submodule" ? rec.type : "file";
    entries.push({
      name,
      path,
      type,
      size: typeof rec.size === "number" ? rec.size : 0,
      sha: typeof rec.sha === "string" ? rec.sha : "",
    });
  }
  return entries.sort((a, b) => {
    if (a.type === "dir" && b.type !== "dir") return -1;
    if (a.type !== "dir" && b.type === "dir") return 1;
    return a.name.localeCompare(b.name);
  });
}

export async function fetchGitHubFile(input: {
  readonly accessToken: string;
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly ref?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<GitHubFileResponse> {
  const fetchFn = input.fetchImpl ?? fetch;
  const encodedPath = encodeRepoPath(input.path);
  if (!encodedPath) {
    throw new Error("File path is required.");
  }
  const query = input.ref ? `?ref=${encodeURIComponent(input.ref)}` : "";
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/contents/${encodedPath}${query}`;
  const res = await fetchFn(url, { headers: githubHeaders(input.accessToken) });
  if (!res.ok) {
    throw new Error(`GitHub file fetch failed (${res.status})`);
  }
  const rec = (await res.json()) as Record<string, unknown>;
  if (Array.isArray(rec) || rec.type !== "file") {
    throw new Error("Selected path is not a readable file.");
  }
  const rawContent = typeof rec.content === "string" ? rec.content : "";
  const encoding = typeof rec.encoding === "string" ? rec.encoding : "base64";
  const content = encoding === "base64" ? decodeBase64Utf8(rawContent) : rawContent;

  return {
    name: typeof rec.name === "string" ? rec.name : encodedPath,
    path: typeof rec.path === "string" ? rec.path : encodedPath,
    sha: typeof rec.sha === "string" ? rec.sha : "",
    size: typeof rec.size === "number" ? rec.size : content.length,
    content,
    htmlUrl: typeof rec.html_url === "string" ? rec.html_url : null,
    ref: input.ref ?? "HEAD",
  };
}

function makeCloudBranchName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `lunax-cloud/${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`
  );
}

export async function commitGitHubFile(input: {
  readonly accessToken: string;
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly content: string;
  readonly message: string;
  readonly baseBranch?: string;
  readonly targetBranch?: string;
  readonly sha?: string;
  readonly createBranch?: boolean;
  readonly fetchImpl?: typeof fetch;
}): Promise<GitHubCommitResult> {
  const fetchFn = input.fetchImpl ?? fetch;
  const encodedPath = encodeRepoPath(input.path);
  if (!encodedPath) {
    throw new Error("File path is required.");
  }
  const owner = encodeURIComponent(input.owner);
  const repo = encodeURIComponent(input.repo);

  let baseBranch = input.baseBranch?.trim() || "";
  if (!baseBranch) {
    const repoRes = await fetchFn(`${GITHUB_API_BASE}/repos/${owner}/${repo}`, {
      headers: githubHeaders(input.accessToken),
    });
    if (repoRes.ok) {
      const repoJson = (await repoRes.json()) as Record<string, unknown>;
      baseBranch = typeof repoJson.default_branch === "string" ? repoJson.default_branch : "main";
    } else {
      baseBranch = "main";
    }
  }

  let branch = input.targetBranch?.trim() || baseBranch;
  if (input.createBranch !== false) {
    const refRes = await fetchFn(
      `${GITHUB_API_BASE}/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
      { headers: githubHeaders(input.accessToken) },
    );
    if (!refRes.ok) {
      throw new Error(`Could not resolve base branch '${baseBranch}' (${refRes.status})`);
    }
    const refData = (await refRes.json()) as { readonly object?: { readonly sha?: string } };
    const headSha = refData.object?.sha;
    if (!headSha) {
      throw new Error(`Base branch '${baseBranch}' has no HEAD sha.`);
    }
    const newBranch =
      input.targetBranch?.trim() && input.targetBranch.trim() !== baseBranch
        ? input.targetBranch.trim()
        : makeCloudBranchName();
    const createRefRes = await fetchFn(`${GITHUB_API_BASE}/repos/${owner}/${repo}/git/refs`, {
      method: "POST",
      headers: {
        ...githubHeaders(input.accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref: `refs/heads/${newBranch}`,
        sha: headSha,
      }),
    });
    if (!createRefRes.ok && createRefRes.status !== 422) {
      throw new Error(`Could not create branch '${newBranch}' (${createRefRes.status})`);
    }
    branch = newBranch;
  }

  let fileSha = input.sha?.trim();
  if (!fileSha) {
    const existing = await fetchFn(
      `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
      { headers: githubHeaders(input.accessToken) },
    ).catch(() => null);
    if (existing?.ok) {
      const rec = (await existing.json()) as Record<string, unknown>;
      if (typeof rec.sha === "string") {
        fileSha = rec.sha;
      }
    }
  }

  const putRes = await fetchFn(
    `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${encodedPath}`,
    {
      method: "PUT",
      headers: {
        ...githubHeaders(input.accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: input.message.trim() || `Lunax Cloud: update ${encodedPath}`,
        content: encodeUtf8Base64(input.content),
        branch,
        ...(fileSha ? { sha: fileSha } : {}),
      }),
    },
  );
  const putJson = (await putRes.json().catch(() => null)) as Record<string, unknown> | null;
  if (!putRes.ok) {
    const errMsg =
      typeof putJson?.message === "string"
        ? putJson.message
        : `GitHub commit failed (${putRes.status})`;
    throw new Error(errMsg);
  }
  const commitObj = putJson?.commit as Record<string, unknown> | undefined;
  return {
    commitSha: typeof commitObj?.sha === "string" ? commitObj.sha : null,
    branch,
    htmlUrl: typeof commitObj?.html_url === "string" ? commitObj.html_url : null,
  };
}
