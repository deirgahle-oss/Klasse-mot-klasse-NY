import { getUser } from '@netlify/identity';
import type { Context } from '@netlify/functions';

export async function confirmedOrganizerId(context: Context): Promise<string | null> {
  const user = await getUser();
  if (user?.id && user.confirmedAt) return user.id;

  // The SDK can return a claims-only user without the confirmation timestamp.
  // Ask Identity to validate this request's session and return the full profile.
  const token = context.cookies.get('nf_jwt');
  const siteUrl = process.env.URL;
  if (!token || !siteUrl) return null;

  const response = await fetch(new URL('/.netlify/identity/user', siteUrl), {
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error('Kunne ikke sjekke innloggingen.');
  const profile = await response.json();
  return typeof profile.id === 'string' && profile.id &&
    typeof profile.confirmed_at === 'string' && profile.confirmed_at ? profile.id : null;
}
