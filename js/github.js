// Talks to the GitHub REST API with the admin's own access token (kept in this browser only).
// Records live in the site repository at records/<CODE>.json; every save is a commit, and each commit
// starts the site's "Publish website" action, so the public page updates about a minute later.

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export class Repo {
  constructor({ owner, repo, token, branch = 'main' }) { Object.assign(this, { owner, repo, token, branch }); }

  async req(method, path, body, { raw = false } = {}) {
    const res = await fetch(`${API}/repos/${this.owner}/${this.repo}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (res.status === 204) return null;
    const data = raw ? await res.text() : await res.json().catch(() => ({}));
    if (!res.ok) throw new GitHubError(res.status, (data && data.message) || `HTTP ${res.status}`);
    return data;
  }

  /** Checks the token can read and write the repository. */
  async check() {
    const info = await this.req('GET', '');
    if (!info.permissions || !info.permissions.push) throw new GitHubError(403, 'no-write');
    return info;
  }

  /** All records: [{ code, sha, data }]. */
  async listRecords() {
    const ref = await this.req('GET', `/git/ref/heads/${this.branch}`);
    const tree = await this.req('GET', `/git/trees/${ref.object.sha}?recursive=1`);
    const files = tree.tree.filter((t) => t.type === 'blob' && /^records\/[0-9A-Z]{10}\.json$/.test(t.path));
    const out = [];
    let i = 0;
    const worker = async () => {
      while (i < files.length) {
        const f = files[i++];
        const blob = await this.req('GET', `/git/blobs/${f.sha}`);
        let data = null;
        try { data = JSON.parse(b64decode(blob.content)); } catch (_) { data = null; }
        out.push({ code: f.path.slice(8, 18), sha: f.sha, data });
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, files.length) }, worker));
    return out;
  }

  /** Creates or updates records/<code>.json. Returns the new file sha. */
  async saveRecord(code, data, sha, message) {
    const body = { message, content: b64encode(JSON.stringify(data, null, 2) + '\n'), branch: this.branch };
    if (sha) body.sha = sha;
    const r = await this.req('PUT', `/contents/records/${code}.json`, body);
    return r.content.sha;
  }

  /** Creates many records in ONE commit (one site publish), e.g. a batch of blank codes. */
  async createRecords(files, message) {
    const ref = await this.req('GET', `/git/ref/heads/${this.branch}`);
    const head = await this.req('GET', `/git/commits/${ref.object.sha}`);
    const tree = await this.req('POST', '/git/trees', {
      base_tree: head.tree.sha,
      tree: files.map(({ code, data }) => ({ path: `records/${code}.json`, mode: '100644', type: 'blob', content: JSON.stringify(data, null, 2) + '\n' })),
    });
    const commit = await this.req('POST', '/git/commits', { message, tree: tree.sha, parents: [ref.object.sha] });
    await this.req('PATCH', `/git/refs/heads/${this.branch}`, { sha: commit.sha });
    const after = await this.req('GET', `/git/trees/${tree.sha}?recursive=1`);
    const shas = new Map(after.tree.filter((t) => t.path.startsWith('records/')).map((t) => [t.path.slice(8, 18), t.sha]));
    return files.map(({ code }) => ({ code, sha: shas.get(code) }));
  }

  /** Latest run of the site's "Publish website" action. */
  async lastPublish() {
    const r = await this.req('GET', `/actions/workflows/publish.yml/runs?per_page=1&branch=${this.branch}`);
    return r.workflow_runs && r.workflow_runs[0];
  }

  /** Starts "Make sticker files" for these codes (print-shop PDFs). */
  async makeStickerFiles(codes) {
    await this.req('POST', `/actions/workflows/stickers.yml/dispatches`, { ref: this.branch, inputs: { codes: codes.join(',') } });
  }
}

export function b64encode(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function b64decode(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
