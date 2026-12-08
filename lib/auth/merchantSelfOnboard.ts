import { API_URL } from '@/lib/config'

/** Fail closed: a missing or failed response hides self-onboarding. */
export async function fetchMerchantSelfOnboardEnabled(): Promise<boolean> {
  try {
    const response = await fetch(`${API_URL}/auth/merchant/register/availability`)
    if (!response.ok) return false
    const body = await response.json()
    return body?.enabled === true
  } catch {
    return false
  }
}
