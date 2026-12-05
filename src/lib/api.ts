const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalizedPath}`;
}

export async function fetchApiJson<T>(
  path: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await fetch(apiUrl(path), init);
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    throw new Error(`Empty response from server (HTTP ${res.status}).`);
  }

  if (trimmed.startsWith('<')) {
    const isGitHubPagesWithoutApi =
      !API_BASE &&
      typeof window !== 'undefined' &&
      window.location.hostname.endsWith('github.io');

    if (isGitHubPagesWithoutApi) {
      throw new Error(
        'Backend API URL is not configured on GitHub Pages. Add VITE_API_URL in GitHub Settings -> Secrets and variables -> Actions -> Variables pointing to your Render URL and re-run the deploy workflow, or open your Render URL directly.'
      );
    }

    throw new Error(
      `Received HTML instead of JSON from the backend (HTTP ${res.status}). Verify your Render backend URL is live and awake, then try again.`
    );
  }

  try {
    const data = JSON.parse(trimmed) as T & { error?: string };
    return { ok: res.ok, status: res.status, data };
  } catch {
    throw new Error(
      `Invalid response format from server (HTTP ${res.status}).`
    );
  }
}
